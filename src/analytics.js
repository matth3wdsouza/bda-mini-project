// =============================================================================
// analytics.js — Stream Analytics Engine
//
// Maintains rolling statistics and anomaly detection for all sensors/metrics.
// Fully decoupled from Kafka and Express — easy to unit test independently.
// =============================================================================

const { METRICS, ANALYTICS } = require("./config");

// -----------------------------------------------------------------------------
// Rolling Window Helper
// -----------------------------------------------------------------------------

class RollingWindow {
  constructor(size) {
    this._size = size;
    this._buf = [];
    this._sum = 0;
  }

  push(value) {
    this._buf.push(value);
    this._sum += value;
    if (this._buf.length > this._size) {
      this._sum -= this._buf.shift();
    }
  }

  get average() {
    return this._buf.length === 0
      ? 0
      : round(this._sum / this._buf.length);
  }

  get length() { return this._buf.length; }
}

// -----------------------------------------------------------------------------
// Per-(sensor, metric) State
// -----------------------------------------------------------------------------

class MetricState {
  constructor() {
    this.current  = null;
    this.min      = Infinity;
    this.max      = -Infinity;
    this._window  = new RollingWindow(ANALYTICS.rollingWindowSize);
  }

  update(value) {
    this.current = value;
    this.min     = Math.min(this.min, value);
    this.max     = Math.max(this.max, value);
    this._window.push(value);
  }

  get avg() { return this._window.average; }

  snapshot(unit) {
    return {
      current: this.current,
      min:     this.min === Infinity  ? null : round(this.min),
      max:     this.max === -Infinity ? null : round(this.max),
      avg:     this.avg,
      unit,
    };
  }
}

// -----------------------------------------------------------------------------
// Main Engine
// -----------------------------------------------------------------------------

class StreamAnalytics {
  constructor() {
    // _state[sensorId][metric] → MetricState
    this._state         = {};
    this._totalMessages = 0;
    this._activeSensors = new Set();
  }

  /**
   * Process one incoming sensor reading.
   * Returns an enriched result with stats and any triggered alerts.
   */
  process(reading) {
    const { sensorId, zone, building, timestamp, readings } = reading;

    this._totalMessages++;
    this._activeSensors.add(sensorId);

    if (!this._state[sensorId]) this._state[sensorId] = {};

    const stats  = {};
    const alerts = [];

    for (const [metric, value] of Object.entries(readings)) {
      const meta = METRICS[metric];
      if (!meta) continue;

      if (!this._state[sensorId][metric]) {
        this._state[sensorId][metric] = new MetricState();
      }

      const state = this._state[sensorId][metric];
      state.update(value);
      stats[metric] = state.snapshot(meta.unit);

      // Anomaly detection
      const alert = this._checkAnomaly(
        sensorId, zone, building, metric, value, meta, timestamp
      );
      if (alert) alerts.push(alert);
    }

    return {
      sensorId,
      zone,
      building,
      timestamp,
      readings,
      stats,
      alerts,
      totalMessages:     this._totalMessages,
      activeSensorCount: this._activeSensors.size,
    };
  }

  /** Aggregate stats across all sensors for the global stats bar. */
  getGlobalStats() {
    const result = {};

    for (const [metric, meta] of Object.entries(METRICS)) {
      const currents = [];
      for (const sensorId of this._activeSensors) {
        const state = this._state[sensorId]?.[metric];
        if (state && state.current !== null) currents.push(state.current);
      }
      if (currents.length === 0) continue;

      result[metric] = {
        avg:  round(currents.reduce((a, b) => a + b, 0) / currents.length),
        min:  round(Math.min(...currents)),
        max:  round(Math.max(...currents)),
        unit: meta.unit,
        icon: meta.icon,
        color: meta.color,
      };
    }

    return {
      metrics:           result,
      totalMessages:     this._totalMessages,
      activeSensorCount: this._activeSensors.size,
      activeSensors:     [...this._activeSensors],
    };
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  _checkAnomaly(sensorId, zone, building, metric, value, meta, timestamp) {
    let crossed = null;
    let threshold = null;

    if (value > meta.anomalyMax) {
      crossed   = "high";
      threshold = meta.anomalyMax;
    } else if (value < meta.anomalyMin) {
      crossed   = "low";
      threshold = meta.anomalyMin;
    }

    if (!crossed) return null;

    const direction = crossed === "high" ? "above" : "below";
    return {
      sensorId,
      zone,
      building,
      metric,
      value,
      unit:      meta.unit,
      severity:  crossed,
      threshold,
      message:   `${metric.charAt(0).toUpperCase() + metric.slice(1)} ${direction} threshold (${value}${meta.unit} vs limit ${threshold}${meta.unit})`,
      timestamp,
    };
  }
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

function round(n, dp = 2) {
  return Math.round(n * 10 ** dp) / 10 ** dp;
}

module.exports = { StreamAnalytics };
