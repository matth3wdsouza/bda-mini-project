# IoT Stream Analytics — Real-time Kafka Pipeline

A real-time streaming analytics system simulating smart building IoT sensors
publishing data through **Apache Kafka**, processed for anomalies and live
statistics, displayed on a **real-time web dashboard**.

```
[IoT Sensors] → [Kafka Topic] → [Stream Processor] → [Live Dashboard]
 producer.js      Kafka           analytics.js        Express + Socket.IO
```

---

## Project Structure

```
iot-streaming/
├── src/
│   ├── config.js       ← All configurable settings (sensors, metrics, thresholds)
│   ├── producer.js     ← Simulates IoT sensors sending data to Kafka
│   ├── consumer.js     ← Reads from Kafka, processes stream, serves dashboard
│   └── analytics.js   ← Stream analytics engine (rolling stats + anomaly detection)
├── dashboard/
│   ├── views/
│   │   └── index.html  ← Dashboard shell (both views)
│   └── public/
│       ├── css/dashboard.css  ← All styles, CSS custom properties at top
│       └── js/
│           ├── main.js        ← Bootstrap: config fetch, Socket.IO, app state
│           ├── topbar.js      ← Connection pill, fleet averages, counters
│           ├── overview.js    ← Sensor cards, 3-tier status, alert banner
│           ├── charts.js      ← Live Chart.js charts, time-windowed buffers
│           └── analytics.js   ← Sensor selector, rolling stats, alert feed, event stream
├── docker-compose.yml  ← Starts Kafka + Zookeeper (Confluent 7.7.1 / Kafka 3.7)
├── package.json        ← Node.js dependencies
└── README.md
```

---

## Prerequisites

| Tool | Purpose | Download |
|------|---------|----------|
| **Docker Desktop** | Runs Kafka locally | https://www.docker.com/products/docker-desktop |
| **Node.js 18+** | Runs producer and consumer | https://nodejs.org |

---

## Setup (one time)

### 1. Install Node.js dependencies
```bash
npm install
```

### 2. Start Kafka
```bash
docker compose up -d
```

Wait ~15 seconds for Kafka to fully start. Verify both containers are running:
```bash
docker ps   # "kafka" and "zookeeper" should both show "Up"
```

---

## Running the Project

You need **two terminal windows** open at the same time, both inside the project folder.

### Terminal 1 — Consumer + Dashboard
```bash
node src/consumer.js
```
Then open your browser at: **http://localhost:5000**

### Terminal 2 — Producer (sensors)
```bash
node src/producer.js
```

Data starts flowing immediately. Within ~20 seconds you'll see the first anomaly alerts.

---

## Stopping Everything

```bash
# Stop producer and consumer: Ctrl+C in each terminal

# Stop Kafka:
docker compose down
```

---

## Dashboard

The dashboard has two views, toggled from the header. The active view is persisted
in `localStorage` so it survives page refreshes.

### Overview
Answers *"is everything okay right now?"*

Six sensor cards, one per sensor. Each card shows a status badge (NORMAL /
WARNING / ANOMALY) derived from live readings against the configured thresholds,
plus current values for all four metrics. A prominent alert banner appears at the
top whenever any sensor is in anomaly state. Nothing else — intentionally minimal
so a non-technical observer can read it at a glance.

Status tiers are computed on the frontend from `/api/config` thresholds:
- **NORMAL** — all metrics within `[normalMin, normalMax]`
- **WARNING** — any metric between normal and anomaly bounds
- **ANOMALY** — any metric beyond `[anomalyMin, anomalyMax]`

### Analytics
Answers *"what is happening and why?"*

- **Live charts** — one scrolling line chart per metric, scoped to a single
  selected sensor. Click any chart to open it fullscreen. Charts fill the full
  time window from the first data point; the x-axis always shows wall-clock time.
- **Time window** — 30s / 1m / 5m presets, or a custom value in seconds. The
  frontend retains up to 5 minutes of data per sensor regardless of the active
  window, so widening the window reveals real history.
- **Rolling stats** — current, rolling average, min, and max per metric for the
  selected sensor. Click the panel header to expand fullscreen.
- **Anomaly alert feed** — chronological feed of threshold crossings with
  severity (HIGH / LOW), location, and timestamp. Click to expand fullscreen.
- **Live event stream** — raw Kafka messages as they arrive, one row per
  sensor per second. Click to expand fullscreen.
- **Pause** — freezes the UI without stopping Kafka. Resume resumes from
  the current live state.
- **Clear alerts** — empties the alert feed and resets the alert counter.

---

## Configuration

Open **`src/config.js`** to customise everything — the dashboard reads all
sensor definitions, metric configs, and thresholds from `/api/config` at startup
and adapts automatically.

| Setting | What it controls |
|---------|-----------------|
| `SENSORS` | Add/remove sensors, change IDs and zone names |
| `METRICS` | Add/remove metrics, change normal ranges and alert thresholds |
| `PRODUCER.intervalMs` | How fast sensors send data (default: 1000ms) |
| `PRODUCER.anomalyProbability` | How often anomalies are injected (0.0–1.0) |
| `ANALYTICS.rollingWindowSize` | Readings used for rolling averages |
| `DASHBOARD.alertMaxDisplayed` | Max alerts kept in the feed (default: 100) |
| `DASHBOARD.eventFeedMax` | Max rows in the event stream table (default: 50) |

### Example: Add a new sensor
```js
{ id: "sensor-07", zone: "Fire Escape", building: "Block D" },
```

### Example: Adjust anomaly sensitivity
```js
temperature: {
  anomalyMin: 5.0,   // alert if temp drops below 5°C
  anomalyMax: 40.0,  // alert if temp exceeds 40°C
  ...
}
```

---

## How It Works

### Apache Kafka (Confluent 7.7.1 — Kafka 3.7)
Kafka is the **message broker** at the heart of the pipeline. It decouples
producers from consumers, guarantees ordered delivery per sensor (via
partitioning by sensor ID), and could horizontally scale to millions of
messages per second with the same architecture.

- **Topic:** `iot-sensors` — the named channel all messages flow through
- **Partitioning:** Each sensor writes to its own partition for ordered delivery
- **Consumer Group:** Enables horizontal scaling across multiple consumer instances

### Producer (`src/producer.js`)
Generates realistic sensor readings every second per sensor, with configurable
anomaly injection to simulate real-world faults. Messages are JSON-serialised
and published to Kafka via **KafkaJS**.

### Analytics Engine (`src/analytics.js`)
Maintains in-memory rolling statistics for every `(sensor, metric)` pair.
Compares each incoming value against the configured thresholds and emits
structured alert objects on boundary crossings. Fully decoupled from both
Kafka and Express — pure stream processing logic.

### Consumer + Server (`src/consumer.js`)
Subscribes to the Kafka topic via KafkaJS, passes each message through the
analytics engine, and pushes enriched results to all connected dashboard
clients via **Socket.IO** in real time. Also serves the dashboard as static
files via Express.

### Socket.IO Events
| Event | Direction | Payload |
|-------|-----------|---------|
| `global_stats` | server → client (on connect) | Aggregate metrics and message count |
| `sensor_update` | server → client (~1/s per sensor) | Readings, rolling stats, active alerts |
| `alert` | server → client (on threshold crossing) | Zone, metric, value, severity, timestamp |
