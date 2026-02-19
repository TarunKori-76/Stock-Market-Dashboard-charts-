const FINNHUB_KEY = "d6beb5hr01qnr27klbj0d6beb5hr01qnr27klbjg";

// UI Elements
const watchlistEl = document.getElementById("watchlist");
const symbolInput = document.getElementById("symbolInput");
const addBtn = document.getElementById("addBtn");

const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const refreshBtn = document.getElementById("refreshBtn");
const pollStatus = document.getElementById("pollStatus");

const stockName = document.getElementById("stockName");
const stockSymbol = document.getElementById("stockSymbol");
const stockPrice = document.getElementById("stockPrice");
const stockChange = document.getElementById("stockChange");

const dayRange = document.getElementById("dayRange");
const openPrice = document.getElementById("openPrice");
const prevClose = document.getElementById("prevClose");

const tableBody = document.getElementById("tableBody");

// Chart.js
let chartInstance = null;

// Polling
let pollTimer = null;
const POLL_INTERVAL = 10000;

// App state
let watchlist = JSON.parse(localStorage.getItem("watchlistStocks")) || ["AAPL", "TSLA", "MSFT", "AMZN"];
let selectedSymbol = localStorage.getItem("selectedSymbol") || watchlist[0];

const lastPrices = {};

// ------------------------------
// Helpers
// ------------------------------
function saveState(){
  localStorage.setItem("watchlistStocks", JSON.stringify(watchlist));
  localStorage.setItem("selectedSymbol", selectedSymbol);
}

function fmt(n){
  if(n === null || n === undefined || isNaN(n)) return "—";
  return Number(n).toFixed(2);
}

function changeClass(val){
  if(val > 0) return "pos";
  if(val < 0) return "neg";
  return "";
}

function setPollingStatus(text){
  pollStatus.textContent = text;
}

// ------------------------------
// Finnhub fetch
// ------------------------------
async function fetchQuote(symbol){
  const url = `https://finnhub.io/api/v1/quote?symbol=${symbol}&token=${FINNHUB_KEY}`;
  const res = await fetch(url);

  if(!res.ok) throw new Error("API error");

  const data = await res.json();

  // Finnhub fields:
  // c = current
  // o = open
  // h = high
  // l = low
  // pc = previous close
  if(!data || data.c === 0) throw new Error("No data");

  return {
    symbol,
    close: data.c,
    open: data.o,
    high: data.h,
    low: data.l,
    prev: data.pc
  };
}

// ------------------------------
// UI Render
// ------------------------------
function renderWatchlist(stocksData = {}){
  watchlistEl.innerHTML = "";

  watchlist.forEach(sym => {
    const data = stocksData[sym];

    const item = document.createElement("div");
    item.className = "w-item" + (sym === selectedSymbol ? " active" : "");

    const left = document.createElement("div");
    left.className = "w-left";

    const s1 = document.createElement("div");
    s1.className = "w-sym";
    s1.textContent = sym;

    const s2 = document.createElement("div");
    s2.className = "w-price";
    s2.textContent = data ? `$ ${fmt(data.close)}` : "—";

    left.appendChild(s1);
    left.appendChild(s2);

    const right = document.createElement("div");
    right.className = "w-right";

    if(data){
      const prev = lastPrices[sym] ?? data.prev ?? data.close;
      const diff = data.close - prev;
      const pct = (diff / prev) * 100;

      right.innerHTML = `<span class="${changeClass(diff)}">${diff >= 0 ? "+" : ""}${fmt(diff)} (${fmt(pct)}%)</span>`;
    }else{
      right.textContent = "—";
    }

    item.appendChild(left);
    item.appendChild(right);

    item.addEventListener("click", () => {
      selectedSymbol = sym;
      saveState();

      if(chartInstance){
        chartInstance.data.labels = [];
        chartInstance.data.datasets[0].data = [];
        chartInstance.update();
      }

      refreshAll();
    });

    watchlistEl.appendChild(item);
  });
}

function updateMainCard(data){
  stockName.textContent = data.symbol;
  stockSymbol.textContent = `Updated: ${new Date().toLocaleTimeString()}`;

  stockPrice.textContent = `$ ${fmt(data.close)}`;

  const prev = lastPrices[data.symbol] ?? data.prev ?? data.close;
  const diff = data.close - prev;
  const pct = (diff / prev) * 100;

  stockChange.className = "change " + changeClass(diff);
  stockChange.textContent = `${diff >= 0 ? "+" : ""}${fmt(diff)} (${fmt(pct)}%)`;

  dayRange.textContent = `${fmt(data.low)} / ${fmt(data.high)}`;
  openPrice.textContent = `$ ${fmt(data.open)}`;
  prevClose.textContent = `$ ${fmt(data.prev)}`;
}

function updateTable(stocksData){
  tableBody.innerHTML = "";

  watchlist.forEach(sym => {
    const data = stocksData[sym];
    if(!data) return;

    const prev = lastPrices[sym] ?? data.prev ?? data.close;
    const diff = data.close - prev;

    const row = document.createElement("div");
    row.className = "t-row";

    row.innerHTML = `
      <div><b>${sym}</b></div>
      <div>$ ${fmt(data.close)}</div>
      <div class="${changeClass(diff)}"><b>${diff >= 0 ? "+" : ""}${fmt(diff)}</b></div>
      <div>${fmt(data.high)}</div>
      <div>${fmt(data.low)}</div>
    `;

    tableBody.appendChild(row);
  });
}

// ------------------------------
// Chart
// ------------------------------
function initChart(){
  const ctx = document.getElementById("chart");

  chartInstance = new Chart(ctx, {
    type: "line",
    data: {
      labels: [],
      datasets: [{
        label: "Price",
        data: [],
        tension: 0.35,
        borderWidth: 2,
        pointRadius: 0
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: "#aeb8d4" } },
        y: { ticks: { color: "#aeb8d4" } }
      }
    }
  });
}

function pushChartPoint(price){
  if(!chartInstance) return;

  const t = new Date();
  const label = t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  chartInstance.data.labels.push(label);
  chartInstance.data.datasets[0].data.push(price);

  if(chartInstance.data.labels.length > 25){
    chartInstance.data.labels.shift();
    chartInstance.data.datasets[0].data.shift();
  }

  chartInstance.update();
}

// ------------------------------
// Core refresh logic
// ------------------------------
async function refreshAll(){
  try{
    if(FINNHUB_KEY === "PASTE_YOUR_KEY_HERE"){
      setPollingStatus("❌ Add your Finnhub API key in script.js");
      return;
    }

    setPollingStatus("Fetching latest market data...");

    const stocksData = {};

    for(const sym of watchlist){
      try{
        const data = await fetchQuote(sym);
        stocksData[sym] = data;
      }catch(err){
        // ignore invalid symbols
      }
    }

    renderWatchlist(stocksData);

    const selectedData = stocksData[selectedSymbol];

    if(selectedData){
      updateMainCard(selectedData);
      pushChartPoint(selectedData.close);

      // update last prices
      watchlist.forEach(sym => {
        if(stocksData[sym]) lastPrices[sym] = stocksData[sym].prev ?? stocksData[sym].close;
      });

      updateTable(stocksData);

      setPollingStatus(`Polling: updated at ${new Date().toLocaleTimeString()}`);
    }else{
      setPollingStatus("No data for selected symbol. Try AAPL / TSLA.");
    }

  }catch(err){
    setPollingStatus("Error fetching data. Try Refresh.");
  }
}

// ------------------------------
// Polling controls
// ------------------------------
function startPolling(){
  if(pollTimer) return;
  setPollingStatus("Polling: started");
  pollTimer = setInterval(refreshAll, POLL_INTERVAL);
}

function stopPolling(){
  clearInterval(pollTimer);
  pollTimer = null;
  setPollingStatus("Polling: stopped");
}

// ------------------------------
// Add stock
// ------------------------------
function addSymbol(){
  const sym = symbolInput.value.trim().toUpperCase();
  if(!sym) return;

  if(!watchlist.includes(sym)){
    watchlist.unshift(sym);
    selectedSymbol = sym;
    saveState();
  }

  symbolInput.value = "";
  refreshAll();
}

// ------------------------------
// Events
// ------------------------------
addBtn.addEventListener("click", addSymbol);

symbolInput.addEventListener("keydown", (e) => {
  if(e.key === "Enter") addSymbol();
});

startBtn.addEventListener("click", () => {
  startPolling();
  refreshAll();
});

stopBtn.addEventListener("click", stopPolling);
refreshBtn.addEventListener("click", refreshAll);

// ------------------------------
// Init
// ------------------------------
initChart();
renderWatchlist();
refreshAll();
