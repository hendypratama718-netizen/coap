const coap = require('coap');
const db = require('./db');

setInterval(() => {
  const req = coap.request('coap://192.168.4.1/sensor'); // ganti IP ESP32 kamu

  req.on('response', res => {
    const data = res.payload.toString();
    console.log("Polled Data:", data);

    db.query('INSERT INTO sensor_data (value) VALUES (?)', [data], (err) => {
      if (err) console.error(err);
    });
  });

  req.end();
}, 10000); // setiap 10 detik
