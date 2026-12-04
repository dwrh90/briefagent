#!/bin/bash
# BriefAgent hosting — stop everything (tunnel, watchdog loop, server).
# Usage: ./stop.sh           stop tunnel + loop + server
#        ./stop.sh tunnel    stop tunnel + loop only (leave server running)
# WARNING: stopping the server frees :3000 — the real server needs that port
# at go-live. The coordinator owns the stop/start of the real server.
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
pkill -f "lt-custom.cjs" 2>/dev/null && echo "tunnel stopped" || echo "tunnel was not running"
pkill -f "watchdog-loop\.sh" 2>/dev/null && echo "watchdog loop stopped" || echo "watchdog loop was not running"
if [ "${1:-all}" = "all" ]; then
  if [ -f "$DIR/run/server.pid" ]; then kill "$(cat "$DIR/run/server.pid")" 2>/dev/null && echo "server stopped (pid $(cat "$DIR/run/server.pid"))" || echo "server pid file stale"; rm -f "$DIR/run/server.pid"; fi
  pkill -f "dummy-server\.cjs" 2>/dev/null && echo "dummy server stopped" || true
  pkill -f "dummy-server\.js" 2>/dev/null && echo "legacy /tmp dummy server stopped" || true
fi
echo "done. Check: curl -s http://127.0.0.1:3000/health || echo 'port 3000 free'"
