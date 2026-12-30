# Pacevane

Run a Lighthouse test in Chrome, find the slowest requests and compare two page loads. Pacevane runs on your own machine or a trusted server.

[GitHub](https://github.com/DeNNiiInc/Pacevane) is the source repository. The [Gitea mirror](https://gitea.beyondcloud.solutions/dennii/Pacevane) pulls changes automatically. Push contributions to GitHub.

![Pacevane dashboard set to example.com](docs/images/dashboard_desktop.png)

## Start locally

Install Node.js 22.19 or newer and Google Chrome or Chromium. For a fresh checkout, run

```sh
git clone https://github.com/DeNNiiInc/Pacevane.git
cd Pacevane
npm ci
npm start
```

Open [Pacevane](http://127.0.0.1:3000/). If detection fails, set `CHROME_PATH` to the browser executable. Run as an ordinary user with a working Chrome sandbox. [Quick start](QUICKSTART.md) covers the first test. [Deployment](DEPLOYMENT.md) covers existing Linux installations.

## Read a test

1. Enter a URL and choose Desktop or Mobile. Both use Lighthouse device emulation with the server's actual network conditions. Select one, three or five runs. Multiple URLs accepts one address per line with up to five tests in total.
2. Keep **Capture filmstrip** on for screenshots of the measured navigation. Turning it off skips the filmstrip. Video playback and MP4 export need FFmpeg with libx264 on the server.
3. Check performance, accessibility, best practices and SEO. The letter grade uses the performance score. A starts at 90, B at 80, C at 70, D at 60 and E at 50. Lower scores receive F. A dash means a measurement is unavailable.
4. Open **Waterfall** and choose **Longest first**. Group by host or filter by URL and resource type. **Lab metrics** shows paint, layout and main-thread details. **Images** lists transfer sizes. Previews contact the original site only when requested.
5. Select two recent tests to compare scores, timings and, when both have filmstrips, a side-by-side video. For repeat tests of the same final URL, open the run statistics for median performance, metric means and population standard deviations.

[Mobile dashboard](docs/images/mobile_dashboard.png) · [Sample results](docs/images/desktop_results.png) · [Waterfall](docs/images/waterfall_chart.png) · [Comparison](docs/images/comparison.png)

## Data and limits

- Chrome runs one test at a time in a fresh profile. A process accepts up to ten active and waiting tests. Use a single server process for the local history index.
- The default `reports/` directory stores HTML, summary JSON, network data, recommendations and a compact history index. Set `REPORT_DIR` to use a persistent volume. Keep this directory out of version control. The history list shows up to 50 tests per browser ID. Report files stay on disk until the operator removes them.
- A browser ID stored in local storage selects recent history. In production, [configure individual logins](DEPLOYMENT.md#private-access) before starting the service. All authorised users can open shared report links. Local development defaults to an unauthenticated loopback listener. Use trusted URLs and avoid confidential information.
- Optional PostgreSQL stores a second record of each test. Set `DATABASE_URL` or copy `lib/db-config.template.js` to `lib/db-config.js` and configure it locally. The server attempts to create the history table at startup. Keep the report files for detailed views. Set `PACEVANE_LOCAL_ONLY=1` to skip PostgreSQL.
- The carbon figure is a rough estimate based on transfer size. Set `GREEN_HOSTING_LOOKUP=1` to send the final hostname to the Green Web Foundation. With lookup off or unavailable the estimate uses the base intensity.
- Network trace needs tracert on Windows or traceroute on Linux. The displayed route starts at the server. Locations are approximate. The map requests OpenStreetMap tiles for located hops. See [Linux diagnostics and Chrome updates](DEPLOYMENT.md#linux-diagnostics-and-chrome-updates) for the hosted setup.
- CSV exports the headline measurements. JSON includes the test summary and captured frames. HAR 1.2 exports measured request intervals, omitting incomplete timings. The HAR wait field represents total duration because individual phases are unavailable. An ambiguous method is marked UNKNOWN. Headers, bodies and cookies are omitted. Retest legacy pages without valid start times to export HAR.

## Verification

```sh
npm test
npx playwright install chromium firefox webkit
npm run e2e
```

The browser suite also needs installed Chrome or Chromium and FFmpeg. Set `CROSS_BROWSER=1` for Firefox and WebKit checks and `SCREENSHOTS=1` to write screenshots under `test-results/`. See [test coverage and limits](docs/verification.md).

## Credits

Developed by Beyond Cloud Technology. The Pacevane symbol and interface use the [Web Creations Nexus](https://webcreations.nexus/) visual identity. Space Grotesk ships with its [font licence](assets/space-grotesk-OFL.txt). See [LICENSE](LICENSE) for project terms.
