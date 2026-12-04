#!/bin/bash
# BriefAgent hosting — starter (idempotent: only starts what is missing).
#   ./start.sh            start server (if :3000 not answering) + tunnel
#   ./start.sh server     start server only
#   ./start.sh tunnel     start tunnel only
#   ./start.sh loop       start server + tunnel + background watchdog loop
#
# Server selection (first match wins):
#   1. $SERVER_CMD           — full command, run from $BRIEFAGENT_DIR, e.g.
#                              SERVER_CMD="npm start" ./start.sh
#   2. $BRIEFAGENT_DIR/package.json with a "start" script -> npm start
#   3. $BRIEFAGENT_DIR/server.js  -> node server.js
#   4. $BRIEFAGENT_DIR/index.js   -> node index.js
#   5. fallback: hosting/dummy-server.cjs (contract-compatible dummy for tests)
# Env: PORT (default 3000), SUBDOMAIN (default briefagent-ethglobal),
#      BRIEFAGENT_DIR (default: parent of this hosting dir),
#      LT_LOG_URL_FILE is set to hosting/tunnel-url.txt automatically.
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
BRIEFAGENT_DIR="${BRIEFAGENT_DIR:-$(dirname "$DIR")}"
PORT="${PORT:-3000}"
SUBDOMAIN="${SUBDOMAIN:-briefagent-ethglobal}"
mkdir -p "$DIR/logs" "$DIR/run"

log() { echo "$(date -u +%FT%TZ) start.sh: $*"; }

server_up() { curl -fs -m 3 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; }

start_server() {
  if server_up; then log "server already answering /health on :$PORT — leaving it alone"; return 0; fi
  local cmd=""
  if [ -n "${SERVER_CMD:-}" ]; then
    cmd="$SERVER_CMD"
  elif [ -f "$BRIEFAGENT_DIR/package.json" ] && grep -q '"start"' "$BRIEFAGENT_DIR/package.json" 2>/dev/null; then
    cmd="npm start"
  elif [ -f "$BRIEFAGENT_DIR/server.js" ]; then
    cmd="node server.js"
  elif [ -f "$BRIEFAGENT_DIR/index.js" ]; then
    cmd="node index.js"
  else
    cmd="node $DIR/dummy-server.cjs"
    log "WARNING: no real server found in $BRIEFAGENT_DIR — starting DUMMY server"
  fi
  log "starting server: (cd $BRIEFAGENT_DIR && PORT=$PORT $cmd)"
  (cd "$BRIEFAGENT_DIR" && PORT="$PORT" setsid nohup bash -c "$cmd" >"$DIR/logs/server.log" 2>&1 < /dev/null & echo $! >"$DIR/run/server.pid")
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    server_up && { log "server up on :$PORT (pid $(cat "$DIR/run/server.pid" 2>/dev/null))"; return 0; }
    sleep 1
  done
  log "ERROR: server did not answer /health within 10s — see $DIR/logs/server.log"
  return 1
}

tunnel_up() {
  # process alive AND url file freshly written by this process (<120s old)
  pgrep -f "lt-custom.cjs --subdomain $SUBDOMAIN" >/dev/null 2>&1 || return 1
  [ -s "$DIR/tunnel-url.txt" ] || return 1
  local age=$(( $(date +%s) - $(stat -c %Y "$DIR/tunnel-url.txt") ))
  [ "$age" -lt 120 ]
}

start_tunnel() {
  if tunnel_up; then log "tunnel already running for $SUBDOMAIN — leaving it alone"; return 0; fi
  rm -f "$DIR/tunnel-url.txt"  # stale URL must not fake a healthy check
  log "starting tunnel: node lt-custom.cjs --subdomain $SUBDOMAIN --port $PORT"
  LT_LOG_URL_FILE="$DIR/tunnel-url.txt" setsid nohup node "$DIR/lt-custom.cjs" --subdomain "$SUBDOMAIN" --port "$PORT" >"$DIR/logs/tunnel.log" 2>&1 < /dev/null & echo $! >"$DIR/run/tunnel.pid"
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    if tunnel_up; then
      # process must survive a second look 2s later (catches instant crashes)
      sleep 2
      if tunnel_up; then
        log "tunnel up: $(cat "$DIR/tunnel-url.txt") (pid $(cat "$DIR/run/tunnel.pid" 2>/dev/null))"
        return 0
      fi
    fi
    sleep 1
  done
  log "ERROR: tunnel did not come up within ~30s — see $DIR/logs/tunnel.log"
  return 1
}

start_loop() {
  if pgrep -f "watchdog-loop\.sh" >/dev/null 2>&1; then
    log "watchdog loop already running — leaving it alone"; return 0
  fi
  setsid nohup "$DIR/watchdog-loop.sh" >"$DIR/logs/loop.log" 2>&1 < /dev/null & echo $! >"$DIR/run/loop.pid"
  log "watchdog loop started (pid $(cat "$DIR/run/loop.pid" 2>/dev/null))"
}

case "${1:-all}" in
  server) start_server ;;
  tunnel) start_tunnel ;;
  loop)   start_server; start_tunnel; start_loop ;;
  all)    start_server; start_tunnel ;;
  *) echo "usage: $0 [all|server|tunnel|loop]" >&2; exit 2 ;;
esac
