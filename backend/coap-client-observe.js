const coap = require('coap');
const db = require('./db');

const req = coap.request({
  hostname: '192.168.4.1', // ganti dengan IP ESP32 kamu
  pathname: '/sensor',
  observe: true,
  method: 'GET'
});

req.on('response', res => {
  res.on('data', chunk => {
    const data = chunk.toString();
    console.log("Observe Data:", data);

    db.query('INSERT INTO sensor_data (value) VALUES (?)', [data], (err) => {
      if (err) console.error(err);
    });
  });
});

req.end();
