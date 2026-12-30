const { execFile } = require('child_process');
const dns = require('dns');
const { networkInterfaces } = require('node:os');
const { isIP } = require('node:net');

function traceArgs(address, platform = process.platform, method = process.env.PACEVANE_TRACE_METHOD) {
    if (platform === 'win32') return ['-d', '-h', '20', address];
    // Linux ping sockets let the dedicated service group use echo without raw socket access.
    if (platform === 'linux' && method === 'icmp') {
        return ['-I', '-O', 'dgram', '-n', '-q', '1', '-w', '2', '-m', '20', address];
    }
    return ['-n', '-m', '20', address];
}

/**
 * Executes a traceroute to the specified host.
 * @param {string} host - The hostname or IP to trace.
 * @returns {Promise<string>} - The raw stdout output of the traceroute command.
 */
function runTraceroute(host) {
  return new Promise((resolve, reject) => {
    // Basic validation to prevent command injection
    if (!/^[a-zA-Z0-9.-]+$/.test(host)) {
        return reject(new Error('Invalid hostname format.'));
    }

    // Resolve domain to ensure it exists before running system command (optional safety)
    dns.lookup(host, (err, address) => {
        if (err) return reject(new Error(`Could not resolve host: ${host}`));

        // Local delivery involves no routers. Don't send probes to our own sites.
        if (Object.values(networkInterfaces()).flat().some(entry => entry.address === address)) {
            return resolve(`Local destination: ${host} (${address}). No network hops required.`);
        }
        // Detect platform
        const isWin = process.platform === 'win32';
        const command = isWin ? 'tracert' : 'traceroute';
        const args = traceArgs(address);

        execFile(command, args, { windowsHide: true, timeout: 60000 }, (error, stdout, stderr) => {
            if (error) {
                // Traceroute might return error code if it doesn't reach dest, but stdout is valuable
                if (/^\s*\d+\s+/m.test(stdout)) resolve(stdout);
                else reject(error || stderr);
            } else {
                resolve(stdout);
            }
        });
    });
  });
}

const geoip = require('geoip-lite');

/**
 * Parses traceroute output and adds geolocation data.
 * @param {string} output - Raw traceroute output.
 * @returns {Array} - Array of hop objects with IP, RTT, and Location.
 */
function parseAndLocate(output) {
    const lines = output.split('\n');
    const hops = [];

    // Regex to match lines like: " 1  192.168.1.1  2.5 ms"
    // Linux: 1  _gateway (10.0.2.2)  0.224 ms  0.180 ms  0.120 ms
    // Windows:  1    <1 ms    <1 ms    <1 ms  192.168.1.1
    lines.forEach(line => {
        if (!/^\s*\d+\s/.test(line)) return;
        const ip = line.split(/[\s()]+/).find(value => isIP(value));
        if (ip) {
            const geo = geoip.lookup(ip);

            hops.push({
                raw: line.trim(),
                ip: ip,
                lat: geo ? geo.ll[0] : null,
                lon: geo ? geo.ll[1] : null,
                city: geo ? geo.city : null,
                country: geo ? geo.country : null
            });
        }
    });
    return hops;
}

/**
 * Executes traceroute and returns structured data.
 */
async function traceAndLocate(host) {
    const rawOutput = await runTraceroute(host);
    if (rawOutput.startsWith('Local destination:')) {
        return { raw: rawOutput, hops: [], local: true };
    }
    if (!/^\s*\d+\s+/m.test(rawOutput)) throw new Error('No route information returned');
    const hops = parseAndLocate(rawOutput);
    return { raw: rawOutput, hops };
}

module.exports = { runTraceroute, traceAndLocate, parseAndLocate, traceArgs };
