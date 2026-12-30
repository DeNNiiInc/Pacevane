# Pacevane verification

The review began at commit `d05fc64`. A controlled timing sample starting at 8 ms and ending at 33 ms returned 25,000 ms in the old parser. The revised parser returns 25 ms. The old runner also attempted a second page load with screenshots disabled and failed during Windows profile cleanup.

## What the checks exercise

| Check | Coverage |
| --- | --- |
| `npm test` | URL and batch limits, request timing and missing data, scores, CSV and HAR, queue order and recovery, carbon and recommendations, trace parsing, browser-scoped history, HTTP routes and saved files |
| `npm run e2e` | A local HTML and SVG fixture, real desktop and mobile Chrome navigations, filmstrips enabled and disabled, Playwright navigation, downloads, HTML report, single and side-by-side MP4 playback, history after a listener restart, reload identity, comparison, gallery previews, waterfall, lab metrics, keyboard use and error recovery |
| `CROSS_BROWSER=1` | Additional Firefox and WebKit smoke checks on all six pages using the measured results |
| `SCREENSHOTS=1` | Full-page captures of the dashboard, results and detail views at 390 and 1440 pixels |
| Layout and accessibility | Checks at 320, 390, 768, 1024 and 1440 pixels with axe on Chromium. A separate dashboard sweep covers 15 viewports in both orientations |
| Database | A disposable local PostgreSQL cluster exercised schema creation, insertion, filmstrip storage, merging duplicate records, database-only reads and separation between browser IDs |
| Property checks | The sampled cases in `verify/` include a deliberate defect for each property. These cases cover specific regressions |

## Production checks

`node tests/live.js` targets the deployed HTTPS service. Provide the owner key through `PACEVANE_TEST_KEY` in a private environment. Set `PACEVANE_TEST_URL` to an authorised HTTPS page with images and a stable final hostname. A full run creates seven reports. The separate `--smoke` mode checks access, validation and the route without starting page audits. The suite exits unsuccessfully if the route is unavailable. Documentation images use a separate browser profile with example.com only.

## Local test boundaries

Each of the three local audits loads the fixture once. Batch statistics and failure recovery use controlled responses to make score changes reproducible. The trace UI uses synthetic hops and intercepted tiles. Green hosting uses mocked responses. Mobile browser checks use emulated viewports.

The test server uses a temporary report directory and disables the optional database and green hosting lookup. The database check was run separately. The suite does not install system tools or run any deployment scripts.
