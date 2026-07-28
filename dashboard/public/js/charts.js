// =============================================================================
// charts.js — Live chart module
//
// Responsibilities:
//   - Build one chart card per metric in the Analytics view
//   - Maintain a rolling time-windowed data buffer per (sensor, metric)
//   - Render data for the currently selected sensor only (no spaghetti)
//   - Handle the time window selector (30s / 1m / 5m / custom)
//   - Manage the fullscreen chart modal (ESC or click outside to close)
//
// Design decision: data buffers are keyed by sensorId+metric and always retain
// up to MAX_BUFFER_SECS (5m) of data. The display window is applied only via
// x-axis min/max bounds — buffers are never trimmed on window change, so
// switching from 30s → 5m immediately reveals real historical data.
// =============================================================================

const Charts = (() => {

  // ---------------------------------------------------------------------------
  // Internal state
  // ---------------------------------------------------------------------------

  let _config = null;

  // Active sensor shown in charts
  let _activeSensor = null;

  // Time window in seconds (default: 30)
  let _windowSecs = 30;

  // Data buffers: { [sensorId]: { [metric]: [ { t: Date, v: number } ] } }
  const _buffers = {};

  // Chart.js instances keyed by metric name
  const _charts = {};

  // Modal chart instance (recreated each open)
  let _modalChart = null;
  let _modalMetric = null;

  // ---------------------------------------------------------------------------
  // Build chart cards in the analytics view
  // Called once after /api/config loads
  // ---------------------------------------------------------------------------

  function build(config) {
    _config = config;
    const col = document.getElementById('charts-col');
    if (!col) return;
    col.innerHTML = '';

    // Initialise empty buffers for all known sensors
    for (const sensor of config.sensors) {
      _buffers[sensor.id] = {};
      for (const key of Object.keys(config.metrics)) {
        _buffers[sensor.id][key] = [];
      }
    }

    // One card per metric
    for (const [key, meta] of Object.entries(config.metrics)) {
      const card = document.createElement('div');
      card.className = 'chart-card';
      card.id = `chart-card-${key}`;
      card.title = 'Click to expand';
      card.onclick = () => openModal(key);

      card.innerHTML = `
        <div class="chart-card-header">
          <div class="chart-card-title">
            <span class="metric-dot" style="background:${meta.color}"></span>
            ${key.toUpperCase()} <span style="color:var(--text-dim);font-weight:400;margin-left:4px">(${meta.unit})</span>
          </div>
          <div style="display:flex;align-items:center;gap:12px">
            <span class="chart-current mono" id="chart-cur-${key}">—</span>
            <span class="chart-popout-hint">⤢ expand</span>
          </div>
        </div>
        <div class="chart-wrap">
          <canvas id="canvas-${key}"></canvas>
        </div>
        <div class="chart-thresholds">
          <span class="thresh-tag lo">▼ &lt; ${meta.anomalyMin}${meta.unit}</span>
          <span class="thresh-tag hi">▲ &gt; ${meta.anomalyMax}${meta.unit}</span>
        </div>
      `;

      col.appendChild(card);

      // Create the Chart.js instance
      _charts[key] = _createChart(
        document.getElementById(`canvas-${key}`).getContext('2d'),
        meta.color
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Create a Chart.js line chart instance
  // color: hex string for the line
  // Returns: Chart instance
  // ---------------------------------------------------------------------------

  function _createChart(ctx, color, tall = false) {
    return new Chart(ctx, {
      type: 'line',
      data: {
        // Using {x, y} point format so Chart.js gets real numeric timestamps
        // for the x-axis. This fixes the 0,6,12,18... index label bug.
        datasets: [{
          data: [],
          borderColor: color,
          backgroundColor: `${color}18`,
          borderWidth: 1.5,
          pointRadius: 0,
          pointHoverRadius: 3,
          tension: 0.35,
          fill: true,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { intersect: false, mode: 'index' },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#1a1f2e',
            borderColor: '#2a3147',
            borderWidth: 1,
            titleColor: '#5b6a8a',
            bodyColor: '#e8eaf0',
            padding: 8,
            callbacks: {
              title: (items) => {
                // Format raw ms timestamp → HH:MM:SS
                const ms = items[0]?.parsed?.x;
                return ms ? new Date(ms).toTimeString().slice(0, 8) : '';
              },
            },
          },
        },
        scales: {
          x: {
            type: 'linear',   // Treat x as numeric ms — avoids Chart.js 'time' adapter dep
            ticks: {
              color: '#5b6a8a',
              font: { family: 'JetBrains Mono', size: 9 },
              maxTicksLimit: 6,
              maxRotation: 0,
              // Convert the raw ms value → HH:MM:SS for display
              callback: (ms) => new Date(ms).toTimeString().slice(0, 8),
            },
            grid: { color: '#2a3147' },
          },
          y: {
            ticks: {
              color: '#5b6a8a',
              font: { family: 'JetBrains Mono', size: 9 },
              maxTicksLimit: tall ? 8 : 5,
            },
            grid: { color: '#2a3147' },
          },
        },
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Push a new data point into the buffer for a sensor/metric pair
  //
  // Buffers always retain up to MAX_BUFFER_SECS of data regardless of the
  // current display window. This means switching from 30s → 5m shows real
  // historical data rather than an empty chart. The display window is applied
  // only via the x-axis min/max in _applyBufferToChart, not by trimming here.
  // ---------------------------------------------------------------------------

  const MAX_BUFFER_SECS = 300; // 5 minutes — the largest preset window

  function _pushToBuffer(sensorId, metric, timestamp, value) {
    if (!_buffers[sensorId]?.[metric]) return;

    const buf = _buffers[sensorId][metric];
    const t   = new Date(timestamp);
    buf.push({ t, v: value });

    // Trim only to the max retention window, never to _windowSecs
    const cutoff = new Date(t.getTime() - MAX_BUFFER_SECS * 1000);
    while (buf.length > 0 && buf[0].t < cutoff) buf.shift();
  }

  // ---------------------------------------------------------------------------
  // Re-render all charts for the active sensor from its buffer
  // Called after new data arrives (if not paused) or when sensor/window changes
  // ---------------------------------------------------------------------------

  function _redrawAll() {
    if (!_activeSensor || !_config) return;

    for (const [key] of Object.entries(_config.metrics)) {
      const chart = _charts[key];
      if (!chart) continue;

      const buf = _buffers[_activeSensor]?.[key] || [];
      _applyBufferToChart(chart, buf);
    }
  }

  function _applyBufferToChart(chart, buf) {
    // Pin x-axis to [now - window, now] so the chart always fills the full
    // width from the first data point. Without this, Chart.js auto-fits to
    // the data range and early charts appear crammed to the right edge.
    const now  = Date.now();
    const xMin = now - _windowSecs * 1000;
    const xMax = now;

    chart.data.datasets[0].data = buf.map(p => ({ x: p.t.getTime(), y: p.v }));
    chart.options.scales.x.min = xMin;
    chart.options.scales.x.max = xMax;
    chart.update('none');
  }

  // ---------------------------------------------------------------------------
  // Receive a new sensor_update from main.js
  // Pushes to buffer; redraws only if this is the active sensor
  // ---------------------------------------------------------------------------

  function onUpdate(data) {
    const { sensorId, timestamp, readings } = data;

    for (const [key, value] of Object.entries(readings)) {
      _pushToBuffer(sensorId, key, timestamp, value);
    }

    // Update "current" value display and redraw if this is the active sensor
    if (sensorId === _activeSensor) {
      for (const [key, meta] of Object.entries(_config.metrics)) {
        const val = readings[key];
        if (val == null) continue;
        const curEl = document.getElementById(`chart-cur-${key}`);
        if (curEl) curEl.textContent = `${val}${meta.unit}`;
      }

      _redrawAll();

      // Keep modal chart in sync — _modalChart may still be null for the
      // first frame after openModal(), so guard with a null check here.
      // Subsequent calls will always find it populated.
      if (_modalChart && _modalMetric) {
        const buf = _buffers[_activeSensor]?.[_modalMetric] || [];
        _applyBufferToChart(_modalChart, buf);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Set which sensor is displayed in charts
  // ---------------------------------------------------------------------------

  function setActiveSensor(sensorId) {
    _activeSensor = sensorId;

    // Update selector button states
    document.querySelectorAll('.sensor-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.sensorId === sensorId);
    });

    _redrawAll();
  }

  // ---------------------------------------------------------------------------
  // Time window selector
  // seconds: number
  // ---------------------------------------------------------------------------

  function setWindow(seconds) {
    if (!seconds || isNaN(seconds) || seconds < 5) return;
    _windowSecs = seconds;

    // Update button active states
    document.querySelectorAll('.time-btn').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.seconds) === seconds);
    });

    // Redraw immediately — _applyBufferToChart uses _windowSecs for x-axis
    // bounds. Buffers are NOT trimmed here; they always hold MAX_BUFFER_SECS
    // of data so widening the window reveals real historical readings.
    _redrawAll();
  }

  // ---------------------------------------------------------------------------
  // Modal: fullscreen chart for a single metric
  // ---------------------------------------------------------------------------

  function openModal(metric) {
    if (!_activeSensor || !_config) return;

    const meta    = _config.metrics[metric];
    const overlay = document.getElementById('chart-modal');
    const title   = document.getElementById('modal-title');
    const canvas  = document.getElementById('modal-chart');
    if (!overlay || !title || !canvas) return;

    // Destroy previous modal chart if any
    if (_modalChart) { _modalChart.destroy(); _modalChart = null; }

    _modalMetric = metric;
    title.textContent = `${metric.toUpperCase()} · ${_activeSensor}`;

    // Make overlay visible first so canvas has real dimensions
    overlay.classList.remove('hidden');
    canvas.style.display = '';

    // Create synchronously so onUpdate() never misses _modalChart being null.
    // A single rAF gives the browser one paint to size the canvas correctly.
    requestAnimationFrame(() => {
      _modalChart = _createChart(canvas.getContext('2d'), meta.color, true);
      const buf = _buffers[_activeSensor]?.[metric] || [];
      _applyBufferToChart(_modalChart, buf);

      // Force Chart.js to resize to the actual canvas dimensions
      _modalChart.resize();
    });
  }

  function closeModal() {
    const overlay = document.getElementById('chart-modal');
    if (overlay) overlay.classList.add('hidden');
    if (_modalChart) { _modalChart.destroy(); _modalChart = null; }
    _modalMetric = null;
    // Clean up any panel modal clone
    if (window.Analytics) Analytics.closePanelModal();
  }

  // Close modal on ESC
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  return {
    build,
    onUpdate,
    setActiveSensor,
    setWindow,
    openModal,
    closeModal,
    getActiveSensor: () => _activeSensor,
  };

})();

window.Charts = Charts;
