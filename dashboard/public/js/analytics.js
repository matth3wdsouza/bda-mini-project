// =============================================================================
// analytics.js — Analytics view module
//
// Responsibilities:
//   - Sensor selector buttons (delegates active state to charts.js)
//   - Rolling stats panel (current / min / max / avg per metric)
//   - Anomaly alert feed (with severity colouring and timestamps)
//   - Raw event stream table (with horizontal scroll, collapsible)
//
// All display limits (alert max, event max) are read from dashboard config.
// =============================================================================

const Analytics = (() => {

  // ---------------------------------------------------------------------------
  // Internal state
  // ---------------------------------------------------------------------------

  let _config     = null;
  let _alertCount = 0;

  // Max items kept in the DOM (from dashboard config)
  let _alertMax = 100;
  let _eventMax = 50;

  // ---------------------------------------------------------------------------
  // Build sensor selector and stats panel skeleton
  // Called once after /api/config loads
  // ---------------------------------------------------------------------------

  function build(config) {
    _config   = config;
    _alertMax = config.dashboard.alertMaxDisplayed || 100;
    _eventMax = config.dashboard.eventFeedMax      || 50;

    _buildSensorSelector(config);
    _buildStatsGrid(config);
  }

  // Sensor selector buttons — one per sensor
  function _buildSensorSelector(config) {
    const container = document.getElementById('sensor-selector');
    if (!container) return;
    container.innerHTML = '';

    config.sensors.forEach((sensor, i) => {
      const btn = document.createElement('button');
      btn.className = 'sensor-btn' + (i === 0 ? ' active' : '');
      btn.dataset.sensorId = sensor.id;
      btn.textContent = sensor.id;
      btn.title = `${sensor.zone} · ${sensor.building}`;
      btn.onclick = () => Charts.setActiveSensor(sensor.id);
      container.appendChild(btn);
    });

    // Activate first sensor by default
    if (config.sensors.length > 0) {
      Charts.setActiveSensor(config.sensors[0].id);
    }
  }

  // Stats panel: 2-column grid, one cell per metric
  function _buildStatsGrid(config) {
    const grid = document.getElementById('stats-grid');
    if (!grid) return;
    grid.innerHTML = '';

    for (const [key, meta] of Object.entries(config.metrics)) {
      const cell = document.createElement('div');
      cell.className = 'stat-cell';
      cell.id = `stat-cell-${key}`;

      cell.innerHTML = `
        <div class="stat-cell-metric">
          <span style="color:${meta.color}">${meta.icon}</span>
          ${key.toUpperCase()}
        </div>
        <div class="stat-row current">
          <span class="stat-row-label">Current</span>
          <span class="stat-row-value mono" id="stat-cur-${key}">—<small style="color:var(--text-muted);font-size:10px"> ${meta.unit}</small></span>
        </div>
        <div class="stat-row">
          <span class="stat-row-label">Avg (rolling)</span>
          <span class="stat-row-value mono" id="stat-avg-${key}">—</span>
        </div>
        <div class="stat-row">
          <span class="stat-row-label">Min</span>
          <span class="stat-row-value mono" id="stat-min-${key}">—</span>
        </div>
        <div class="stat-row">
          <span class="stat-row-label">Max</span>
          <span class="stat-row-value mono" id="stat-max-${key}">—</span>
        </div>
      `;

      grid.appendChild(cell);
    }
  }

  // ---------------------------------------------------------------------------
  // Update rolling stats for the currently selected sensor
  // data: sensor_update payload { sensorId, stats }
  // ---------------------------------------------------------------------------

  function updateStats(data) {
    if (!_config) return;

    // Only show stats for the sensor currently selected in the charts
    if (data.sensorId !== Charts.getActiveSensor()) return;

    // Update the label
    const sensor = _config.sensors.find(s => s.id === data.sensorId);
    const label  = document.getElementById('stats-sensor-label');
    if (label && sensor) label.textContent = sensor.zone;

    // Update each metric cell
    for (const [key, meta] of Object.entries(_config.metrics)) {
      const s = data.stats?.[key];
      if (!s) continue;

      const cur = document.getElementById(`stat-cur-${key}`);
      const avg = document.getElementById(`stat-avg-${key}`);
      const min = document.getElementById(`stat-min-${key}`);
      const max = document.getElementById(`stat-max-${key}`);

      if (cur) cur.innerHTML = `${s.current}<small style="color:var(--text-muted);font-size:10px"> ${meta.unit}</small>`;
      if (avg) avg.textContent = s.avg != null    ? `${s.avg}${meta.unit}`    : '—';
      if (min) min.textContent = s.min != null    ? `${s.min}${meta.unit}`    : '—';
      if (max) max.textContent = s.max != null    ? `${s.max}${meta.unit}`    : '—';
    }
  }

  // ---------------------------------------------------------------------------
  // Add an alert to the feed
  // alert: { zone, building, metric, value, unit, severity, message, timestamp }
  // ---------------------------------------------------------------------------

  function addAlert(alert) {
    _alertCount++;

    // Update badge
    const badge = document.getElementById('alert-badge');
    if (badge) {
      badge.textContent = _alertCount;
      badge.classList.add('has-alerts');
    }

    // Topbar alert counter
    if (window.Topbar) Topbar.incrementAlerts();

    // Hide empty state
    const empty = document.getElementById('alerts-empty');
    if (empty) empty.classList.add('hidden');

    const feed = document.getElementById('alert-feed');
    if (!feed) return;

    const time = new Date(alert.timestamp).toTimeString().slice(0, 8);
    const severityClass = `severity-${alert.severity}`;

    const item = document.createElement('div');
    item.className = `alert-item ${severityClass}`;
    item.innerHTML = `
      <div class="alert-item-header">
        <span class="alert-item-loc">
          ${alert.zone}
          <span class="alert-severity-tag">${alert.severity.toUpperCase()}</span>
        </span>
        <span class="alert-item-time">${time}</span>
      </div>
      <div class="alert-item-msg">${alert.message}</div>
    `;

    // Prepend: newest at top
    feed.insertBefore(item, feed.firstChild);

    // Trim to max
    while (feed.children.length > _alertMax) {
      feed.removeChild(feed.lastChild);
    }
  }

  function clearAlerts() {
    _alertCount = 0;

    const feed  = document.getElementById('alert-feed');
    const badge = document.getElementById('alert-badge');
    const empty = document.getElementById('alerts-empty');

    if (feed)  feed.innerHTML = '';
    if (badge) { badge.textContent = '0'; badge.classList.remove('has-alerts'); }
    if (empty) {
      empty.classList.remove('hidden');
      feed.appendChild(empty);
    }

    if (window.Topbar) Topbar.resetAlerts();
  }

  // ---------------------------------------------------------------------------
  // Add a row to the raw event stream table
  // data: sensor_update payload
  // ---------------------------------------------------------------------------

  function addEventRow(data) {
    if (!_config) return;

    const tbody = document.getElementById('events-tbody');
    if (!tbody) return;

    const time   = new Date(data.timestamp).toTimeString().slice(0, 8);
    const hasAlert = data.alerts && data.alerts.length > 0;

    // Compute simple status string for the row
    const statusText = hasAlert ? 'ALERT' : 'OK';
    const statusClass = hasAlert ? 'event-status-crit' : 'event-status-ok';

    // Build metric cells in config order
    const metricCells = Object.entries(_config.metrics).map(([key]) => {
      const val = data.readings?.[key];
      return `<td>${val != null ? val : '—'}</td>`;
    }).join('');

    const row = document.createElement('tr');
    row.className = hasAlert ? 'event-alert' : 'event-new';
    row.innerHTML = `
      <td>${time}</td>
      <td>${data.sensorId}</td>
      <td>${data.zone}</td>
      ${metricCells}
      <td class="${statusClass}">${statusText}</td>
    `;

    // Prepend: newest at top
    tbody.insertBefore(row, tbody.firstChild);

    // Trim to max
    while (tbody.children.length > _eventMax) {
      tbody.removeChild(tbody.lastChild);
    }

    // Remove 'new' class after one cycle (visual settle)
    setTimeout(() => row.classList.remove('event-new'), 800);
  }

  // ---------------------------------------------------------------------------
  // Panel modal — show stats, alerts, or event stream fullscreen
  // panel: 'stats' | 'alerts' | 'events'
  //
  // Instead of cloning (which gives a dead snapshot), we physically move the
  // live panel element into the modal wrapper. On close we move it back.
  // This means Socket.IO updates continue hitting the real DOM nodes, so the
  // modal stays live — new alerts and event rows appear as they arrive.
  // ---------------------------------------------------------------------------

  // Tracks where we moved a panel from so we can return it
  let _movedPanel   = null; // the element we moved
  let _movedBack    = null; // its original parent
  let _movedBefore  = null; // its original next sibling (for reinsertion order)

  const _panelConfig = {
    stats:  { id: 'stats-panel',  title: () => 'ROLLING STATS · ' + (document.getElementById('stats-sensor-label')?.textContent || '') },
    alerts: { id: 'alerts-panel', title: () => 'ANOMALY ALERTS' },
    events: { id: 'events-panel', title: () => 'LIVE EVENT STREAM · KAFKA · iot-sensors' },
  };

  function openPanelModal(panel) {
    const cfg       = _panelConfig[panel];
    const source    = cfg && document.getElementById(cfg.id);
    const overlay   = document.getElementById('chart-modal');
    const titleEl   = document.getElementById('modal-title');
    const chartWrap = document.getElementById('modal-chart-wrap');
    if (!source || !overlay || !titleEl || !chartWrap) return;

    // Hide the chart canvas — this modal is showing a panel instead
    const canvas = document.getElementById('modal-chart');
    if (canvas) canvas.style.display = 'none';

    // Record where the panel lives so we can put it back
    _movedBack   = source.parentNode;
    _movedBefore = source.nextSibling;
    _movedPanel  = source;

    // Apply expanded styles before moving
    source.classList.add('panel-modal-expanded');

    // For events: expand the collapsed wrap
    if (panel === 'events') {
      const wrap = source.querySelector('#events-wrap');
      if (wrap) wrap.classList.remove('collapsed');
    }

    chartWrap.appendChild(source);
    titleEl.textContent = cfg.title();
    overlay.classList.remove('hidden');
  }

  function closePanelModal() {
    if (!_movedPanel || !_movedBack) return;

    // Restore the chart canvas
    const canvas = document.getElementById('modal-chart');
    if (canvas) canvas.style.display = '';

    // Remove expanded styles
    _movedPanel.classList.remove('panel-modal-expanded');

    // Return the panel to its original position
    _movedBack.insertBefore(_movedPanel, _movedBefore);

    _movedPanel  = null;
    _movedBack   = null;
    _movedBefore = null;
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  return {
    build,
    updateStats,
    addAlert,
    clearAlerts,
    addEventRow,
    openPanelModal,
    closePanelModal,
  };

})();

window.Analytics = Analytics;
