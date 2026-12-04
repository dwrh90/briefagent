#!/bin/bash
# BriefAgent hosting — watchdog. Checks (a) the server answers /health on
# :PORT and (b) the tunnel process is alive AND the public URL answers
# /health. Restarts whatever is down via start.sh (idempotent).
# Safe to run every 5 minutes; uses flock so overlapping runs are skipped.
# Exit 0 = healthy (or fixed); exit 1 = still broken after restart attempt.
# No secrets are read, written, or logged here.
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
PORT="${PORT:-3000}"
SUBDOMAIN="${SUBDOMAIN:-briefagent-ethglobal}"
URL_FILE="$DIR/tunnel-url.txt"
LOG="$DIR/logs/keep-alive.log"
mkdir -p "$DIR/logs" "$DIR/run"

exec 9>"$DIR/run/keep-alive.lock"
flock -n 9 || { echo "$(date -u +%FT%TZ) keep-alive: another run in progress, skipping" >>"$LOG"; exit 0; }

log() { echo "$(date -u +%FT%TZ) keep-alive: $*" | tee -a "$LOG"; }
FAILED=0

# (a) server
if curl -fs -m 5 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then
  log "server OK (:$PORT/health)"
else
  log "server DOWN — restarting"
  "$DIR/start.sh" server >>"$LOG" 2>&1
  if curl -fs -m 5 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then
    log "server recovered"
  else
    log "server STILL DOWN after restart"
    FAILED=1
  fi
fi

# (b) tunnel process + public URL
if pgrep -f "lt-custom.cjs --subdomain $SUBDOMAIN" >/dev/null 2>&1; then
  TUN_PROC=ok
else
  TUN_PROC=down
fi
PUB_URL="$(cat "$URL_FILE" 2>/dev/null | tr -d '[:space:]')"
if [ -n "$PUB_URL" ] && [ "$TUN_PROC" = ok ] && curl -fs -m 10 "$PUB_URL/health" >/dev/null 2>&1; then
  log "tunnel OK ($PUB_URL)"
else
  log "tunnel DOWN or public check failed (proc=$TUN_PROC url=${PUB_URL:-none}) — restarting tunnel"
  pkill -f "lt-custom.cjs --subdomain $SUBDOMAIN" 2>/dev/null || true
  sleep 2
  "$DIR/start.sh" tunnel >>"$LOG" 2>&1
  PUB_URL="$(cat "$URL_FILE" 2>/dev/null | tr -d '[:space:]')"
  if [ -n "$PUB_URL" ] && curl -fs -m 15 "$PUB_URL/health" >/dev/null 2>&1; then
    log "tunnel recovered ($PUB_URL)"
  else
    log "tunnel STILL DOWN after restart (url=${PUB_URL:-none})"
    FAILED=1
  fi
fi

exit $FAILED
