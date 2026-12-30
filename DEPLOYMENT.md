# Running Pacevane on Linux

Pacevane is a single-process, self-hosted tool. Use a trusted environment behind access controls. The server can open user-supplied URLs, store screenshots and run network diagnostics. A browser ID groups history and does not authenticate users.

## Private access

Run a single Node process as a dedicated, non-admin Linux account. Keep the checkout, logins, reports, working files and Chrome profiles outside the public document root. In CloudStick, choose a standalone Proxy App with a new system user. Set its upstream port to match the loopback listener. Use an HTTPS certificate and make the proxy overwrite `X-Forwarded-Proto` with the incoming scheme. Forward all paths and the Authorization header. Disable shared caching for this site.

Configure the process with the following settings, replacing the example origin and paths. Omit the trailing slash on the origin.

```sh
export NODE_ENV=production HOST=127.0.0.1 PORT=4073
export PACEVANE_ORIGIN=https://pacevane.example
export PACEVANE_USERS="$HOME/private/users"
export REPORT_DIR="$HOME/private/reports" PACEVANE_LOCAL_ONLY=1
umask 077
mkdir -p "$HOME/private"
node lib/access.js owner
```

Run the last line once from the checkout in a private terminal. Save the generated password in a password manager. The login file contains only usernames and digests of random keys. Start the service with the same environment. Missing or invalid production configuration prevents startup. HTTP must redirect before the login prompt. Verify that anonymous HTTPS requests to the home page, reports and API return 401.

To invite someone, run `node lib/access.js colleague` with a new username and the same `PACEVANE_USERS` setting. Share that login privately. To revoke access, remove that person's line. For rotation, remove the old entry and generate a replacement. Restart the Pacevane process after changes. All accounts have equal privileges, including opening reports by link. History is specific to the browser.

Use a sandboxed Chrome installation and set `CHROME_PATH` if needed.

## Linux diagnostics and Chrome updates

Linux uses standard traceroute by default. On this deployment the dedicated Pacevane group can open ICMP echo datagram sockets. The process environment sets `PACEVANE_TRACE_METHOD=icmp`. This mode requires the Linux traceroute implementation with datagram support. It sends one request per hop, up to 20 hops. Asterisks indicate missing replies. Location data is approximate and may be absent. No raw socket capability or admin account is required. Check group membership and the existing `net.ipv4.ping_group_range` before provisioning another host. Changing an existing range can affect other services.

The [Chrome updater](scripts/update-chrome.sh) is for the manually extracted Ubuntu amd64 deployment at `/opt/google/chrome` with the dedicated `pacevane` user, its account-local libraries and Ubuntu's Chrome sandbox profile. For package-managed Chrome, use the system package manager instead.

The installed root-owned copy runs daily between 04:15 and 04:30 server time. It checks Google's signed Stable index, validates package hashes, skips a busy browser and tests a new version under the application account. A failed startup check restores the prior directory. The service logs each outcome. Inspect the next run and the latest result with

```sh
systemctl list-timers pacevane-chrome-update.timer
journalctl -u pacevane-chrome-update.service -n 25 --no-pager
```

To check package staging and directory exchange without touching the installed browser, run `bash scripts/update-chrome.sh --verify-download` as an ordinary user. To install or refresh the schedule, an administrator should review the file, verify it against the reviewed release, install it as root-owned `/usr/local/sbin/pacevane-chrome-update` with mode 0755 and run `/usr/local/sbin/pacevane-chrome-update --install`. This runs an initial check. Never schedule a privileged job directly from an application-writable checkout. Review the pinned Google signing fingerprint during vendor key rotations.

## Repository rename

The source repository is [DeNNiiInc/Pacevane on GitHub](https://github.com/DeNNiiInc/Pacevane). The read-only [dennii/Pacevane mirror on Gitea](https://gitea.beyondcloud.solutions/dennii/Pacevane) pulls from GitHub automatically. Mirror updates do not deploy the application.

Run `git remote -v` to identify the remote in an existing checkout. For a GitHub checkout with the default remote name, use

```sh
git remote set-url origin https://github.com/DeNNiiInc/Pacevane.git
git fetch origin main
git remote -v
```

For SSH, use `git@github.com:DeNNiiInc/Pacevane.git` instead. If you configured a separate push URL for this repository, update it with `git remote set-url --push origin` followed by the new URL.

For a checkout cloned from Gitea, update its fetch URL instead. If the mirror is a secondary remote, replace `origin` with that remote's name.

```sh
git remote set-url origin https://gitea.beyondcloud.solutions/dennii/Pacevane.git
git fetch origin main
```

To confirm a scheduled pull, compare the commit IDs below after the next sync interval. A new GitHub commit can appear on Gitea later.

```sh
git ls-remote https://github.com/DeNNiiInc/Pacevane.git refs/heads/main
git ls-remote https://gitea.beyondcloud.solutions/dennii/Pacevane.git refs/heads/main
```

Set `github.repo` in any existing `deploy-config.json` to `DeNNiiInc/Pacevane`. Keep the installed `appName`, `remotePath`, database and report directory. Pass the existing service name to `auto-sync.sh` in scheduled jobs. Fresh installations default to `pacevane` in `/var/www/pacevane`.

## Existing installations

Check whether an existing cron job pulls `main` before upgrading. Pulling source does not update the installed systemd unit or Nginx configuration. Back up your database, report files and service configuration first.

1. Install Node.js 22.19 or newer, npm and Chrome or Chromium. Verify the browser works with its sandbox as a dedicated, non-root service account. Old services running as root must migrate before testing. Set `CHROME_PATH` if needed.
2. Run `npm ci --omit=dev` in the checkout. Install FFmpeg with libx264 for video and traceroute for route diagnostics.
3. Give the service account a writable home and report directory. Preserve access to older files. The default paths are `reports/` and `reports/.history/`. The account only needs read access to the code and any local database configuration.
4. Keep one process. Set `PORT=3000` and `HOST=127.0.0.1`. Configure PostgreSQL as described in the [README](README.md) if you need database-backed history. Use a protected local environment file for service settings.
5. Run `npm start` as the service account or point systemd at `node server.js` with the checkout as its working directory. If you changed a unit, reload systemd and restart that service.
6. Proxy the whole origin to Express. Remove old static-file and report overrides for this application. Serve over HTTPS for browser storage and apply your access controls. Clear stale JavaScript and CSS from old proxy caches.

Example location inside an existing, access-controlled Nginx server block

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 600s;
}
```

Check the configuration with `nginx -t` before reloading. Open the dashboard, run a controlled test, reload its result link, check the HTML and JSON formats and confirm that history survives a service restart. If an upgrade fails, restore the previous code, locked dependencies and matching service configuration together.

## Deployment helpers

`setup.sh` installs the locked Node dependencies locally. It does not configure a service.

`deploy-server.sh` is a provisioning template for a dedicated Debian-style host with Git, Node.js, npm, Chrome, systemd and Nginx. Review the script before use. It can install packages, create a service account and enable a loopback proxy on port 8080. The local `deploy-config.json` needs only `appName`, `remotePath` and `github.repo` for the public repository. A GitHub token is unnecessary. Point your access-controlled front end at the loopback listener. This template alone does not configure TLS or authentication.

The optional `auto-sync.sh` job fast-forwards a clean main checkout, refreshes changed dependencies and restarts the chosen service. It can apply new code without manual review. New installations must opt in by setting `ENABLE_AUTO_SYNC=1` during provisioning. Existing schedules are unchanged. Run it only in an installation already prepared for the current runtime.

The systemd template requires a root-managed `/etc/pacevane.env` with `PACEVANE_USERS` and `PACEVANE_ORIGIN` as absolute values, one assignment per line without `export`. The login file must already exist and be readable by the service account. Keep the default port 3000 for this template. Configure the outer TLS proxy to set `X-Forwarded-Proto` explicitly. CloudStick Supervisor deployments do not need the systemd template.

The historical PowerShell and Proxmox maintenance examples are environment-specific. Do not use legacy static-site snippets or overwrite a customised proxy configuration.
