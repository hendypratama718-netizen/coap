const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');
const coap = require('coap');
const db = require('./db');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));

const COAP_PORT = 5683;
const HTTP_PORT = 3000;

// Data terbaru untuk kedua mode dengan timestamp
let latestObserveData = null;
let latestNonObserveData = null;
let lastObserveUpdate = null;
let lastNonObserveUpdate = null;

// Timeout ESP offline (10 detik)
const ESP_TIMEOUT = 10000;

// ================== Fungsi Cek Status ESP ==================
function checkESPStatus() {
  const now = Date.now();
  const observeStatus = lastObserveUpdate && (now - lastObserveUpdate < ESP_TIMEOUT) ? 'online' : 'offline';
  const nonObserveStatus = lastNonObserveUpdate && (now - lastNonObserveUpdate < ESP_TIMEOUT) ? 'online' : 'offline';
  
  return { observeStatus, nonObserveStatus };
}

// ================== Fungsi Broadcast ke WebSocket ==================
function broadcastData(data, mode) {
  const espStatus = checkESPStatus();
  const message = JSON.stringify({ 
    mode: mode,
    distance: data.distance,
    power: data.power,
    timestamp: new Date().toISOString(),
    espStatus: mode === 'observe' ? espStatus.observeStatus : espStatus.nonObserveStatus
  });
  
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
      console.log(`WebSocket data sent (${mode}):`, message);
    }
  });
}

// ================== Fungsi Broadcast Status ESP ==================
function broadcastESPStatus() {
  const espStatus = checkESPStatus();
  const statusMessage = JSON.stringify({
    type: 'esp_status',
    observe: espStatus.observeStatus,
    nonObserve: espStatus.nonObserveStatus,
    timestamp: new Date().toISOString()
  });
  
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(statusMessage);
    }
  });
}

// ================== CoAP SERVER dengan 2 Jalur ==================
const coapServer = coap.createServer();

coapServer.on('request', (req, res) => {
  console.log(`📥 CoAP Request: ${req.method} ${req.url} from ${req.rsinfo.address}`);


// ================== JALUR OBSERVE (ESP 1) ==================
if (req.method === 'PUT' && req.url === '/sensor/observe') {
  try {
    const payload = req.payload.toString();
    console.log('Payload dari ESP (Observer):', payload);

    let newData;
    try {
      // Jika payload dalam format JSON
      const jsonData = JSON.parse(payload);
      newData = {
        distance: jsonData.distance || 0,
        power: jsonData.power || 0,
        timestamp: new Date()
      };
    } catch {
      // Fallback untuk payload sederhana (angka saja)
      const level = parseInt(payload);
      newData = {
        distance: isNaN(level) ? 0 : level,
        power: 0,
        timestamp: new Date()
      };
    }

    // Simpan dan update status
    latestObserveData = newData;
    lastObserveUpdate = Date.now();

    console.log('✅ Data dari Observer diterima:', newData);

    // Kirim ke WebSocket frontend (realtime)
    broadcastData(newData, 'observe');

    // Simpan ke database
    db.query(
      'INSERT INTO sensor_data (mode, distance, power, timestamp) VALUES (?, ?, ?, ?)',
      ['observe', newData.distance, newData.power, newData.timestamp],
      (err) => {
        if (err) console.error('DB insert error:', err);
        else console.log('💾 Data Pseudo-Observer disimpan ke DB');
      }
    );

    // Kirim respon sukses ke ESP
    res.code = '2.04';
    res.end('OK');
  } catch (err) {
    console.error('❌ Error parsing Observer data:', err);
    res.code = '4.00';
    res.end('Bad Request');
  }
}

// Optional: jika tetap ingin GET /sensor/observe untuk debug manual
else if (req.method === 'GET' && req.url === '/sensor/observe') {
  res.setOption('Content-Format', 'application/json');
  if (latestObserveData) {
    res.end(JSON.stringify({
      ...latestObserveData,
      status: 'latest'
    }));
  } else {
    res.end(JSON.stringify({
      distance: 0,
      power: 0,
      status: 'no data'
    }));
  }
}

  // ================== JALUR NON-OBSERVE (ESP 2) ==================
  
  // ==== PUT /sensor/nonobserve -> Data dari ESP Non-Observe ====
  else if (req.method === 'PUT' && req.url === '/sensor/nonobserve') {
    try {
      const payload = req.payload.toString();
      console.log('Payload mentah dari ESP Non-Observe:', payload);

      let newData;
      
      try {
        // Parse JSON dari ESP Non-Observe (format sederhana)
        const jsonData = JSON.parse(payload);
        newData = {
          distance: jsonData.distance || 0,
          power: jsonData.power || 0,
          timestamp: new Date()
        };
        console.log('✅ Data NON-OBSERVE diterima dari ESP:', newData);
      } catch (jsonError) {
        // Fallback: jika bukan JSON, anggap sebagai angka saja (format lama)
        const level = parseInt(payload);
        newData = {
          distance: level,
          power: 0,
          timestamp: new Date()
        };
        console.log('✅ Data NON-OBSERVE (legacy) diterima dari ESP:', newData);
      }

      latestNonObserveData = newData;
      lastNonObserveUpdate = Date.now();

      // Kirim ke WebSocket Client sebagai NON-OBSERVE
      broadcastData(newData, 'nonobserve');

      // Simpan ke database sebagai NON-OBSERVE
      db.query(
        'INSERT INTO sensor_data (mode, distance, power, timestamp) VALUES (?, ?, ?, ?)',
        ['nonobserve', newData.distance, newData.power, newData.timestamp],
        (err) => {
          if (err) console.error('DB insert error:', err);
          else console.log('✅ Data NON-OBSERVE disimpan ke database');
        }
      );

      res.code = '2.04';
      res.end('OK');
    } catch (err) {
      console.error('Error parsing NON-OBSERVE data:', err);
      res.code = '4.00';
      res.end('Bad Request');
    }
  }

  // ==== GET /sensor/nonobserve -> Polling dari ESP Non-Observe ====
  else if (req.method === 'GET' && req.url === '/sensor/nonobserve') {
    try {
      const espStatus = checkESPStatus();
      if (latestNonObserveData && espStatus.nonObserveStatus === 'online') {
        console.log('📡 Data NON-OBSERVE dikirim ke ESP:', latestNonObserveData);
        res.setOption('Content-Format', 'application/json');
        res.end(JSON.stringify(latestNonObserveData));
      } else {
        res.setOption('Content-Format', 'application/json');
        res.end(JSON.stringify({ 
          distance: 0, 
          power: 0,
          status: 'offline'
        }));
      }
    } catch (err) {
      console.error('Error preparing NON-OBSERVE data:', err);
      res.code = '4.00';
      res.end('Bad Request');
    }
  }

  else {
    res.code = '4.04';
    res.end('Not Found');
  }
});

// ================== HTTP Routes untuk Frontend ==================

// Route untuk Non-Observe polling dari frontend
app.get('/api/nonobserve', (req, res) => {
  // console.log('📡 HTTP Request NON-OBSERVE diterima');
  
  const espStatus = checkESPStatus();
  if (latestNonObserveData && espStatus.nonObserveStatus === 'online') {
    const responseData = {
      ...latestNonObserveData,
      timestamp: new Date().toISOString(),
      espStatus: 'online'
    };
    res.json(responseData);
  } else {
    res.json({ 
      distance: null, 
      power: null,
      timestamp: new Date().toISOString(),
      espStatus: 'offline'
    });
  }
});

// Route untuk Observe data terbaru
app.get('/api/observe', (req, res) => {
  const espStatus = checkESPStatus();
  if (latestObserveData && espStatus.observeStatus === 'online') {
    const responseData = {
      ...latestObserveData,
      timestamp: new Date().toISOString(),
      espStatus: 'online'
    };
    res.json(responseData);
  } else {
    res.json({ 
      distance: null, 
      power: null,
      timestamp: new Date().toISOString(),
      espStatus: 'offline'
    });
  }
});

// Route untuk mendapatkan status ESP
app.get('/api/esp-status', (req, res) => {
  const espStatus = checkESPStatus();
  res.json(espStatus);
});

// Route untuk mendapatkan data historis
app.get('/api/history', (req, res) => {
  const mode = req.query.mode;
  const limit = parseInt(req.query.limit) || 50;
  
  if (!mode || (mode !== 'observe' && mode !== 'nonobserve')) {
    return res.status(400).json({ error: 'Parameter mode harus observe atau nonobserve' });
  }
  
  db.query(
    'SELECT * FROM sensor_data WHERE mode = ? ORDER BY timestamp DESC LIMIT ?',
    [mode, limit],
    (err, results) => {
      if (err) {
        console.error('Error fetching history:', err);
        res.status(500).json({ error: 'Database error' });
      } else {
        res.json(results.reverse());
      }
    }
  );
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

// ================== Start Servers ==================

// Periodic status broadcast setiap 3 detik
setInterval(broadcastESPStatus, 3000);

coapServer.listen(COAP_PORT, '10.55.1.148', () => {
  console.log(`✅ CoAP Server running on coap://10.55.1.148:${COAP_PORT}`);
  console.log('📡 Endpoints available:');
});

server.listen(HTTP_PORT, '0.0.0.0', () => {
  console.log(`✅ HTTP/WebSocket running on http://localhost:${HTTP_PORT}`);
});