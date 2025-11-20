// ============================================================
// STATE VARIABLES
// ============================================================
let lastTimeObserve = null;
let lastTimeNonObserve = null;

let observeDataCount = 0;
let nonObserveDataCount = 0;

let startTime = Date.now();

let labels = [];
let powerDataObs = [], powerDataNonObs = [];
let throughputDataObs = [], throughputDataNonObs = [];
let delayDataObs = [], delayDataNonObs = [];

// Simpan data terakhir yang valid
let lastValidObserveData = {
  distance: "-",
  power: "-", 
  throughput: "-",
  delay: "-"
};

let lastValidNonObserveData = {
  distance: "-",
  power: "-",
  throughput: "-", 
  delay: "-"
};

// ============================================================
// UTILITY
// ============================================================
function formatNumber(value, decimals = 2) {
  if (value == null || isNaN(value)) return "-";
  return parseFloat(value).toFixed(decimals);
}

function updateLastUpdate(mode) {
  document.getElementById(`${mode}-last-update`).textContent =
    new Date().toLocaleTimeString();
}

function updateDataCounts() {
  document.getElementById("observe-count").textContent = observeDataCount;
  document.getElementById("nonobserve-count").textContent = nonObserveDataCount;
  document.getElementById("total-data").textContent =
    observeDataCount + nonObserveDataCount;

  const activeMinutes = Math.floor((Date.now() - startTime) / 60000);
  document.getElementById("active-time").textContent = `${activeMinutes}m`;
}

function resetDisplay(mode) {
  // Hanya reset jika memang tidak ada data valid sama sekali
  const lastValidData = mode === "observe" ? lastValidObserveData : lastValidNonObserveData;
  
  ["distance", "power", "throughput", "delay"].forEach(id => {
    const value = lastValidData[id] || "-";
    document.getElementById(`${mode}-${id}`).textContent = value;
  });
}

// ============================================================
// UPDATE ESP STATUS (ONLINE / OFFLINE)
// ============================================================
function updateESPStatus(mode, status) {
  const card = document.getElementById(`${mode}-card`);
  const badge = document.getElementById(`${mode}-status`);
  const dot = document.getElementById(`${mode}-status-dot`);
  const label = document.getElementById(`${mode}-esp-status`);
  const overlay = document.getElementById(`${mode}-offline-overlay`);

  console.log(`🔄 Updating ${mode} status to:`, status);

  if (status === "online") {
    card.classList.remove("offline");
    badge.textContent = mode === "observe" ? "Connected" : "Connected";
    badge.className = mode === "observe"
      ? "status-badge status-connected"
      : "status-badge status-connected";

    dot.className = mode === "observe"
      ? "status-dot connected"
      : "status-dot connected";

    label.textContent = "Online";
    overlay.style.display = "none";
  } else {
    card.classList.add("offline");
    badge.textContent = "Offline";
    badge.className = "status-badge status-offline";
    dot.className = "status-dot offline";
    label.textContent = "Offline";
    overlay.style.display = "flex";
  }
}

// ============================================================
// INIT CHARTS
// ============================================================
let powerChart, throughputChart, delayChart;

function initializeCharts() {
  const baseConfig = {
    responsive: true,
    maintainAspectRatio: false,
    tension: 0.4,
    borderWidth: 2,
    fill: true,
  };

  powerChart = new Chart(document.getElementById("powerChart"), {
    type: "line",
    data: {
      labels,
      datasets: [
        { 
          label: "Observe", 
          data: powerDataObs, 
          borderColor: "#3498db", 
          backgroundColor: "rgba(52,152,219,0.15)" 
        },
        { 
          label: "Non-Observe", 
          data: powerDataNonObs, 
          borderColor: "#f39c12", 
          backgroundColor: "rgba(243,156,18,0.15)" 
        }
      ]
    },
    options: baseConfig
  });

  throughputChart = new Chart(document.getElementById("throughputChart"), {
    type: "line",
    data: {
      labels,
      datasets: [
        { 
          label: "Observe", 
          data: throughputDataObs, 
          borderColor: "#3498db", 
          backgroundColor: "rgba(52,152,219,0.15)" 
        },
        { 
          label: "Non-Observe", 
          data: throughputDataNonObs, 
          borderColor: "#f39c12", 
          backgroundColor: "rgba(243,156,18,0.15)" 
        }
      ]
    },
    options: baseConfig
  });

  delayChart = new Chart(document.getElementById("delayChart"), {
    type: "line",
    data: {
      labels,
      datasets: [
        { 
          label: "Observe", 
          data: delayDataObs, 
          borderColor: "#3498db", 
          backgroundColor: "rgba(52,152,219,0.15)" 
        },
        { 
          label: "Non-Observe", 
          data: delayDataNonObs, 
          borderColor: "#f39c12", 
          backgroundColor: "rgba(243,156,18,0.15)" 
        }
      ]
    },
    options: baseConfig
  });
}

function updateCharts() {
  powerChart.update("none");
  throughputChart.update("none");
  delayChart.update("none");
}

// ============================================================
// ADD LOG ENTRY
// ============================================================
function addLogEntry(mode, data, throughput, delay) {
  const row = document.createElement("tr");
  row.innerHTML = `
    <td>${new Date().toLocaleTimeString()}</td>
    <td><span class="mode-badge ${mode === "observe" ? "badge-observe" : "badge-nonobserve"}">
      ${mode === "observe" ? "ESP 1 - Observe" : "ESP 2 - Non-Observe"}
    </span></td>
    <td>${formatNumber(data.distance)}</td>
    <td>${formatNumber(data.power, 3)}</td>
    <td>${formatNumber(throughput)}</td>
    <td>${formatNumber(delay)}</td>
  `;

  const tbody = document.getElementById("logTableBody");
  tbody.prepend(row);

  if (tbody.children.length > 40) tbody.removeChild(tbody.lastChild);
}

// ============================================================
// UPDATE OBSERVE (WEBSOCKET)
// ============================================================
function updateObserve(data) {
  console.log("📨 Observe data received:", data);

  if (!data || data.distance == null) {
    console.log("❌ No valid observe data");
    return; // Tidak update UI jika data tidak valid
  }

  // Simpan data valid
  lastValidObserveData = {
    distance: data.distance,
    power: data.power,
    throughput: data.throughput || 0,
    delay: data.delay || 0
  };

  const now = Date.now();
  const bytes = JSON.stringify(data).length;

  const throughput = data.throughput || (bytes * 8 / ((now - (lastTimeObserve || now)) / 1000 || 1));
  const delay = data.delay || 0;

  // Update UI dengan data valid
  document.getElementById("observe-distance").textContent = formatNumber(data.distance);
  document.getElementById("observe-power").textContent = formatNumber(data.power, 3);
  document.getElementById("observe-throughput").textContent = formatNumber(throughput);
  document.getElementById("observe-delay").textContent = formatNumber(delay);

  // Update charts hanya jika ada data baru
  const t = new Date().toLocaleTimeString();
  labels.push(t);
  powerDataObs.push(data.power);
  throughputDataObs.push(throughput);
  delayDataObs.push(delay);

  if (labels.length > 20) {
    labels.shift();
    powerDataObs.shift();
    throughputDataObs.shift();
    delayDataObs.shift();
    powerDataNonObs.shift();
    throughputDataNonObs.shift();
    delayDataNonObs.shift();
  }

  observeDataCount++;
  document.getElementById("observe-data-count").textContent = observeDataCount;
  updateCharts();
  updateLastUpdate("observe");
  updateDataCounts();
  addLogEntry("observe", data, throughput, delay);

  lastTimeObserve = now;
}

// ============================================================
// UPDATE NON-OBSERVE (WEBSOCKET ONLY)
// ============================================================
function updateNonObserve(data) {
  console.log("📨 Non-Observe data received:", data);

  if (!data || data.distance == null) {
    console.log("❌ No valid non-observe data");
    return; // Tidak update UI jika data tidak valid
  }

  // Simpan data valid
  lastValidNonObserveData = {
    distance: data.distance,
    power: data.power,
    throughput: data.throughput || 0,
    delay: data.delay || 0
  };

  const now = Date.now();
  const bytes = JSON.stringify(data).length;

  const throughput = data.throughput || (bytes * 8 / ((now - (lastTimeNonObserve || now)) / 1000 || 1));
  const delay = data.delay || 0;

  // Update UI dengan data valid
  document.getElementById("nonobserve-distance").textContent = formatNumber(data.distance);
  document.getElementById("nonobserve-power").textContent = formatNumber(data.power, 3);
  document.getElementById("nonobserve-throughput").textContent = formatNumber(throughput);
  document.getElementById("nonobserve-delay").textContent = formatNumber(delay);

  // Update charts hanya jika ada data baru
  const t = new Date().toLocaleTimeString();
  labels.push(t);
  powerDataNonObs.push(data.power);
  throughputDataNonObs.push(throughput);
  delayDataNonObs.push(delay);

  if (labels.length > 20) {
    labels.shift();
    powerDataObs.shift();
    throughputDataObs.shift();
    delayDataObs.shift();
    powerDataNonObs.shift();
    throughputDataNonObs.shift();
    delayDataNonObs.shift();
  }

  nonObserveDataCount++;
  document.getElementById("nonobserve-data-count").textContent = nonObserveDataCount;
  updateCharts();
  updateLastUpdate("nonobserve");
  updateDataCounts();
  addLogEntry("nonobserve", data, throughput, delay);

  lastTimeNonObserve = now;
}

// ============================================================
// WEBSOCKET CONNECTION
// ============================================================
function connectWebSocket() {
  // Determine WebSocket protocol
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}/ws`;
  
  console.log(`🔗 Connecting to WebSocket: ${wsUrl}`);
  const socket = new WebSocket(wsUrl);

  socket.onopen = () => {
    console.log("✅ WebSocket Connected");
    updateESPStatus("observe", "online");
    updateESPStatus("nonobserve", "online");
  };

  socket.onclose = (event) => {
    console.log("❌ WebSocket Disconnected:", event.code, event.reason);
    updateESPStatus("observe", "offline");
    updateESPStatus("nonobserve", "offline");
    
    // Attempt reconnect after 3 seconds
    setTimeout(() => {
      console.log("🔄 Attempting to reconnect WebSocket...");
      connectWebSocket();
    }, 3000);
  };

  socket.onerror = (error) => {
    console.error("❌ WebSocket Error:", error);
    updateESPStatus("observe", "offline");
    updateESPStatus("nonobserve", "offline");
  };

  socket.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      console.log("📨 WebSocket message received:", data);

      // Handle different message types
      if (data.type === "esp_status") {
        console.log("🔄 ESP Status update:", data);
        updateESPStatus("observe", data.observeStatus || "offline");
        updateESPStatus("nonobserve", data.nonObserveStatus || "offline");
      } 
      else if (data.type === "welcome") {
        console.log("👋 WebSocket welcome:", data.message);
      }
      else if (data.mode === "observe") {
        updateObserve(data);
      }
      else if (data.mode === "nonobserve") {
        updateNonObserve(data);
      }
      else {
        // Fallback: assume it's observe data if no mode specified
        console.log("🔍 No mode specified, assuming observe data");
        updateObserve(data);
      }

    } catch (err) {
      console.error("❌ Error parsing WebSocket message:", err, "Raw data:", event.data);
    }
  };

  return socket;
}

// ============================================================
// INITIALIZE - TAMPILKAN DATA AWAL
// ============================================================
function initializeDisplay() {
  // Inisialisasi display dengan data terakhir yang tersimpan
  document.getElementById("observe-distance").textContent = lastValidObserveData.distance;
  document.getElementById("observe-power").textContent = lastValidObserveData.power;
  document.getElementById("observe-throughput").textContent = lastValidObserveData.throughput;
  document.getElementById("observe-delay").textContent = lastValidObserveData.delay;

  document.getElementById("nonobserve-distance").textContent = lastValidNonObserveData.distance;
  document.getElementById("nonobserve-power").textContent = lastValidNonObserveData.power;
  document.getElementById("nonobserve-throughput").textContent = lastValidNonObserveData.throughput;
  document.getElementById("nonobserve-delay").textContent = lastValidNonObserveData.delay;
}

// ============================================================
// INITIALIZE
// ============================================================
document.addEventListener("DOMContentLoaded", () => {
  console.log("🚀 Initializing Dashboard...");
  
  initializeCharts();
  initializeDisplay(); // Tampilkan data awal
  updateDataCounts();
  
  // Initialize WebSocket connection
  connectWebSocket();

  console.log("🎯 Dashboard initialization complete");
});