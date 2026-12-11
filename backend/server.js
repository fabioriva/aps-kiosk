import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { readConfig } from './config.js';
import { startPlc } from './plc.js';
import { createTagRouter } from './tag.js';

const config = readConfig();
const app = express();
app.disable('x-powered-by');
const server = app.listen(config.port, '127.0.0.1');
await once(server, 'listening');
const plc = startPlc(config);
app.get('/api/kiosk/state', (_request, response) => {
  response.set('Cache-Control', 'no-store').json(plc.getState());
});
app.use('/api/kiosk', createTagRouter(plc));
app.use(express.static(fileURLToPath(new URL('../frontend/dist/', import.meta.url))));
console.log(`APS Kiosk su http://127.0.0.1:${config.port}`);

async function stop() {
  server.close();
  try {
    await plc.close();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

process.once('SIGINT', stop);
process.once('SIGTERM', stop);
