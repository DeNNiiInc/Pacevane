#!/bin/bash
# Update the manually extracted Google Chrome Stable on Pacevane's Ubuntu amd64 host.
# Install this reviewed file as root-owned /usr/local/sbin/pacevane-chrome-update.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
export LC_ALL=C
umask 077
home=/home/pacevane
live=/opt/google/chrome
repo=https://dl.google.com/linux/chrome/deb
fingerprint=EB4C1BFD4F042F6DDDCCEC917721F63BD38B4796

if [[ ${1:-} == --install ]]; then
    test "$(id -u)" = 0
    test "$0" = /usr/local/sbin/pacevane-chrome-update
    test "$(stat -c %u:%g:%a "$0")" = 0:0:755
    cat > /etc/systemd/system/pacevane-chrome-update.service <<'UNIT'
[Unit]
Description=Verify and update Pacevane's sandboxed Chrome Stable
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/pacevane-chrome-update
TimeoutStartSec=10min
PrivateTmp=true
NoNewPrivileges=true
ProtectSystem=full
UNIT
    cat > /etc/systemd/system/pacevane-chrome-update.timer <<'UNIT'
[Unit]
Description=Check Google Chrome Stable daily for Pacevane

[Timer]
OnCalendar=*-*-* 04:15:00
RandomizedDelaySec=15min
Persistent=true

[Install]
WantedBy=timers.target
UNIT
    chmod 644 /etc/systemd/system/pacevane-chrome-update.{service,timer}
    systemctl daemon-reload
    systemctl enable --now pacevane-chrome-update.timer
    systemctl start pacevane-chrome-update.service
    exit
fi

fetch() {
    curl -q --proto '=https' --fail --silent --show-error --retry 2 --max-time 120 "$1" -o "$2"
}
check() {
    [[ $1 =~ ^[a-f0-9]{64}$ ]]
    printf '%s  %s\n' "$1" "$2" | sha256sum -c -
}

# Ignore all other signing keys. Verify the signed index before trusting a download path.
metadata() {
    fetch https://dl.google.com/linux/linux_signing_key.pub google.asc
    gpg --batch --dearmor -o google.gpg google.asc
    fetch "$repo/dists/stable/InRelease" InRelease
    gpgv --keyring ./google.gpg --status-fd 1 InRelease > signature
    awk -v key="$fingerprint" '$2=="VALIDSIG" && ($3==key || $NF==key) {ok=1} END {exit !ok}' signature
    local date_line signed now sum
    date_line=$(sed -n 's/^Date: //p' InRelease)
    test -n "$date_line"
    signed=$(date -d "$date_line" +%s)
    now=$(date +%s)
    (( signed <= now + 3600 && signed >= now - 30*86400 ))
    sum=$(awk 'length($1)==64 && $3=="main/binary-amd64/Packages" {print $1}' InRelease)
    fetch "$repo/dists/stable/main/binary-amd64/Packages" Packages
    check "$sum" Packages
    awk 'BEGIN {RS=""} /^Package: google-chrome-stable\n/ { print }' Packages > stable
    version=$(sed -n 's/^Version: //p' stable)
    filename=$(sed -n 's/^Filename: //p' stable)
    sha=$(sed -n 's/^SHA256: //p' stable)
    [[ $version =~ ^[0-9]+(\.[0-9]+){3}-[0-9]+$ ]]
    test "$filename" = "pool/main/g/google-chrome-stable/google-chrome-stable_${version}_amd64.deb"
    [[ $sha =~ ^[a-f0-9]{64}$ ]]
    echo "Verified Google Stable $version"
}

stage() {
    fetch "$repo/$filename" chrome.deb
    check "$sha" chrome.deb
    test "$(dpkg-deb -f chrome.deb Version)" = "$version"
    test "$(dpkg-deb -f chrome.deb Package)" = google-chrome-stable
    # Keep Ubuntu's existing Chrome profile. Do not install a setuid helper or package hooks.
    dpkg-deb --fsys-tarfile chrome.deb | tar -x --no-same-owner --same-permissions \
        --exclude=./opt/google/chrome/chrome-sandbox ./opt/google/chrome
    test -x opt/google/chrome/chrome
    test ! -e opt/google/chrome/chrome-sandbox
    test -z "$(find opt/google/chrome -type f -perm /6000 -print -quit)"
    printf '%s\n' "$version" > opt/google/chrome/pacevane.version
}

chrome() {
    # Account-owned libraries and browser profiles are only used after dropping privileges.
    runuser -u pacevane -- env -i HOME="$home" PATH=/usr/bin:/bin \
        LD_LIBRARY_PATH="$home/private/runtime/usr/lib/x86_64-linux-gnu" \
        XDG_CACHE_HOME="$home/private/cache" XDG_CONFIG_HOME="$home/private/config" \
        FONTCONFIG_FILE="$home/private/fonts.conf" TMPDIR="$home/private/tmp" \
        timeout 35 "$live/chrome" "$@"
}
exchange() {
    # Both trees are on the same filesystem. The executable path never disappears.
    python3 -I - "$live" "$work/opt/google/chrome" <<'PY'
import ctypes, os, sys
libc = ctypes.CDLL(None, use_errno=True)
if libc.renameat2(-100, os.fsencode(sys.argv[1]), -100, os.fsencode(sys.argv[2]), 2):
    raise OSError(ctypes.get_errno(), 'Chrome directory exchange failed')
PY
}

if [[ ${1:-} == --verify-download ]]; then
    work=$(mktemp -d)
else
    test "$#" = 0
    test "$(id -u)" = 0
    test "$(stat -c %u:%g:%a /opt/google "$live" | sort -u)" = 0:0:755
    test ! -L "$live"
    exec 9>/run/pacevane-chrome-update.lock
    flock -n 9
    work=$(mktemp -d /opt/google/.pacevane.XXXXXXXX)
fi
cleanup() {
    if [[ ${swapping:-0} == 1 ]]; then
        echo "Incomplete Chrome exchange. Recovery files retained in $work" >&2
    else
        rm -rf -- "$work"
    fi
}
trap cleanup EXIT
cd "$work"
metadata
if [[ ${1:-} == --verify-download ]]; then
    stage
    live="$work/test-install"
    mkdir "$live"
    touch "$live/previous"
    exchange
    test -x "$live/chrome"
    test "$(cat "$live/pacevane.version")" = "$version"
    exchange
    test -f "$live/previous"
    echo "Verified package staging, directory exchange and rollback in a temporary directory"
    exit
fi

browser=$(chrome --version | awk '{print $3}')
[[ $browser =~ ^[0-9]+(\.[0-9]+){3}$ ]]
# Chrome omits Debian revisions. An unmarked manual installation gets one verified refresh.
installed="$browser-0"
if [[ -f "$live/pacevane.version" ]]; then
    read -r installed < "$live/pacevane.version"
    test "${installed%-*}" = "$browser"
    [[ ${installed##*-} =~ ^[0-9]+$ ]]
fi
if dpkg --compare-versions "$installed" ge "$version"; then
    echo "Chrome $installed is current"
    exit
fi
stage
if pgrep -u pacevane -x chrome >/dev/null; then
    echo "Chrome is busy. Deferring until the next scheduled check."
    exit
fi
swapping=1
exchange
if chrome --version | grep -F "Google Chrome ${version%-*}" &&
   chrome --headless --disable-dev-shm-usage --mute-audio --no-first-run \
     --user-data-dir="/tmp/pacevane-updater-$$" --dump-dom about:blank | grep -q '<html>'; then
    swapping=0
    echo "Updated Chrome from $installed to $version and verified sandboxed startup"
else
    exchange
    swapping=0
    echo "Chrome failed its startup check. Restored $installed." >&2
    exit 1
fi
