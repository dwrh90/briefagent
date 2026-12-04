#!/bin/bash
# BriefAgent hosting — background watchdog loop (fallback when no cron daemon
# exists in the VM). Runs keep-alive.sh every 5 minutes forever.
# Started by: ./start.sh loop   (or directly, detached)
# NOTE: this dies on VM restart; the platform cron job
# `briefagent-hosting-watchdog` (every 5 min) is the restart safety net.
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
while true; do
  "$DIR/keep-alive.sh" >/dev/null 2>&1 || echo "$(date -u +%FT%TZ) loop: keep-alive reported failure" >>"$DIR/logs/loop.log"
  sleep 300
done
