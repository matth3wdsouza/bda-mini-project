// =============================================================================
// producer.js — IoT Sensor Data Producer
//
// Simulates multiple IoT sensors sending real-time readings to a Kafka topic.
// Each sensor publishes all configured metrics at a set interval.
// A configurable percentage of readings are intentionally anomalous.
// =============================================================================

const { Kafka, logLevel } = require("kafkajs");
const { KAFKA, SENSORS, METRICS, PRODUCER } = require("./config");

// -----------------------------------------------------------------------------
// Kafka Setup
// -----------------------------------------------------------------------------

const kafka = new Kafka({
  clientId: `${KAFKA.clientId}-producer`,
  brokers:  KAFKA.brokers,
  logLevel: logLevel.WARN,
  retry: {
    initialRetryTime: 1000,
    retries: 10,
  },
});

const producer = kafka.producer();

// -----------------------------------------------------------------------------
// Reading Generation
// -----------------------------------------------------------------------------

function randomBetween(min, max) {
  return Math.round((Math.random() * (max - min) + min) * 100) / 100;
}

function generateReadings(injectAnomaly) {
  const readings = {};
  const metricKeys = Object.keys(METRICS);

  // Pick one random metric to inject the anomaly into.
  // Previously this always defaulted to the first metric (temperature)
  // because of an !anomalyInjected flag that short-circuited after one hit.
  const anomalyTarget = injectAnomaly
    ? metricKeys[Math.floor(Math.random() * metricKeys.length)]
    : null;

  for (const [metric, meta] of Object.entries(METRICS)) {
    if (metric === anomalyTarget) {
      const goHigh = Math.random() > 0.5;
      readings[metric] = goHigh
        ? randomBetween(meta.anomalyMax + 0.5, meta.anomalyMax + 15)
        : randomBetween(meta.anomalyMin - 15,  meta.anomalyMin - 0.5);
    } else {
      readings[metric] = randomBetween(meta.normalMin, meta.normalMax);
    }
  }

  return readings;
}

// -----------------------------------------------------------------------------
// Main
// -----------------------------------------------------------------------------

async function run() {
  await producer.connect();
  console.log(`[PRODUCER] Connected to Kafka at ${KAFKA.brokers.join(", ")}`);
  console.log(`[PRODUCER] Publishing to '${KAFKA.topic}' every ${PRODUCER.intervalMs}ms — Ctrl+C to stop`);

  let totalMessages = 0;

  const interval = setInterval(async () => {
    const messages = SENSORS.map((sensor) => {
      const injectAnomaly = Math.random() < PRODUCER.anomalyProbability;
      const payload = {
        sensorId:  sensor.id,
        zone:      sensor.zone,
        building:  sensor.building,
        timestamp: new Date().toISOString(),
        readings:  generateReadings(injectAnomaly),
      };

      if (injectAnomaly) {
        console.warn(`[PRODUCER] ⚠ Anomaly injected → ${sensor.id} (${sensor.zone})`);
      }

      return {
        key:   sensor.id,
        value: JSON.stringify(payload),
      };
    });

    await producer.send({ topic: KAFKA.topic, messages });
    totalMessages += messages.length;
    console.log(`[PRODUCER] Sent ${messages.length} readings (total: ${totalMessages})`);

  }, PRODUCER.intervalMs);

  // Graceful shutdown
  const shutdown = async () => {
    console.log("\n[PRODUCER] Shutting down…");
    clearInterval(interval);
    await producer.disconnect();
    process.exit(0);
  };

  process.on("SIGINT",  shutdown);
  process.on("SIGTERM", shutdown);
}

run().catch((err) => {
  console.error("[PRODUCER] Fatal error:", err);
  process.exit(1);
});
