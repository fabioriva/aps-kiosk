const path = require('node:path');

const rfidDir = path.resolve(__dirname, '../aps-kiosk-rfid');

module.exports = {
  apps: [
    {
      name: 'aps-kiosk',
      cwd: __dirname,
      script: './backend/server.js',
      out_file: '/dev/null',
      error_file: '/dev/null',
      kill_timeout: 10000,
    },
    {
      name: 'aps-kiosk-rfid',
      cwd: rfidDir,
      script: './rfid',
      out_file: '/dev/null',
      error_file: '/dev/null',
      interpreter: 'none',
    },
  ],
};
