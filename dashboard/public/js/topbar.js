// =============================================================================
// topbar.js — Topbar module
//
// Responsibilities:
//   - Connection status pill (connecting / connected / disconnected)
//   - Fleet-wide metric average cells (built from /api/config, updated live)
//   - Counter values: messages, sensors, alerts, throughput
//
// Exported as window.Topbar so other modules can call Topbar.update*()
// =============================================================================

const Topbar = (() => {

  // ---------------------------------------------------------------------------
  // Internal state
  // ---------------------------------------------------------------------------

  let _msgThisSecond  = 0;
  let _totalAlerts    = 0;
  let _throughputTimer = null;

  // ---------------------------------------------------------------------------
  // Build the metric average cells from config
  // Called once after /api/config is loaded
  // ---------------------------------------------------------------------------

  function buildMetricCells(metrics) {
    const container = document.getElementById('topbar-metrics');
    if (!container) return;
    container.innerHTML = '';

    for (const [key, meta] of Object.entries(metrics)) {
      const cell = document.createElement('div');
      cell.className = 'metric-stat';
      cell.innerHTML = `
        <span class="metric-stat-label">${meta.icon} ${key.toUpperCase()}</span>
        <span class="metric-stat-value mono" id="ts-${key}" style="color:${meta.color}">—</span>
      `;
      container.appendChild(cell);
    }
  }

  // ---------------------------------------------------------------------------
  // Update fleet-wide metric averages (called on global_stats or each update)
  // metrics: { temperature: { avg, unit }, humidity: { avg, unit }, ... }
  // ---------------------------------------------------------------------------

  function updateMetrics(metrics) {
    for (const [key, data] of Object.entries(metrics)) {
      const el = document.getElementById(`ts-${key}`);
      if (el) el.textContent = `${data.avg}${data.unit}`;
    }
  }

  // ---------------------------------------------------------------------------
  // Connection status
  // state: 'connecting' | 'connected' | 'disconnected'
  // ---------------------------------------------------------------------------

  function setConnectionState(state) {
    const pill  = document.getElementById('conn-pill');
    const label = document.getElementById('conn-label');
    if (!pill || !label) return;

    pill.className = `conn-pill ${state}`;
    const labels = {
      connecting:    'CONNECTING',
      connected:     'LIVE',
      disconnected:  'DISCONNECTED',
    };
    label.textContent = labels[state] || state.toUpperCase();
  }

  // ---------------------------------------------------------------------------
  // Counter updates
  // ---------------------------------------------------------------------------

  function updateMessages(total) {
    const el = document.getElementById('hdr-messages');
    if (el) el.textContent = total.toLocaleString();

    // Throughput accounting — _msgThisSecond is reset each second by the timer
    _msgThisSecond++;
  }

  function updateSensors(count) {
    const el = document.getElementById('hdr-sensors');
    if (el) el.textContent = count;
  }

  function incrementAlerts() {
    _totalAlerts++;
    const el = document.getElementById('hdr-alerts');
    if (el) {
      el.textContent = _totalAlerts;
      el.classList.toggle('has-alerts', _totalAlerts > 0);
    }
  }

  function resetAlerts() {
    _totalAlerts = 0;
    const el = document.getElementById('hdr-alerts');
    if (el) {
      el.textContent = '0';
      el.classList.remove('has-alerts');
    }
  }

  function startThroughputTimer() {
    if (_throughputTimer) clearInterval(_throughputTimer);
    _throughputTimer = setInterval(() => {
      const el = document.getElementById('hdr-rate');
      if (el) el.textContent = `${_msgThisSecond}/s`;
      _msgThisSecond = 0;
    }, 1000);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  return {
    buildMetricCells,
    updateMetrics,
    setConnectionState,
    updateMessages,
    updateSensors,
    incrementAlerts,
    resetAlerts,
    startThroughputTimer,
  };

})();

// Expose globally so index.html inline handlers and other modules can access
window.Topbar = Topbar;
