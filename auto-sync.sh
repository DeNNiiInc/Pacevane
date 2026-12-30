#!/bin/bash
# Intended for a clean server checkout already on main.
set -eu
cd "$(dirname "$0")"
service="${1:-pacevane}"
# Older cron jobs omitted the service argument. Match the installed unit
# to this checkout, even when both old and new services exist.
if [ -z "${1:-}" ]; then
    for candidate in pacevane web-page-performance-test Web-Page-Performance-Test; do
        if [ "$(systemctl show "$candidate" -p WorkingDirectory --value 2>/dev/null)" = "$PWD" ]; then
            service="$candidate"
            break
        fi
    done
fi
log_file="/var/log/${service}-autosync.log"
exec >>"$log_file" 2>&1
[ "$(git branch --show-current)" = main ] || exit 1
git diff --quiet && git diff --cached --quiet || exit 1
git fetch origin main
current=$(git rev-parse HEAD)
target=$(git rev-parse FETCH_HEAD)
[ "$current" != "$target" ] || exit 0
git merge-base --is-ancestor "$current" "$target" || exit 1
echo "[$(date -Is)] Updating $current to $target"
git merge --ff-only "$target"
if ! git diff --quiet "$current" "$target" -- package.json package-lock.json; then
    npm ci --omit=dev
fi
systemctl restart "$service"
systemctl is-active --quiet "$service"
echo "[$(date -Is)] Running $target"
