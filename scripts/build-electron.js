const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

async function buildElectron() {
  const rootDir = path.join(__dirname, '..');
  const outDir = path.join(rootDir, 'dist-electron');
  fs.mkdirSync(outDir, { recursive: true });

  // 1. Bundle Electron Main + Embedded Express Server + ExcelJS + sql.js + electron-updater
  await esbuild.build({
    entryPoints: [path.join(rootDir, 'electron', 'main.js')],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    outfile: path.join(outDir, 'main.cjs'),
    external: ['electron'],
    sourcemap: false,
    logLevel: 'info'
  });

  // 2. Copy preload.js
  fs.copyFileSync(
    path.join(rootDir, 'electron', 'preload.js'),
    path.join(outDir, 'preload.js')
  );

  // 3. Copy sql-wasm.wasm agar tersedia tepat di samping main.cjs (termasuk di luar/dalam asar)
  const wasmSrc = path.join(rootDir, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
  fs.copyFileSync(wasmSrc, path.join(outDir, 'sql-wasm.wasm'));

  console.log('Build dist-electron selesai (main.cjs, preload.js, sql-wasm.wasm).');
}

buildElectron().catch((err) => {
  console.error(err);
  process.exit(1);
});
