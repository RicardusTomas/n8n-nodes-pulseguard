// tsc copies only code, and n8n looks for the icon next to each file that names it
const fs = require('node:fs');
for (const folder of ['nodes/PulseGuard', 'credentials']) {
  fs.copyFileSync('nodes/PulseGuard/pulseguard.svg', `dist/${folder}/pulseguard.svg`);
}
