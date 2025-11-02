let lastTimeObserve = null;
let lastTimeNonObserve = null;

// Data grafik
let powerDataObs = [];
let powerDataNonObs = [];
let throughputDataObs = [];
let throughputDataNonObs = [];
let delayDataObs = [];
let delayDataNonObs = [];
let labels = [];

// ==========================
// Chart.js Setup
// ==========================
const ctxPower = document.getElementById('powerChart').getContext('2d');
const ctxThroughput = document.getElementById('throughputChart').getContext('2d');
const ctxDelay = document.getElementById('delayChart').getContext('2d');

const chartPower = new Chart(ctxPower, {
  type: 'line',
  data: {
    labels,
    datasets: [
      { label: 'Observe', data: powerDataObs, borderColor: 'blue', fill: false },
      { label: 'Non-Observe', data: powerDataNonObs, borderColor: 'red', fill: false }
    ]
  }
});

const chartThroughput = new Chart(ctxThroughput, {
  type: 'line',
  data: {
    labels,
    datasets: [
      { label: 'Observe', data: throughputDataObs, borderColor: 'blue', fill: false },
      { label: 'Non-Observe', data: throughputDataNonObs, borderColor: 'red', fill: false }
    ]
  }
});

const chartDelay = new Chart(ctxDelay, {
  type: 'line',
  data: {
    labels,
    datasets: [
      { label: 'Observe', data: delayDataObs, borderColor: 'blue', fill: false },
      { label: 'Non-Observe', data: delayDataNonObs, borderColor: 'red', fill: false }
    ]
  }
});

// ==========================
// Fungsi Update OBSERVE
// ==========================
function updateObserve(data) {
  console.log('📩 Data OBSERVE diterima:', data);
  
  const now = Date.now();
  const power = (data.voltage * (data.current / 1000)).toFixed(3);
  const bytesReceived = JSON.stringify(data).length;
  const throughput = ((bytesReceived * 8) / ((now - (lastTimeObserve || now)) / 1000 || 1)).toFixed(2);

  // Perbaikan perhitungan delay
  let delay = 0;
  if (data.timestamp) {
    const serverTime = new Date(data.timestamp).getTime();
    if (!isNaN(serverTime)) {
      delay = now - serverTime;
    }
  }

  // Update tabel HTML
  document.getElementById("observe-distance").textContent = data.distance.toFixed(2);
  document.getElementById("observe-current").textContent = data.current.toFixed(2);
  document.getElementById("observe-voltage").textContent = data.voltage.toFixed(2);
  document.getElementById("observe-power").textContent = power;
  document.getElementById("observe-throughput").textContent = throughput;
  document.getElementById("observe-delay").textContent = delay.toFixed(2);

  // Update grafik
  const timeLabel = new Date().toLocaleTimeString();
  labels.push(timeLabel);
  powerDataObs.push(parseFloat(power));
  throughputDataObs.push(parseFloat(throughput));
  delayDataObs.push(delay);

  // Batasi data grafik agar tidak terlalu panjang
  if (labels.length > 20) {
    labels.shift();
    powerDataObs.shift();
    throughputDataObs.shift();
    delayDataObs.shift();
  }

  chartPower.update();
  chartThroughput.update();
  chartDelay.update();

  lastTimeObserve = now;
}

// ==========================
// Fungsi Ambil NON-OBSERVE
// ==========================
function fetchNonObserve() {
  console.log('🔄 Fetching NON-OBSERVE data...');
  
  fetch("/api/nonobserve")
    .then(res => {
      console.log('📡 Response status:', res.status);
      return res.json();
    })
    .then(data => {
      console.log('📩 Data NON-OBSERVE diterima:', data);
      
      const now = Date.now();
      const power = (data.voltage * (data.current / 1000)).toFixed(3);
      const bytesReceived = JSON.stringify(data).length;
      const throughput = ((bytesReceived * 8) / ((now - (lastTimeNonObserve || now)) / 1000 || 1)).toFixed(2);

      // Perbaikan perhitungan delay
      let delay = 0;
      if (data.timestamp) {
        const serverTime = new Date(data.timestamp).getTime();
        if (!isNaN(serverTime)) {
          delay = now - serverTime;
        }
      }

      // Update tabel HTML
      document.getElementById("nonobserve-distance").textContent = data.distance.toFixed(2);
      document.getElementById("nonobserve-current").textContent = data.current.toFixed(2);
      document.getElementById("nonobserve-voltage").textContent = data.voltage.toFixed(2);
      document.getElementById("nonobserve-power").textContent = power;
      document.getElementById("nonobserve-throughput").textContent = throughput;
      document.getElementById("nonobserve-delay").textContent = delay.toFixed(2);

      // Update grafik
      const timeLabel = new Date().toLocaleTimeString();
      labels.push(timeLabel);
      powerDataNonObs.push(parseFloat(power));
      throughputDataNonObs.push(parseFloat(throughput));
      delayDataNonObs.push(delay);

      // Batasi data grafik
      if (labels.length > 20) {
        labels.shift();
        powerDataNonObs.shift();
        throughputDataNonObs.shift();
        delayDataNonObs.shift();
      }

      chartPower.update();
      chartThroughput.update();
      chartDelay.update();

      lastTimeNonObserve = now;
    })
    .catch(err => console.error("❌ Gagal ambil Non-Observe:", err));
}

// ==========================
// WebSocket untuk OBSERVE
// ==========================
const socket = new WebSocket(`ws://${location.hostname}:3000`);

socket.onopen = () => {
  console.log("✅ WebSocket connected");
  document.getElementById("ws-status").textContent = "🟢 Connected";
};

socket.onclose = () => {
  console.log("⚠️ WebSocket disconnected");
  document.getElementById("ws-status").textContent = "🔴 Disconnected";
};

socket.onerror = (err) => {
  console.error("❌ WebSocket error:", err);
  document.getElementById("ws-status").textContent = "🔴 Error";
};

socket.onmessage = (event) => {
  console.log("📩 WebSocket message:", event.data);
  try {
    const data = JSON.parse(event.data);
    if (data.mode === "observe") {
      updateObserve(data);
    }
    // IGNORE data nonobserve dari WebSocket - hanya gunakan HTTP polling
  } catch (err) {
    console.error("Error parsing WebSocket message:", err);
  }
};

// ==========================
// Interval Non-Observe Polling
// ==========================
setInterval(fetchNonObserve, 5000);

// Jalankan pertama kali
fetchNonObserve();