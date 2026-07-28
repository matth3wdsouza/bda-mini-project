// =============================================================================
// config.js — Central configuration for the IoT Streaming Analytics project
// Tweak anything here without touching the rest of the code.
// =============================================================================

// -----------------------------------------------------------------------------
// Kafka Settings
// -----------------------------------------------------------------------------
const KAFKA = {
  brokers: ["localhost:9092"],
  clientId: "iot-analytics",
  topic: "iot-sensors",
  groupId: "iot-consumer-group",
};

// -----------------------------------------------------------------------------
// Sensor Definitions
// Represents a smart building / campus facility monitoring scenario.
// Add or remove sensors freely — the rest of the app adapts automatically.
// -----------------------------------------------------------------------------
const SENSORS = [
  { id: "sensor-01", zone: "Main Lobby",        building: "Block A" },
  { id: "sensor-02", zone: "Generator Room",    building: "Block A" },
  { id: "sensor-03", zone: "Rooftop HVAC",      building: "Block B" },
  { id: "sensor-04", zone: "Underground Parking", building: "Block B" },
  { id: "sensor-05", zone: "Data Hall",         building: "Block C" },
  { id: "sensor-06", zone: "Server Corridor",   building: "Block C" },
];

// -----------------------------------------------------------------------------
// Metrics: normal operating ranges and anomaly thresholds.
// Values outside [anomalyMin, anomalyMax] trigger an alert.
// -----------------------------------------------------------------------------
const METRICS = {
  temperature: {
    unit: "°C",
    normalMin: 16.0,
    normalMax: 28.0,
    anomalyMin: 10.0,
    anomalyMax: 35.0,
    icon: "🌡️",
    color: "#ff7b72",
  },
  humidity: {
    unit: "%",
    normalMin: 35.0,
    normalMax: 65.0,
    anomalyMin: 25.0,
    anomalyMax: 75.0,
    icon: "💧",
    color: "#58a6ff",
  },
  pressure: {
    unit: "hPa",
    normalMin: 1008.0,
    normalMax: 1020.0,
    anomalyMin: 998.0,
    anomalyMax: 1030.0,
    icon: "🔵",
    color: "#bc8cff",
  },
  co2: {
    unit: "ppm",
    normalMin: 400.0,
    normalMax: 800.0,
    anomalyMin: 300.0,
    anomalyMax: 1000.0,
    icon: "💨",
    color: "#3fb950",
  },
};

// -----------------------------------------------------------------------------
// Producer Settings
// -----------------------------------------------------------------------------
const PRODUCER = {
  intervalMs: 1000,          // How often each sensor sends a reading (ms)
  anomalyProbability: 0.04,  // 4% chance of injecting an anomalous reading
};

// -----------------------------------------------------------------------------
// Analytics Settings
// -----------------------------------------------------------------------------
const ANALYTICS = {
  rollingWindowSize: 20,     // Number of readings used for rolling averages
};

// -----------------------------------------------------------------------------
// Dashboard Settings
// -----------------------------------------------------------------------------
const DASHBOARD = {
  port: 5000,
  chartMaxPoints: 60,        // Max data points on live charts before scrolling
  alertMaxDisplayed: 100,    // Max alerts kept in the live alert feed
  eventFeedMax: 50,          // Max raw events shown in the live stream table
};

module.exports = { KAFKA, SENSORS, METRICS, PRODUCER, ANALYTICS, DASHBOARD };
