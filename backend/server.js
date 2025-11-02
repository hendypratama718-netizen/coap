// const express = require('express');
// const cors = require('cors');
// const path = require('path');
// const http = require('http');
// const WebSocket = require('ws');
// const coap = require('coap');
// const db = require('./db'); // Jika pakai MySQL, pastikan db.js sudah benar

// const app = express();
// const server = http.createServer(app);
// const wss = new WebSocket.Server({ server });

// app.use(cors());
// app.use(express.json());
// app.use(express.static(path.join(__dirname, '../frontend')));

// // Store data sementara
// let latestObserveData = {};
// let latestNonObserveData = {};

// // Kirim data Observe ke WebSocket client
// function broadcastObserveData(data) {
//   const message = JSON.stringify({ mode: "observe", ...data });
//   wss.clients.forEach(client => {
//     if (client.readyState === WebSocket.OPEN) {
//       client.send(message);
//     }
//   });
// }

// // CoAP Client untuk Observe
// function startObserveClient() {
//   const req = coap.request({
//     hostname: '10.182.241.85', // Ganti IP ESP32 Observe
//     pathname: '/sensor',
//     observe: true,
//     method: 'GET'
//   });

//   req.on('response', (res) => {
//     res.on('data', (chunk) => {
//       try {
//         const data = JSON.parse(chunk.toString());
//         latestObserveData = data;
//         broadcastObserveData(data);

//         // Simpan ke DB
//         db.query('INSERT INTO sensor_data (mode, distance, current, voltage, timestamp) VALUES (?, ?, ?, ?, ?)',
//           ['observe', data.distance, data.current, data.voltage, new Date(data.timestamp)]
//         );
//       } catch (err) {
//         console.error('Parse Observe Error:', err);
//       }
//     });
//   });

//   req.end();
// }

// // CoAP Client untuk Non-Observe
// app.get('/api/nonobserve', (req, res) => {
//   const reqCoap = coap.request({
//     hostname: '10.129.170.85', // Ganti IP ESP32 Non-Observe
//     pathname: '/sensor',
//     method: 'GET'
//   });

//   reqCoap.on('response', (resp) => {
//     resp.on('data', (chunk) => {
//       try {
//         const data = JSON.parse(chunk.toString());
//         latestNonObserveData = data;

//         // Simpan ke DB
//         db.query('INSERT INTO sensor_data (mode, distance, current, voltage, timestamp) VALUES (?, ?, ?, ?, ?)',
//           ['nonobserve', data.distance, data.current, data.voltage, new Date(data.timestamp)]
//         );

//         res.json(data);
//       } catch (err) {
//         console.error('Parse Non-Observe Error:', err);
//         res.status(500).json({ error: 'Parse Error' });
//       }
//     });
//   });

//   reqCoap.end();
// });

// // Jalankan Observe Client
// startObserveClient();

// // Serve HTML
// app.get('/', (req, res) => {
//   res.sendFile(path.join(__dirname, '../frontend/index.html'));
// });

// // Jalankan server
// const PORT = 3000;
// server.listen(PORT, () => {
//   console.log(`Server running on http://localhost:${PORT}`);
// });



// ================== Import Library ==================
// // ================== Import Library ==================
// kode fix satu snsor
const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');
const coap = require('coap');
const db = require('./db'); // koneksi MySQL kamu

// ================== Setup Express + WebSocket ==================
const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));

// ================== Konfigurasi Manual ==================
const COAP_PORT = 5683;
const HTTP_PORT = 3000;

// IP ESP32 bisa diubah manual di sini
let ESP32_HOST = '10.89.11.85'; // ubah sesuai IP ESP32 kamu
let ESP32_PATH = '/sensor/temp_poll';

// ================== Variabel Global ==================
let latestData = { distance: 0, current: 0, voltage: 0, timestamp: new Date() };

// ================== Fungsi Kirim ke WebSocket Client ==================
function broadcastData(data) {
  const message = JSON.stringify({ mode: 'float_switch', ...data });
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

// ================== CoAP SERVER ==================
const coapServer = coap.createServer();

// Handle request dari ESP32
coapServer.on('request', (req, res) => {
  console.log(`📥 CoAP Request: ${req.method} ${req.url}`);

  // ==== PUT /sensor/temp -> kirim data dari ESP32 ====
  if (req.method === 'PUT' && req.url === '/sensor/temp') {
    try {
      const payload = req.payload.toString();
      const level = parseInt(payload);

      latestData = {
        distance: level,   // level air disimpan ke kolom distance
        current: 0,
        voltage: 0,
        timestamp: new Date()
      };

      console.log('✅ Data diterima dari ESP32:', latestData);

      // Kirim ke WebSocket Client
      broadcastData(latestData);

      // Simpan ke database
      db.query(
        'INSERT INTO sensor_data (mode, distance, current, voltage, timestamp) VALUES (?, ?, ?, ?, ?)',
        ['nonobserve', latestData.distance, latestData.current, latestData.voltage, latestData.timestamp],
        (err) => {
          if (err) console.error('DB insert error:', err);
        }
      );

      res.code = '2.04';
      res.end('OK');
    } catch (err) {
      console.error('Error parsing PUT data:', err);
      res.code = '4.00';
      res.end('Bad Request');
    }
  }

  // ==== GET /sensor/temp_poll -> ESP32 polling data ====
  else if (req.method === 'GET' && req.url === '/sensor/temp_poll') {
    res.setOption('Content-Format', 'application/json');
    res.end(JSON.stringify(latestData));
  }

  else {
    res.code = '4.04';
    res.end('Not Found');
  }
});

// Jalankan CoAP Server di semua interface
coapServer.listen(COAP_PORT, '10.89.11.85', () => {
  console.log(`✅ CoAP Server running on coap://0.0.0.0:${COAP_PORT}`);
});

// ================== Fungsi kirim ke ESP32 (optional) ==================
function pollESP32() {
  const req = coap.request({
    hostname: ESP32_HOST,   // bisa diubah manual di atas
    pathname: ESP32_PATH,
    method: 'GET'
  });

  req.on('response', (res) => {
    try {
      const data = JSON.parse(res.payload.toString());
      console.log('📡 Data dari ESP32:', data);
      latestData = data;
      broadcastData(data);
    } catch (err) {
      console.error('Error parsing ESP32 data:', err);
    }
  });

  req.on('error', (err) => {
    console.error(`⚠️ Gagal hubungi ESP32 (${ESP32_HOST}):`, err.message);
  });

  req.end();
}

// Panggil polling setiap 5 detik
setInterval(pollESP32, 5000);

// ================== Web Route ==================
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

// Jalankan HTTP/WebSocket Server
server.listen(HTTP_PORT, () => {
  console.log(`✅ HTTP/WebSocket running on http://localhost:${HTTP_PORT}`);
});



// const express = require('express');
// const cors = require('cors');
// const path = require('path');
// const http = require('http');
// const WebSocket = require('ws');
// const coap = require('coap');
// const db = require('./db'); // koneksi MySQL kamu

// // ================== Setup Express + WebSocket ==================
// const app = express();
// const server = http.createServer(app);
// const wss = new WebSocket.Server({ server });

// app.use(cors());
// app.use(express.json());
// app.use(express.static(path.join(__dirname, '../frontend')));

// // ================== Variabel Global ==================
// let latestData = { level: 0, voltage: 0, current: 0, timestamp: new Date() };

// // ================== Kirim ke WebSocket ==================
// function broadcastData(data) {
//   const message = JSON.stringify({ mode: 'observe', ...data });
//   wss.clients.forEach(client => {
//     if (client.readyState === WebSocket.OPEN) client.send(message);
//   });
// }

// // ================== CoAP SERVER ==================
// const coapServer = coap.createServer();

// coapServer.on('request', (req, res) => {
//   console.log(`📥 CoAP Request: ${req.method} ${req.url}`);

//   // ==== PUT /sensor/all ====
//   if (req.method === 'PUT' && req.url === '/sensor/all') {
//     try {
//       const payload = JSON.parse(req.payload.toString());
//       latestData = {
//         level: payload.level || 0,
//         voltage: payload.voltage || 0,
//         current: payload.current || 0,
//         timestamp: new Date()
//       };

//       console.log('✅ Data diterima dari ESP32:', latestData);

//       // Broadcast ke WebSocket client
//       broadcastData(latestData);

//       // Simpan ke database
//       db.query(
//         'INSERT INTO sensor_data (mode, distance, current, voltage, timestamp) VALUES (?, ?, ?, ?, ?)',
//         ['observe', latestData.level, latestData.current, latestData.voltage, latestData.timestamp],
//         (err) => {
//           if (err) console.error('❌ DB insert error:', err);
//         }
//       );

//       res.code = '2.04';
//       res.end('OK');
//     } catch (err) {
//       console.error('❌ Error parsing data:', err);
//       res.code = '4.00';
//       res.end('Bad Request');
//     }
//   }

//   else {
//     res.code = '4.04';
//     res.end('Not Found');
//   }
// });

// // Jalankan CoAP Server
// const COAP_PORT = 5683;
// coapServer.listen(COAP_PORT, '10.170.34.85', () => {
//   console.log(`✅ CoAP Server running on coap://0.0.0.0:${COAP_PORT}`);
// });
// // 192.168.137.1
// // Jalankan Web + WebSocket Server
// app.get('/', (req, res) => {
//   res.sendFile(path.join(__dirname, '../frontend/index.html'));
// });

// const HTTP_PORT = 3000;
// server.listen(HTTP_PORT, () => {
//   console.log(`✅ HTTP/WebSocket running on http://localhost:${HTTP_PORT}`);
// });
