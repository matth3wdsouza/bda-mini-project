// =============================================================================
// overview.js — Overview view module
//
// Responsibilities:
//   - Build the 6 sensor cards from /api/config
//   - Update card readings + status colour on each sensor_update event
//   - Manage the alert banner (show/hide based on active anomalies)
//
// Status is computed on the frontend from config thresholds, giving 3 tiers:
//   ok   — all metrics within [normalMin, normalMax]
//   warn — any metric between normalMax/Min and anomalyMax/Min (soft breach)
//   crit — any metric beyond anomalyMax/Min (hard anomaly)
// =============================================================================

const Overview = (() => {

  // ---------------------------------------------------------------------------
  // Internal state
  // ---------------------------------------------------------------------------

  let _config = null;

  // sensorId → current worst status ('ok' | 'warn' | 'crit')
  const _sensorStatus = {};

  // Set of sensorIds currently in 'crit' state (drives the banner)
  const _critSensors = new Set();

  // ---------------------------------------------------------------------------
  // Build sensor cards from config
  // Called once after /api/config loads
  // ---------------------------------------------------------------------------

  function build(config) {
    _config = config;
    const grid = document.getElementById('sensor-grid');
    if (!grid) return;
    grid.innerHTML = '';

    for (const sensor of config.sensors) {
      const card = document.createElement('div');
      card.className = 'sensor-card status-ok';
      card.id = `card-${sensor.id}`;

      // Build metric cells — one per metric in config order
      const metricCells = Object.entries(config.metrics).map(([key, meta]) => `
        <div class="card-metric">
          <div class="card-metric-label">${meta.icon} ${key}</div>
          <div class="card-metric-value mono" id="cm-${sensor.id}-${key}">
            —<span class="card-metric-unit">${meta.unit}</span>
          </div>
        </div>
      `).join('');

      card.innerHTML = `
        <div class="card-header">
          <div>
            <div class="card-zone">${sensor.zone}</div>
            <div class="card-building">${sensor.building}</div>
          </div>
          <div class="card-status-badge" id="badge-${sensor.id}">
            <span class="card-status-dot"></span>
            <span class="card-status-label">NORMAL</span>
          </div>
        </div>
        <div class="card-metrics">${metricCells}</div>
        <div class="card-id">${sensor.id}</div>
      `;

      grid.appendChild(card);
      _sensorStatus[sensor.id] = 'ok';
    }
  }

  // ---------------------------------------------------------------------------
  // Compute status for a single metric value against config thresholds
  // Returns: 'ok' | 'warn' | 'crit'
  // ---------------------------------------------------------------------------

  function _metricStatus(value, meta) {
    if (value < meta.anomalyMin || value > meta.anomalyMax) return 'crit';
    if (value < meta.normalMin  || value > meta.normalMax)  return 'warn';
    return 'ok';
  }

  // Worst status across multiple metrics (ok < warn < crit)
  const _statusRank = { ok: 0, warn: 1, crit: 2 };

  function _worstStatus(statuses) {
    return statuses.reduce((worst, s) =>
      _statusRank[s] > _statusRank[worst] ? s : worst, 'ok');
  }

  // ---------------------------------------------------------------------------
  // Update a single sensor card with fresh readings
  // Called by main.js on each sensor_update event
  // ---------------------------------------------------------------------------

  function update(data) {
    if (!_config) return;

    const { sensorId, readings } = data;
    const card = document.getElementById(`card-${sensorId}`);
    if (!card) return;

    // Compute per-metric statuses and update value cells
    const statuses = [];

    for (const [key, meta] of Object.entries(_config.metrics)) {
      const value = readings[key];
      if (value == null) continue;

      // Update displayed value
      const cell = document.getElementById(`cm-${sensorId}-${key}`);
      if (cell) {
        cell.innerHTML = `${value}<span class="card-metric-unit">${meta.unit}</span>`;
      }

      statuses.push(_metricStatus(value, meta));
    }

    const newStatus = _worstStatus(statuses);
    const prevStatus = _sensorStatus[sensorId];

    // Only update DOM and flash if status changed
    if (newStatus !== prevStatus) {
      card.className = `sensor-card status-${newStatus}`;
      _sensorStatus[sensorId] = newStatus;

      // Update the status badge label
      const labelEl = document.querySelector(`#badge-${sensorId} .card-status-label`);
      if (labelEl) {
        labelEl.textContent = { ok: 'NORMAL', warn: 'WARNING', crit: 'ANOMALY' }[newStatus];
      }

      // Brief flash to catch peripheral attention
      card.classList.remove('flash');
      // Force reflow so the animation re-triggers
      void card.offsetWidth;
      card.classList.add('flash');
    }

    // Track crit sensors for the banner
    if (newStatus === 'crit') {
      _critSensors.add(sensorId);
    } else {
      _critSensors.delete(sensorId);
    }

    _updateBanner();
  }

  // ---------------------------------------------------------------------------
  // Alert banner — shown when any sensor is in 'crit' state
  // ---------------------------------------------------------------------------

  function _updateBanner() {
    const banner = document.getElementById('alert-banner');
    const text   = document.getElementById('alert-banner-text');
    if (!banner || !text) return;

    if (_critSensors.size === 0) {
      banner.classList.add('hidden');
      return;
    }

    banner.classList.remove('hidden');

    // Build human-readable message from sensor zones
    const zones = [..._critSensors].map(id => {
      const sensor = _config.sensors.find(s => s.id === id);
      return sensor ? sensor.zone : id;
    });

    if (zones.length === 1) {
      text.textContent = `Anomaly detected in ${zones[0]}`;
    } else {
      text.textContent = `Anomalies detected in ${zones.slice(0, -1).join(', ')} and ${zones.at(-1)}`;
    }
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  return { build, update };

})();

window.Overview = Overview;
