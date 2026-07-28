// =============================================================================
// main.js — Application bootstrap
//
// Responsibilities:
//   - Fetch /api/config and initialise all modules
//   - Establish Socket.IO connection and dispatch events to modules
//   - App-level state: active view (persisted in localStorage), paused flag
//   - Expose window.App for inline HTML handlers (toggle, pause, clear, modal)
// =============================================================================

const App = (() => {

  // ---------------------------------------------------------------------------
  // Internal state
  // ---------------------------------------------------------------------------

  let _paused = false;
  let _config = null;

  // ---------------------------------------------------------------------------
  // Initialise — fetch config, build modules, connect socket
  // ---------------------------------------------------------------------------

  async function init() {
    // Fetch backend config
    try {
      const res = await fetch('/api/config');
      _config   = await res.json();
    } catch (err) {
      console.error('[App] Failed to load /api/config:', err);
      Topbar.setConnectionState('disconnected');
      return;
    }

    // Build each module with the loaded config
    Topbar.buildMetricCells(_config.metrics);
    Topbar.startThroughputTimer();

    Overview.build(_config);
    Charts.build(_config);
    Analytics.build(_config);

    // Restore saved view (defaults to 'overview')
    const savedView = localStorage.getItem('bda-view') || 'overview';
    setView(savedView, /* persist= */ false);

    // Connect to Socket.IO server
    _connectSocket();
  }

  // ---------------------------------------------------------------------------
  // Socket.IO connection + event handlers
  // ---------------------------------------------------------------------------

  function _connectSocket() {
    Topbar.setConnectionState('connecting');

    // Connect to the same origin (Express server at port 5000)
    const socket = io();

    socket.on('connect', () => {
      console.log('[App] Socket connected');
      Topbar.setConnectionState('connected');
    });

    socket.on('disconnect', () => {
      console.log('[App] Socket disconnected');
      Topbar.setConnectionState('disconnected');
    });

    socket.on('connect_error', () => {
      Topbar.setConnectionState('disconnected');
    });

    // ---- global_stats: emitted once on connect with current aggregate state
    socket.on('global_stats', (stats) => {
      if (!stats) return;
      Topbar.updateMetrics(stats.metrics || {});
      Topbar.updateMessages(stats.totalMessages || 0);
      Topbar.updateSensors(stats.activeSensorCount || 0);
    });

    // ---- sensor_update: main event, fired every ~1s per sensor
    socket.on('sensor_update', (data) => {
      if (_paused) return;

      // Topbar counters
      Topbar.updateMessages(data.totalMessages);
      Topbar.updateSensors(data.activeSensorCount);

      // Recalculate fleet-wide metric averages from global_stats
      // (The consumer emits per-sensor data; we derive the global average
      //  from the rolling stats of all sensors we've received so far.
      //  A cleaner approach would be a separate fleet-avg tracker, but for
      //  a BDA demo this is accurate enough and avoids an extra server event.)
      _updateFleetAvg(data);

      // Overview cards
      Overview.update(data);

      // Analytics: charts, rolling stats, event stream
      Charts.onUpdate(data);
      Analytics.updateStats(data);
      Analytics.addEventRow(data);
    });

    // ---- alert: fired when a reading crosses an anomaly threshold
    socket.on('alert', (alert) => {
      if (_paused) return;
      Analytics.addAlert(alert);
    });
  }

  // ---------------------------------------------------------------------------
  // Fleet-wide metric averages
  //
  // We accumulate a running sum per metric from incoming sensor_update stats
  // and push the recomputed average to the topbar each update.
  //
  // _fleetLatest: { [sensorId]: { [metric]: currentValue } }
  // ---------------------------------------------------------------------------

  const _fleetLatest = {};

  function _updateFleetAvg(data) {
    if (!_config) return;

    // Store this sensor's latest current readings
    _fleetLatest[data.sensorId] = {};
    for (const [key] of Object.entries(_config.metrics)) {
      const v = data.stats?.[key]?.current;
      if (v != null) _fleetLatest[data.sensorId][key] = v;
    }

    // Compute fleet average per metric across all sensors seen so far
    const fleet = {};
    for (const [key, meta] of Object.entries(_config.metrics)) {
      const vals = Object.values(_fleetLatest)
        .map(s => s[key])
        .filter(v => v != null);
      if (vals.length === 0) continue;
      const avg = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100;
      fleet[key] = { avg, unit: meta.unit };
    }

    Topbar.updateMetrics(fleet);
  }

  // ---------------------------------------------------------------------------
  // View switching
  // ---------------------------------------------------------------------------

  function setView(view, persist = true) {
    const views   = ['overview', 'analytics'];
    const btnIds  = { overview: 'btn-overview', analytics: 'btn-analytics' };

    for (const v of views) {
      const el  = document.getElementById(`view-${v}`);
      const btn = document.getElementById(btnIds[v]);
      const active = v === view;

      if (el)  el.classList.toggle('hidden', !active);
      if (btn) btn.classList.toggle('active', active);
    }

    if (persist) localStorage.setItem('bda-view', view);
  }

  // ---------------------------------------------------------------------------
  // Pause / resume — freezes UI without stopping Kafka
  // ---------------------------------------------------------------------------

  function togglePause() {
    _paused = !_paused;

    const btn       = document.getElementById('btn-pause');
    const analytics = document.getElementById('view-analytics');
    const overview  = document.getElementById('view-overview');

    if (btn) {
      btn.textContent = _paused ? '▶ Resume' : '⏸ Pause';
      btn.classList.toggle('paused', _paused);
    }

    // Visual "paused" overlay (CSS ::after pseudo-element)
    analytics?.classList.toggle('paused', _paused);
    overview?.classList.toggle('paused', _paused);
  }

  // ---------------------------------------------------------------------------
  // Clear alerts — delegates to Analytics, resets Topbar counter
  // ---------------------------------------------------------------------------

  function clearAlerts() {
    Analytics.clearAlerts();
  }

  // ---------------------------------------------------------------------------
  // Modal close (called by overlay click and close button)
  // event is passed when called from the overlay onclick so we can check
  // whether the user clicked the backdrop vs the modal box itself
  // ---------------------------------------------------------------------------

  function closeModal(event) {
    if (event && event.target !== document.getElementById('chart-modal')) return;
    Analytics.closePanelModal();
    Charts.closeModal();
  }

  function openPanelModal(panel) {
    Analytics.openPanelModal(panel);
  }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------

  document.addEventListener('DOMContentLoaded', init);

  // ---------------------------------------------------------------------------
  // Public API — exposed on window.App for inline HTML handlers
  // ---------------------------------------------------------------------------

  return {
    setView,
    togglePause,
    clearAlerts,
    closeModal,
    openPanelModal,
  };

})();

window.App = App;
