#!/usr/bin/env bash
# =============================================================================
# start.sh — Launch the IoT Stream Analytics project
#
# Run from any terminal. Creates a tmux session with three panes:
#   Left        — Kafka logs
#   Top-right   — Consumer (Express + Socket.IO dashboard)
#   Bottom-right — Producer (IoT sensor simulation)
#
# Usage:
#   ./start.sh          start everything and attach
#   ./start.sh --stop   stop everything and tear down Kafka
# =============================================================================

set -e

SESSION="iot-stream"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# -----------------------------------------------------------------------------
# --stop: tear everything down cleanly
# -----------------------------------------------------------------------------
if [[ "$1" == "--stop" ]]; then
  echo "Stopping IoT Stream Analytics..."
  tmux kill-session -t "$SESSION" 2>/dev/null && echo "  ✓ tmux session closed" || echo "  — no session running"
  docker compose -f "$PROJECT_DIR/docker-compose.yml" down && echo "  ✓ Kafka stopped"
  exit 0
fi

# -----------------------------------------------------------------------------
# Preflight checks
# -----------------------------------------------------------------------------
for cmd in tmux docker node; do
  if ! command -v "$cmd" &>/dev/null; then
    echo "Error: '$cmd' not found. Please install it and try again." >&2
    exit 1
  fi
done

if tmux has-session -t "$SESSION" 2>/dev/null; then
  echo "Session '$SESSION' is already running — attaching..."
  tmux attach-session -t "$SESSION"
  exit 0
fi

# -----------------------------------------------------------------------------
# Start Kafka (detached), wait for healthy
# -----------------------------------------------------------------------------
echo "Starting Kafka..."
docker compose -f "$PROJECT_DIR/docker-compose.yml" up -d

echo -n "Waiting for Kafka to be ready"
for i in $(seq 1 30); do
  if docker inspect kafka --format='{{.State.Health.Status}}' 2>/dev/null | grep -q "healthy"; then
    echo " ✓"
    break
  fi
  echo -n "."
  sleep 2
  if [[ $i -eq 30 ]]; then
    echo ""
    echo "Error: Kafka didn't become healthy in 60s. Check: docker logs kafka" >&2
    exit 1
  fi
done

# -----------------------------------------------------------------------------
# Build the tmux session layout
#
#   ┌─────────────────┬──────────────────┐
#   │                 │    consumer      │
#   │  kafka logs     ├──────────────────┤
#   │                 │    producer      │
#   └─────────────────┴──────────────────┘
# -----------------------------------------------------------------------------
tmux new-session  -d -s "$SESSION"

# Left pane — Kafka logs
tmux send-keys -t "$SESSION:0.0" \
  "docker logs kafka -f --tail 50" Enter

# Right pane — consumer
tmux split-window -t "$SESSION:0" -h -p 50
tmux send-keys -t "$SESSION:0.1" \
  "cd '$PROJECT_DIR' && node src/consumer.js" Enter

# Bottom-right pane — producer
tmux split-window -t "$SESSION:0.1" -v -p 40
tmux send-keys -t "$SESSION:0.2" \
  "cd '$PROJECT_DIR' && node src/producer.js" Enter

# Focus consumer pane (most useful to watch on startup)
tmux select-pane -t "$SESSION:0.1"

# -----------------------------------------------------------------------------
# Attach in the current terminal
# -----------------------------------------------------------------------------
echo ""
echo "✓ IoT Stream Analytics is running"
echo "  Dashboard: http://localhost:5000"
echo "  Stop:      ./start.sh --stop"
echo ""

tmux attach-session -t "$SESSION"
