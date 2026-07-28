// =============================================================================
// consumer.js — Kafka Consumer + Dashboard Server
//
// Reads sensor readings from Kafka, processes them through the analytics
// engine, and pushes live updates to the dashboard via Socket.IO.
//
// Run: node src/consumer.js
// Then open: http://localhost:5000
// =============================================================================

const path    = require("path");
const http    = require("http");
const express = require("express");
const { Server } = require("socket.io");
const { Kafka, logLevel } = require("kafkajs");

const { KAFKA, SENSORS, METRICS, DASHBOARD } = require("./config");
const { StreamAnalytics } = require("./analytics");

// -----------------------------------------------------------------------------
// Express + Socket.IO
// -----------------------------------------------------------------------------

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, { cors: { origin: "*" } });

app.use(express.static(path.join(__dirname, "../dashboard/public")));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "../dashboard/views/index.html"));
});

// Expose config to the frontend
app.get("/api/config", (req, res) => {
  res.json({ sensors: SENSORS, metrics: METRICS, dashboard: DASHBOARD });
});

// -----------------------------------------------------------------------------
// Analytics Engine
// -----------------------------------------------------------------------------

const engine = new StreamAnalytics();

// -----------------------------------------------------------------------------
// Kafka Consumer
// -----------------------------------------------------------------------------

const kafka = new Kafka({
  clientId: `${KAFKA.clientId}-consumer`,
  brokers:  KAFKA.brokers,
  logLevel: logLevel.WARN,
  retry: { initialRetryTime: 1000, retries: 15 },
});

const consumer = kafka.consumer({ groupId: KAFKA.groupId });

async function startKafkaConsumer() {
  await consumer.connect();
  console.log(`[CONSUMER] Connected to Kafka at ${KAFKA.brokers.join(", ")}`);

  await consumer.subscribe({ topic: KAFKA.topic, fromBeginning: false });
  console.log(`[CONSUMER] Subscribed to topic '${KAFKA.topic}'`);

  await consumer.run({
    eachMessage: async ({ message }) => {
      try {
        const reading = JSON.parse(message.value.toString());
        const result  = engine.process(reading);

        // Push enriched update to all dashboard clients
        io.emit("sensor_update", result);

        // Push alerts separately
        for (const alert of result.alerts) {
          io.emit("alert", alert);
          console.warn(
            `[CONSUMER] ⚠ ALERT — ${alert.sensorId} @ ${alert.zone}: ${alert.message}`
          );
        }
      } catch (err) {
        console.error("[CONSUMER] Error processing message:", err.message);
      }
    },
  });
}

// -----------------------------------------------------------------------------
// Socket.IO Events
// -----------------------------------------------------------------------------

io.on("connection", (socket) => {
  console.log("[CONSUMER] Dashboard client connected");

  // Send current global stats immediately on connect
  socket.emit("global_stats", engine.getGlobalStats());

  socket.on("disconnect", () => {
    console.log("[CONSUMER] Dashboard client disconnected");
  });
});

// -----------------------------------------------------------------------------
// Start
// -----------------------------------------------------------------------------

async function start() {
  // Start Kafka consumer (retries internally)
  try {
    await startKafkaConsumer();
  } catch (err) {
    console.error("[CONSUMER] Could not connect to Kafka:", err.message);
    console.error("[CONSUMER] Is Docker running? Try: docker compose up -d");
    process.exit(1);
  }

  // Start HTTP server
  server.listen(DASHBOARD.port, () => {
    console.log(`[CONSUMER] Dashboard running at http://localhost:${DASHBOARD.port}`);
  });

  // Graceful shutdown
  const shutdown = async () => {
    console.log("\n[CONSUMER] Shutting down…");
    await consumer.disconnect();
    server.close();
    process.exit(0);
  };

  process.on("SIGINT",  shutdown);
  process.on("SIGTERM", shutdown);
}

start();
