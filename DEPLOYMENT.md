# Running Pacevane on Linux

Pacevane is a single-process, self-hosted tool. Use a trusted environment behind access controls. The server can open user-supplied URLs, store screenshots and run network diagnostics. A browser ID groups history and does not authenticate users.

## Repository rename

The GitHub repository is now [DeNNiiInc/Pacevane](https://github.com/DeNNiiInc/Pacevane). For any existing checkout that points directly to the old GitHub repository, update its remote in place, including on servers that pull updates.

```sh
git remote set-url origin https://github.com/DeNNiiInc/Pacevane.git
git fetch origin main
git remote -v
```

For SSH, use `git@github.com:DeNNiiInc/Pacevane.git` instead. If you configured a separate push URL for this repository, update it with `git remote set-url --push origin` followed by the new URL.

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

The historical PowerShell and Proxmox maintenance examples are environment-specific. Do not use legacy static-site snippets or overwrite a customised proxy configuration. This release was tested locally on Windows. Linux deployment and production upgrades have not been exercised.
