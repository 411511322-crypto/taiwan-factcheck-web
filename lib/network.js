/**
 * Detect local LAN IPv4 addresses for convenient multi-device testing
 * on the same Wi-Fi network.
 */

const os = require('os');

function getLanUrls(port) {
  const interfaces = os.networkInterfaces();
  const urls = [];

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!Array.isArray(addrs)) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        urls.push({
          interface: name,
          ip: addr.address,
          url: `http://${addr.address}:${port}`
        });
      }
    }
  }

  return urls;
}

module.exports = {
  getLanUrls
};
