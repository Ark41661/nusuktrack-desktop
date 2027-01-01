/**
 * Standalone entry point untuk menjalankan backend server saat development/testing.
 */
const path = require('path');
const { DatabaseManager } = require('./db');
const { createServerApp, getLocalLanIps } = require('./app');
const pkg = require('../package.json');

async function main() {
  const dataDir = process.env.NUSUKTRACK_DATA_DIR || path.join(__dirname, '..', 'data');
  const port = Number(process.env.PORT || 8484);

  const dbManager = new DatabaseManager(dataDir);
  await dbManager.init();

  const app = createServerApp(dbManager, { appVersion: pkg.version });
  app.listen(port, '0.0.0.0', () => {
    console.log(`NusukTrack Host Server berjalan di http://localhost:${port}`);
    console.log(`Alamat LAN: ${getLocalLanIps().map((ip) => `http://${ip}:${port}`).join(', ')}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
