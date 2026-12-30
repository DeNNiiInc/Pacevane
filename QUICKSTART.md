# Your first Pacevane test

Install Node.js 22.19 or newer and Chrome or Chromium. For an existing checkout, skip the first two commands and follow the [repository rename instructions](DEPLOYMENT.md#repository-rename).

```sh
git clone https://github.com/DeNNiiInc/Pacevane.git
cd Pacevane
npm ci
npm start
```

Open [the local dashboard](http://127.0.0.1:3000/). Enter an address you control and choose **Run test**. Keep the tab open until the result appears.

Select **Retest**, change the device to Mobile and run again. In **Recent tests**, check both rows and choose **Compare**. Look at the change in largest contentful paint and the request waterfall. The device profile changes with the selection. The test uses the server's network connection.

## Troubleshooting

- If Chrome cannot start, check the browser installation and set `CHROME_PATH`. On Linux, run the service under an ordinary account with a writable home directory.
- If video preparation fails, check `ffmpeg -version`, libx264 support and `FFMPEG_PATH`. Both tests need screenshots for video comparison.
- If history is empty, use the same browser profile and origin. Private browsing or clearing local storage changes the history ID. The standalone server stores results without a database.
- If a legacy waterfall has no start times, run a fresh test. Its old JSON summary and HTML report remain available.

See the [README](README.md) for storage, privacy, server options and verification.
