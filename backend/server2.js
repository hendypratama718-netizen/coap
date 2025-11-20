
// ======================== IMPORT MODULE ==========================
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const WebSocket = require('ws');
const coap = require('coap');
const db = require('./db');
const http = require('http');

const app = express();

// ======================== HTTP SERVER ============================
const server = http.createServer(app);

// WebSocket manual upgrade
const wss = new WebSocket.Server({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  console.log("🔄 WebSocket Upgrade:", request.url);
  if (request.url === '/ws') {
    console.log("✅ Upgrade ke WebSocket /ws");
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  } else {
    console.log("❌ Bukan endpoint /ws -> reject");
    socket.destroy();
  }
});

// On WebSocket connect
wss.on('connection', (ws, request) => {
  console.log('🔌 WebSocket client connected:', request.socket.remoteAddress);
  ws.send(JSON.stringify({
    type: 'welcome',
    message: 'Connected to WebSocket',
    timestamp: new Date().toISOString()
  }));

  ws.on('close', () => console.log('❌ WebSocket disconnected'));
});

// ======================== MIDDLEWARE ==============================
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));

// ======================== CONSTANTS ===============================
const COAP_PORT = 5683;
const HTTPS_PORT = 3000;

// ======================== SENSOR MEMORY ===========================
let latestObserveData = null;
let latestNonObserveData = null;

let lastObserveUpdate = null;
let lastNonObserveUpdate = null;

const ESP_TIMEOUT = 10000; // 10 detik

// tracking untuk throughput
let lastObserveReceive = null;
let lastNonObserveReceive = null;

// ======================== HELPER FUNCTIONS ========================
function computeThroughput(bytes, now, last) {
  if (!last) return bytes * 8;
  const elapsed = (now - last) / 1000;
  if (elapsed <= 0) return bytes * 8;
  return Math.round((bytes * 8) / elapsed);
}

function checkESPStatus() {
  const now = Date.now();
  return {
    observeStatus:
      lastObserveUpdate && (now - lastObserveUpdate < ESP_TIMEOUT)
        ? 'online'
        : 'offline',

    nonObserveStatus:
      lastNonObserveUpdate && (now - lastNonObserveUpdate < ESP_TIMEOUT)
        ? 'online'
        : 'offline'
  };
}

// Broadcast WebSocket
function broadcastWS(obj) {
  const msg = JSON.stringify(obj);
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) client.send(msg);
  });
}

// ======================== COAP SERVER =============================
const coapServer = coap.createServer();

coapServer.on('request', (req, res) => {
  console.log(`📥 CoAP Request: ${req.method} ${req.url}`);

  // ================================================================
  // ===============   OBSERVE /sensor/observe   ====================
  // ================================================================
  if (req.method === 'PUT' && req.url === '/sensor/observe') {
    try {
      const raw = req.payload.toString();
      console.log("Observer Payload:", raw);

      let json = JSON.parse(raw);

      const now = Date.now();
      const payloadSize = req.payload.length;

      // PERBAIKAN: Langsung gunakan t_send sebagai milidetik (tanpa konversi)
      const delay = json.t_send ? now - Number(json.t_send) : 0;

      // NEW: throughput
      const throughput = computeThroughput(payloadSize, now, lastObserveReceive);
      lastObserveReceive = now;

      latestObserveData = {
        distance: json.distance || 0,
        power: json.power || 0,
        delay,
        throughput,
        timestamp: new Date()
      };

      lastObserveUpdate = now;

      // Kirim realtime WS
      broadcastWS({
        mode: "observe",
        ...latestObserveData
      });

      // Simpan ke DB
      db.query(
        `INSERT INTO sensor_data (mode, distance, power, throughput, delay)
         VALUES (?, ?, ?, ?, ?)`,
        ['observe', json.distance || 0, json.power || 0, throughput, delay],
        (err) => err && console.error("DB Error:", err)
      );

      res.code = '2.04';
      res.end("OK");
    } catch (err) {
      console.error("Observer Parse Error:", err);
      res.code = '4.00';
      res.end("Bad JSON");
    }
  }

  // ================================================================
  // ============   NONOBSERVE /sensor/nonobserve   =================
  // ================================================================
  else if (req.method === 'PUT' && req.url === '/sensor/nonobserve') {
    try {
      const raw = req.payload.toString();
      console.log("NonObserve Payload:", raw);

      let json = JSON.parse(raw);

      const now = Date.now();
      const payloadSize = req.payload.length;

      // PERBAIKAN: Langsung gunakan t_send sebagai milidetik (tanpa konversi)
      const delay = json.t_send ? now - Number(json.t_send) : 0;

      const throughput = computeThroughput(payloadSize, now, lastNonObserveReceive);
      lastNonObserveReceive = now;

      latestNonObserveData = {
        distance: json.distance || 0,
        power: json.power || 0,
        delay,
        throughput,
        timestamp: new Date()
      };

      lastNonObserveUpdate = now;

      broadcastWS({
        mode: "nonobserve",
        ...latestNonObserveData
      });

      // save DB
      db.query(
        `INSERT INTO sensor_data (mode, distance, power, throughput, delay)
         VALUES (?, ?, ?, ?, ?)`,
        ['nonobserve', json.distance || 0, json.power || 0, throughput, delay],
        (err) => err && console.error("DB Error:", err)
      );

      res.code = '2.04';
      res.end("OK");
    } catch (err) {
      console.error("NonObserve parse error:", err);
      res.code = '4.00';
      res.end("Bad JSON");
    }
  }

  else {
    res.code = '4.04';
    res.end("Not Found");
  }
});

// ======================== HTTP API ===============================

// OBSERVE
app.get('/api/observe', (req, res) => {
  const s = checkESPStatus();
  res.json({
    ...latestObserveData,
    espStatus: s.observeStatus
  });
});

// NONOBSERVE
app.get('/api/nonobserve', (req, res) => {
  const s = checkESPStatus();
  res.json({
    ...latestNonObserveData,
    espStatus: s.nonObserveStatus
  });
});

// STATUS ESP
app.get('/api/esp-status', (req, res) => {
  res.json(checkESPStatus());
});

// HISTORY
app.get('/api/history', (req, res) => {
  const mode = req.query.mode;
  const limit = parseInt(req.query.limit) || 50;

  if (!mode) return res.status(400).json({ error: "mode required" });

  db.query(
    `SELECT * FROM sensor_data WHERE mode = ? ORDER BY id DESC LIMIT ?`,
    [mode, limit],
    (err, rows) => {
      if (err) return res.status(500).json({ error: "DB error" });
      res.json(rows.reverse());
    }
  );
});

// Serve index
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

// Auto broadcast status tiap 3 detik
setInterval(() => {
  const st = checkESPStatus();
  broadcastWS({
    type: "esp_status",
    ...st,
    timestamp: new Date().toISOString()
  });
}, 3000);

// ======================== START SERVER ===========================
coapServer.listen(COAP_PORT, '0.0.0.0', () => {
  console.log(`✅ CoAP Server running at coap://0.0.0.0:${COAP_PORT}`);
});

server.listen(HTTPS_PORT, '0.0.0.0', () => {
  console.log(`✅ HTTP/WebSocket running at http://localhost:${HTTPS_PORT}`);
});