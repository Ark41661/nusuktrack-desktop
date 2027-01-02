/**
 * Automated End-to-End Verification Suite untuk NusukTrack Desktop
 * Menguji seluruh siklus bisnis nyata:
 * 1. Import SISKOHAT (deteksi 9-digit error, auto-deduplikasi, auto-mapping Kabupaten -> 34 Provinsi)
 * 2. Pra-Robot Batch Splitter (kunci batch & generate Excel format Pra-Robot)
 * 3. Pasca-Robot Import Massal dengan teks nyata robot (PASPOR VALID, PASPOR TIDAK VALID Error 01026036, GAGAL CEK)
 * 4. Deteksi Data Hilang (Missing Row Reconciliation)
 * 5. Proteksi Status Final TERIMA_NUSUK (anti timpa mundur dari file lama!)
 * 6. Tim Perbaikan Paspor (Assign anti-dobel, Import Edit Paspor / Tolak Paspor / Tolak Verifikasi)
 * 7. Cek ulang hasil Edit Paspor -> TERIMA_NUSUK (tercatat sebagai delta PERBAIKAN)
 * 8. Validasi Export Excel Rekap 34 Provinsi (rumus SUM & keseimbangan Data Masuk = 4 status)
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const ExcelJS = require('exceljs');
const XLSX = require('xlsx');

const { DatabaseManager } = require('../server/db');
const { createServerApp } = require('../server/app');

async function createSampleExcel(filePath, headers, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  await wb.xlsx.writeFile(filePath);
}

async function postMultipart(baseUrl, endpoint, fieldName, filePath, fields = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, String(v));
  const buf = fs.readFileSync(filePath);
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  form.append(fieldName, blob, path.basename(filePath));

  const res = await fetch(`${baseUrl}${endpoint}`, { method: 'POST', body: form });
  const data = await res.json();
  return { status: res.status, data };
}

async function runTests() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nusuktrack-test-'));
  const dataDir = path.join(tmpRoot, 'data');
  const db = new DatabaseManager(dataDir);
  await db.init();

  const app = createServerApp(db, { appVersion: '1.0.0-test' });
  const server = await new Promise((resolve) => {
    const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    console.log('1. Menguji Import SISKOHAT Mentah 25 Kolom (Auto-Fix 9->10 Digit, Duplikat, Propinsi, Nomor Paspor)...');
    const siskohatRaw25Path = path.join(tmpRoot, 'SISKOHAT_MENTAH_25KOLOM.xlsx');
    await createSampleExcel(
      siskohatRaw25Path,
      [
        'No', 'Kode Porsi', 'Nama', 'NIK', 'Nomor Paspor', 'Tanggal Lahir', 'Umur', 'Status Lunas',
        'Tgl Lunas', 'Tgl Paspor Expired', 'Propinsi', 'Kabupaten', 'Paspor', 'Endorsement',
        'Pelunasan', 'Vaksin', 'KITAS', 'Dokumen Pendukung', 'Foto', 'Vaksinasi Covid19',
        'Tanggal Verifikasi', 'Verifikasi', 'Petugas Verifikasi', 'Keterangan', 'Biovisa'
      ],
      [
        [
          1, '100849199', 'TEUKU HASAN', '110101197001010001', 'X9988776', '1970-01-01', 56, 'LUNAS',
          '2025-12-01', '2031-05-01', 'ACEH', 'KOTA BANDA ACEH', 'ADA', '-', 'ADA', 'ADA', '-', '-', 'ADA', 'ADA',
          '2025-12-10', 'OK', 'Verifikator 1', '', 'OK'
        ],
        [
          2, '1008491', 'ERROR 7 DIGIT', '110101197001010002', 'X1111111', '1970-01-01', 56, 'LUNAS',
          '2025-12-01', '2031-05-01', 'ACEH', 'KOTA BANDA ACEH', 'ADA', '-', 'ADA', 'ADA', '-', '-', 'ADA', 'ADA',
          '2025-12-10', 'OK', 'Verifikator 1', '', 'OK'
        ]
      ]
    );

    const impRaw = await postMultipart(baseUrl, '/api/pra-robot/import-siskohat', 'file', siskohatRaw25Path);
    assert.strictEqual(impRaw.status, 200);
    assert.strictEqual(impRaw.data.inserted, 1, 'Data 9-digit harus otomatis diperbaiki jadi 10-digit dan masuk');
    assert.strictEqual(impRaw.data.autoFixed9Digit, 1, 'autoFixed9Digit harus 1');
    assert.strictEqual(impRaw.data.formatErrors, 1, 'Data 7-digit tetap masuk error format');

    // Verifikasi konversi langsung 1-klik ke Excel Pra-Robot (Kode Porsi jadi 0100849199 & Nomor Paspor X9988776 bukan ADA)
    const convRes = await fetch(`${baseUrl}/api/pra-robot/import-vault/${impRaw.data.vaultId}/export-pra-robot`);
    assert.strictEqual(convRes.status, 200);
    const convBuf = Buffer.from(await convRes.arrayBuffer());
    const convPath = path.join(tmpRoot, 'PRA_ROBOT_CONVERTED.xlsx');
    fs.writeFileSync(convPath, convBuf);
    const wbConv = new ExcelJS.Workbook();
    await wbConv.xlsx.readFile(convPath);
    const wsConv = wbConv.getWorksheet('Pra-Robot');
    assert.strictEqual(wsConv.getCell('C2').value, '0100849199', 'Kode Porsi 9 digit wajib jadi "0" + noporsi (10 digit teks)');
    assert.strictEqual(wsConv.getCell('E2').value, 'X9988776', 'Nomor Paspor tidak boleh tertimpa kolom Paspor ("ADA")');
    assert.strictEqual(wsConv.getCell('G1').value, 'Provinsi', 'Excel Pra-Robot wajib memiliki kolom Provinsi di kolom G');
    assert.strictEqual(wsConv.getCell('G2').value, 'ACEH', 'Provinsi di Excel Pra-Robot harus terisi ACEH');

    // Uji Excel 97-2003 (.xls BIFF8) & HTML-table .xls khas tarikan SISKOHAT
    const xlsBiffPath = path.join(tmpRoot, 'SISKOHAT_LEGACY_97_2003.xls');
    const wsLegacy = XLSX.utils.aoa_to_sheet([
      ['No', 'Kode Porsi', 'Nama', 'Nomor Paspor', 'Propinsi', 'Kabupaten', 'Paspor'],
      [1, 900123456, 'BUDI EXCEL 97', 'E5566778', 'DKI JAKARTA', 'KOTA JAKARTA TIMUR', 'ADA']
    ]);
    const wbLegacy = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wbLegacy, wsLegacy, 'Sheet1');
    XLSX.writeFile(wbLegacy, xlsBiffPath, { bookType: 'biff8' });

    const impXls = await postMultipart(baseUrl, '/api/pra-robot/import-siskohat', 'file', xlsBiffPath);
    assert.strictEqual(impXls.status, 200, 'File Excel 97-2003 (.xls BIFF8) harus terbaca');
    assert.strictEqual(impXls.data.inserted, 1);
    assert.strictEqual(impXls.data.autoFixed9Digit, 1, 'Kode Porsi 9 digit dari .xls (900123456) wajib otomatis jadi 0900123456');

    const xlsHtmlPath = path.join(tmpRoot, 'SISKOHAT_HTML_TABLE.xls');
    fs.writeFileSync(
      xlsHtmlPath,
      `<table><tr><th>No</th><th>Kode Porsi</th><th>Nama</th><th>Nomor Paspor</th><th>Propinsi</th><th>Kabupaten</th></tr>
       <tr><td>1</td><td>900123457</td><td>SARI HTML XLS</td><td>E5566779</td><td>DKI JAKARTA</td><td>KOTA JAKARTA SELATAN</td></tr></table>`
    );
    const impHtmlXls = await postMultipart(baseUrl, '/api/pra-robot/import-siskohat', 'file', xlsHtmlPath);
    assert.strictEqual(impHtmlXls.status, 200, 'File HTML-table .xls khas SISKOHAT harus terbaca');
    assert.strictEqual(impHtmlXls.data.inserted, 1);
    assert.strictEqual(impHtmlXls.data.autoFixed9Digit, 1);

    // Lanjut uji import Kab. Bekasi standar
    const siskohatPath = path.join(tmpRoot, 'SISKOHAT_BEKASI.xlsx');
    await createSampleExcel(
      siskohatPath,
      ['No', 'kloter', 'Kode Porsi', 'Nama', 'Nomor Paspor', 'Kabupaten', 'status', 'keterangan'],
      [
        [1, 'JKS-01', '1000849101', 'ABDUL RAHMAN', 'X1029384', 'KAB. BEKASI', '', ''],
        [2, 'JKS-01', '1000849102', 'SITI AMINAH', 'C8829102', 'KAB. BEKASI', '', ''],
        [3, 'JKS-01', '1000849103', 'HENDRA WIJAYA', 'C9910284', 'KAB. BEKASI', '', ''],
        [4, 'JKS-01', '1000849104', 'SLAMET RIYADI', 'E7120491', 'KAB. BEKASI', '', ''],
        [5, 'JKS-01', '1000849105', 'SUDARMAN', 'X5501928', 'KAB. BEKASI', '', ''],
        [6, 'JKS-01', '1000849101', 'ABDUL RAHMAN DUPLIKAT', 'X1029384', 'KAB. BEKASI', '', ''], // duplikat
        [7, 'JKS-01', '10008491', 'ERROR 8 DIGIT', 'E1112223', 'KAB. BEKASI', '', ''] // 8 digit error!
      ]
    );

    const imp1 = await postMultipart(baseUrl, '/api/pra-robot/import-siskohat', 'file', siskohatPath);
    assert.strictEqual(imp1.status, 200);
    assert.strictEqual(imp1.data.inserted, 5, 'Harus 5 data valid yang masuk');
    assert.strictEqual(imp1.data.duplicateSkipped, 1, 'Harus 1 duplikat dilewati');
    assert.strictEqual(imp1.data.formatErrors, 1, 'Harus 1 error 8-digit terdeteksi');

    // Uji penolakan file hash ganda
    const impDup = await postMultipart(baseUrl, '/api/pra-robot/import-siskohat', 'file', siskohatPath);
    assert.strictEqual(impDup.status, 409, 'File identik kedua kali harus ditolak');
    console.log('   OK: Konversi 25-kolom SISKOHAT, auto-fix 9->10 digit, deduplikasi, dan hash anti-import ganda lolos.');

    console.log('2. Menguji Pra-Robot Batch Splitter...');
    const batchRes = await fetch(`${baseUrl}/api/pra-robot/create-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jenis_batch: 'BARU', provinsi_code: 10, limit: 10, label_pc: 'PC-ROBOT-01' })
    }).then((r) => r.json());
    assert.strictEqual(batchRes.ok, true);
    assert.strictEqual(batchRes.batch_id, 'BATCH-001');
    assert.strictEqual(batchRes.total_keluar, 5);
    console.log('   OK: BATCH-001 dibuat dan dikunci (5 data JAWA BARAT - KAB. BEKASI).');

    console.log('3. Menguji Pasca-Robot Import & Rekonsiliasi Data Hilang (termasuk hasil robot di kolom S & T tanpa header)...');
    const hasilRobot1 = path.join(tmpRoot, 'HASIL_BATCH-001_PC1.xlsx');
    await createSampleExcel(
      hasilRobot1,
      ['No', 'kloter', 'Kode Porsi', 'Nama', 'Nomor Paspor', 'Kabupaten', 'status', 'keterangan'],
      [
        // Baris 1 & 2: simulasi robot menulis di kolom S & T (index 18 & 19) tanpa header, kolom G berisi spasi " "!
        [1, 'JKS-01', '1000849101', 'ABDUL RAHMAN', 'X1029384', 'KAB. BEKASI', ' ', '', '', '', '', '', '', '', '', '', '', '', 'PASPOR VALID', 'Terbaca di percobaan 1 (JPEG 640x460) - 11 dtk'],
        [2, 'JKS-01', '1000849102', 'SITI AMINAH', 'C8829102', 'KAB. BEKASI', ' ', '', '', '', '', '', '', '', '', '', '', '', 'PASPOR TIDAK VALID', 'SCAN ULANG - Error Number 01026036 (3 percobaan: JPEG, PNG, PNG dioptimasi)'],
        [3, 'JKS-01', '1000849103', 'HENDRA WIJAYA', 'C9910284', 'KAB. BEKASI', 'PASPOR TIDAK VALID', 'SCAN ULANG - Error Number 01000075 (3 percobaan: JPEG, PNG, PNG dioptimasi)'],
        [4, 'JKS-01', '1000849104', 'SLAMET RIYADI', 'E7120491', 'KAB. BEKASI', 'GAGAL CEK', "Halaman upload paspor tidak siap: Halaman 'Data entry method' tidak muncul"]
        // 1000849105 sengaja hilang (simulasi robot crash di tengah jalan!)
      ]
    );

    const impRobot = await postMultipart(baseUrl, '/api/pasca-robot/import', 'files', hasilRobot1);
    assert.strictEqual(impRobot.status, 200);
    assert.strictEqual(impRobot.data.summary.terima, 1);
    assert.strictEqual(impRobot.data.summary.tolak, 2);
    assert.strictEqual(impRobot.data.summary.gagal, 1);
    assert.strictEqual(impRobot.data.batchReconciliation[0].missing, 1, 'Harus mendeteksi tepat 1 baris hilang dari BATCH-001');
    console.log('   OK: Parsing teks robot nyata & deteksi 1 data hilang lolos.');

    console.log('4. Menguji Proteksi Anti-Timpa Mundur untuk status final TERIMA_NUSUK...');
    const fileLama = path.join(tmpRoot, 'FILE_LAMA_NYASAR.xlsx');
    await createSampleExcel(
      fileLama,
      ['No', 'kloter', 'Kode Porsi', 'Nama', 'Nomor Paspor', 'Kabupaten', 'status', 'keterangan'],
      [
        [1, 'JKS-01', '1000849101', 'ABDUL RAHMAN', 'X1029384', 'KAB. BEKASI', 'PASPOR TIDAK VALID', 'SCAN ULANG - Error Number 01026036']
      ]
    );
    const impLama = await postMultipart(baseUrl, '/api/pasca-robot/import', 'files', fileLama);
    assert.strictEqual(impLama.data.summary.protectedFinalTerima, 1, 'TERIMA_NUSUK wajib terlindungi dari timpa mundur!');
    console.log('   OK: Proteksi status final TERIMA_NUSUK lolos 100%.');

    console.log('5. Menguji Tim Perbaikan Paspor (Assign, Edit Paspor, Tolak Paspor, Tolak Verifikasi)...');
    const assignRes = await fetch(`${baseUrl}/api/perbaikan/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provinsi_code: 10, petugas: 'Budi Santoso', limit: 10 })
    });
    assert.strictEqual(assignRes.status, 200);
    assert.strictEqual(assignRes.headers.get('x-assigned-count'), '2');

    // Import hasil kerja petugas (termasuk format Gorontalo: kolom KETERANGAN + sisa teks robot di kolom S/T & jamaah baru belum di master)
    const hasilPerbaikan = path.join(tmpRoot, 'HASIL_BUDI.xlsx');
    await createSampleExcel(
      hasilPerbaikan,
      ['no urut', 'Nomor Porsi', 'Nama', 'Nomor Paspor', 'Petugas', 'Provinsi', 'Kabupaten', 'status', 'keterangan'],
      [
        [1, '1000849102', 'SITI AMINAH', 'C8829102', 'Budi Santoso', 'JAWA BARAT', 'KAB. BEKASI', 'EDIT PASPOR', 'Sudah di-crop & tajamkan'],
        [2, '1000849103', 'HENDRA WIJAYA', 'C9910284', 'Budi Santoso', 'JAWA BARAT', 'KAB. BEKASI', 'Tolak (holo)', 'Blur parah, minta Kanwil upload ulang']
      ]
    );
    const impPerb = await postMultipart(baseUrl, '/api/perbaikan/import-hasil', 'file', hasilPerbaikan, {
      tanggal: new Date().toISOString().slice(0, 10)
    });
    assert.strictEqual(impPerb.status, 200);
    assert.strictEqual(impPerb.data.stats.editPaspor, 1);
    assert.strictEqual(impPerb.data.stats.tolakPaspor, 1);

    // Uji format Gorontalo (KETERANGAN = Edit / Upload ulang paspor, ada sisa teks robot di kolom S/T, dan jamaah baru belum di master)
    const hasilGorontalo = path.join(tmpRoot, 'HASIL_GORONTALO.xlsx');
    await createSampleExcel(
      hasilGorontalo,
      ['NO', 'KLOTER', 'Nomor porsi', 'Nama', 'Nomor Paspor', 'PROVINSI', 'PETUGAS', 'KETERANGAN', '', '', '', '', '', '', '', '', '', '', 'X', ''],
      [
        [1, '', '3500678841', 'NURAIN', 'X9811545', 'GORONTALO', 'dewa', 'Edit', '', '', '', '', '', '', '', '', '', '', 'PASPOR TIDAK VALID', 'SCAN ULANG - Error Number 01026036'],
        [2, '', '3500687885', 'JUNUS', 'Y1581273', 'JAKARTA UTARA', 'wulan', 'Upload ulang paspor', '', '', '', '', '', '', '', '', '', '', 'PASPOR TIDAK VALID', 'SCAN ULANG - Error Number 01026036']
      ]
    );
    const impGor = await postMultipart(baseUrl, '/api/perbaikan/import-hasil', 'file', hasilGorontalo, {
      tanggal: new Date().toISOString().slice(0, 10)
    });
    assert.strictEqual(impGor.status, 200);
    assert.strictEqual(impGor.data.stats.editPaspor, 1, 'Format Gorontalo Edit harus terbaca meski ada sisa teks robot di kolom S/T');
    assert.strictEqual(impGor.data.stats.tolakPaspor, 1, 'Upload ulang paspor harus terbaca sebagai TOLAK_PASPOR');
    assert.strictEqual(impGor.data.stats.newlyInserted, 2, 'Jamaah baru dari file perbaikan harus auto-upsert ke master');

    // Simulasikan cek ulang robot untuk 1000849102 (hasil EDIT PASPOR) -> berhasil PASPOR VALID!
    const hasilCekUlang = path.join(tmpRoot, 'HASIL_CEK_ULANG_EDIT.xlsx');
    await createSampleExcel(
      hasilCekUlang,
      ['No', 'kloter', 'Kode Porsi', 'Nama', 'Nomor Paspor', 'Kabupaten', 'status', 'keterangan'],
      [
        [1, 'JKS-01', '1000849102', 'SITI AMINAH', 'C8829102', 'KAB. BEKASI', 'PASPOR VALID', 'Terbaca di percobaan 2 (PNG 600x400) - 34 dtk']
      ]
    );
    await postMultipart(baseUrl, '/api/pasca-robot/import', 'files', hasilCekUlang);

    // Verifikasi Dashboard & Rekap 34 Provinsi
    const dash = await fetch(`${baseUrl}/api/dashboard/summary`).then((r) => r.json());
    assert.strictEqual(dash.rows.length, 34, 'Harus selalu ada 34 Provinsi baku');
    const jabar = dash.rows.find((r) => r.provinsi_code === 10);
    assert.strictEqual(jabar.terima_nusuk, 2, 'JAWA BARAT harus 2 Terima Nusuk (1 Awal + 1 dari Perbaikan)');
    assert.strictEqual(jabar.tolak_nusuk, 1, 'JAWA BARAT harus 1 Tolak Nusuk (yang Tolak Paspor)');
    assert.strictEqual(jabar.gagal_cek, 1, 'JAWA BARAT harus 1 Gagal Cek');
    assert.strictEqual(jabar.belum_proses, 1, 'JAWA BARAT harus 1 Belum Proses (baris yang hilang dari batch)');
    assert.strictEqual(jabar.data_masuk, 5, 'Data Masuk (Total Master) harus tepat = 1 Belum + 2 Terima + 1 Tolak + 1 Gagal = 5');
    assert.strictEqual(dash.delta.AWAL, 1, 'Delta Awal hari ini = 1');
    assert.strictEqual(dash.delta.PERBAIKAN, 1, 'Delta Perbaikan hari ini = 1');
    console.log('   OK: Dual-status, laporan harian perbaikan, dan pelacakan delta lolos.');

    console.log('6. Menguji Export Excel Rekapitulasi 34 Provinsi (Formula SUM & Header Resmi)...');
    const exportRes = await fetch(`${baseUrl}/api/reports/rekap-provinsi/export?cutoff=08:05&date=2026-01-01`);
    assert.strictEqual(exportRes.status, 200);
    const exportBuf = Buffer.from(await exportRes.arrayBuffer());
    const exportedPath = path.join(tmpRoot, 'REKAP_TEST.xlsx');
    fs.writeFileSync(exportedPath, exportBuf);

    const wbCheck = new ExcelJS.Workbook();
    await wbCheck.xlsx.readFile(exportedPath);
    const ws1 = wbCheck.getWorksheet('Rekap Provinsi');
    assert.strictEqual(ws1.getCell('A1').value, 'REKAPITULASI DATA PASPOR SUDAH TRIAL NUSUK');
    assert.strictEqual(ws1.getCell('B15').value, 'JAWA BARAT');
    assert.strictEqual(ws1.getCell('C15').value, 5); // Data Masuk (Total Master) Jawa Barat
    assert.strictEqual(ws1.getCell('D15').value, 1); // Belum Proses Jawa Barat
    assert.strictEqual(ws1.getCell('F15').value, 2); // Terima Nusuk Jawa Barat
    assert.strictEqual(ws1.getCell('C40').value.formula, 'SUM(C6:C39)');
    assert.strictEqual(wbCheck.worksheets.length, 3, 'Harus berisi 3 sheet: Rekap Provinsi, Rincian Kabupaten, Penambahan Harian');
    console.log('   OK: Format Excel 34 Provinsi + Rumus SUM + 3 Sheet lolos 100%!');

    console.log('7. Menguji Guard Anti Salah Upload File (Laporan Perbaikan ke Pasca-Robot & Hasil Robot ke Perbaikan)...');
    const wrongToPasca = await postMultipart(baseUrl, '/api/pasca-robot/import', 'files', hasilGorontalo);
    assert.strictEqual(wrongToPasca.status, 422, 'File Laporan Perbaikan yang salah masuk ke Pasca-Robot wajib DITOLAK (422)');
    assert.strictEqual(wrongToPasca.data.wrongFileType, true);

    const wrongToPerb = await postMultipart(baseUrl, '/api/perbaikan/import-hasil', 'file', hasilRobot1);
    assert.strictEqual(wrongToPerb.status, 422, 'File Hasil Robot yang salah masuk ke Tim Perbaikan wajib DITOLAK (422)');
    assert.strictEqual(wrongToPerb.data.wrongFileType, true);
    console.log('   OK: Smart File Guard menolak salah menu upload sebelum menyentuh database!');

    console.log('8. Menguji Fair Split Bagi Rata 11 data ke 5 petugas (1 Provinsi Multi-Kabupaten) + Export Terfilter...');
    // Masukkan 11 data TOLAK NUSUK di BANTEN (6 Kab. Tangerang + 5 Kota Serang)
    const bantenTolakPath = path.join(tmpRoot, 'BANTEN_TOLAK_11.xlsx');
    const bantenRows = [];
    for (let i = 1; i <= 11; i++) {
      bantenRows.push([
        i, 'JKG-01', `28000000${String(i).padStart(2, '0')}`, `JAMAAH BANTEN ${i}`, `Y80000${String(i).padStart(2, '0')}`,
        i <= 6 ? 'KAB. TANGERANG' : 'KOTA SERANG', 'PASPOR TIDAK VALID', 'SCAN ULANG - Error Number 01026036'
      ]);
    }
    await createSampleExcel(
      bantenTolakPath,
      ['No', 'kloter', 'Kode Porsi', 'Nama', 'Nomor Paspor', 'Kabupaten', 'status', 'keterangan'],
      bantenRows
    );
    await postMultipart(baseUrl, '/api/pasca-robot/import', 'files', bantenTolakPath);

    // Bagi rata 11 data BANTEN ke 5 petugas -> harus [3, 2, 2, 2, 2]
    const fairRes = await fetch(`${baseUrl}/api/perbaikan/assign-fair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provinsi_code: 28,
        kabupaten_list: ['KAB. TANGERANG', 'KOTA SERANG'],
        petugas_list: ['Dewa', 'Wulan', 'Ilahi', 'Rais', 'Daan'],
        tanggal: '2026-01-01'
      })
    });
    assert.strictEqual(fairRes.status, 200);
    assert.strictEqual(fairRes.headers.get('x-assigned-count'), '11');
    const dist = JSON.parse(fairRes.headers.get('x-fair-distribution'));
    const counts = dist.map((s) => Number(s.split(':')[1])).sort((a, b) => b - a);
    assert.deepStrictEqual(counts, [3, 2, 2, 2, 2], '11 data dibagi 5 orang wajib menghasilkan distribusi [3, 2, 2, 2, 2]');

    // Export terfilter khusus KAB. TANGERANG
    const filtRes = await fetch(`${baseUrl}/api/reports/export-filtered?provinsi_code=28&kabupaten=KAB.%20TANGERANG&status_nusuk=TOLAK_NUSUK`);
    assert.strictEqual(filtRes.status, 200, 'Export terfilter per Kabupaten harus berhasil');
    console.log('   OK: Bagi Rata [3,2,2,2,2] (1 Provinsi Multi-Kabupaten) & Export Terfilter lolos 100%!');

    console.log('9. Menguji Smart Import (Auto-Scan & Auto-Route 3 jenis file sekaligus + pegang baris kosong sebagai Master)...');
    const smartMasterPath = path.join(tmpRoot, 'SMART_MASTER_BALI.xlsx');
    await createSampleExcel(
      smartMasterPath,
      ['No', 'Kode Porsi', 'Nama', 'NIK', 'Nomor Paspor', 'Propinsi', 'Kabupaten', 'Status Lunas'],
      [[1, '1400001234', 'I WAYAN MASTER', '51010101', 'X5100001', 'BALI', 'KOTA DENPASAR', 'LUNAS']]
    );

    const smartRobotPartialPath = path.join(tmpRoot, 'SMART_ROBOT_PARSIAL.xlsx');
    await createSampleExcel(
      smartRobotPartialPath,
      ['No', 'kloter', 'Kode Porsi', 'Nama', 'Nomor Paspor', 'Kabupaten', 'status', 'keterangan'],
      [
        [1, '', '1400002001', 'MADE SUDAH VALID', 'X5100002', 'KOTA DENPASAR', 'PASPOR VALID', 'Terbaca di percobaan 1 (JPEG 640x460) - 10 dtk'],
        [2, '', '1400002002', 'NYOMAN BELUM JALAN', 'X5100003', 'KOTA DENPASAR', '', ''] // baris kosong harus dipegang di Data Master!
      ]
    );

    const smartPerbPath = path.join(tmpRoot, 'SMART_PERBAIKAN_BALI.xlsx');
    await createSampleExcel(
      smartPerbPath,
      ['no urut', 'Nomor Porsi', 'Nama', 'Nomor Paspor', 'Petugas', 'Provinsi', 'status'],
      [[1, '1400003001', 'KETUT EDIT', 'X5100004', 'Dewa', 'BALI', 'Edit']]
    );

    const scanForm = new FormData();
    for (const p of [smartMasterPath, smartRobotPartialPath, smartPerbPath]) {
      scanForm.append('files', new Blob([fs.readFileSync(p)]), path.basename(p));
    }
    const scanRes = await fetch(`${baseUrl}/api/smart-import/scan`, { method: 'POST', body: scanForm }).then((r) => r.json());
    assert.strictEqual(scanRes.ok, true);
    assert.strictEqual(scanRes.scans.length, 3);
    assert.strictEqual(scanRes.scans[0].targetRoute, 'MASTER_ENTRY', 'File SISKOHAT harus otomatis terdeteksi MASTER_ENTRY');
    assert.strictEqual(scanRes.scans[1].targetRoute, 'PASCA_ROBOT', 'File hasil robot parsial harus otomatis terdeteksi PASCA_ROBOT');
    assert.strictEqual(scanRes.scans[1].preview.belumAdaStatus, 1, 'Harus mendeteksi 1 baris kosong yang akan dipegang di Master');
    assert.strictEqual(scanRes.scans[2].targetRoute, 'PERBAIKAN', 'File kolom Petugas harus otomatis terdeteksi PERBAIKAN');

    // Commit ketiganya dalam 1 klik!
    const commitRes = await fetch(`${baseUrl}/api/smart-import/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: scanRes.scans.map((s) => ({ scanId: s.scanId, targetRoute: s.targetRoute, tanggal: '2026-01-01' }))
      })
    }).then((r) => r.json());
    assert.strictEqual(commitRes.ok, true);
    assert.strictEqual(commitRes.results.every((r) => r.ok), true);

    // Pastikan NYOMAN BELUM JALAN (baris kosong di file robot parsial) ikut tersimpan di Master sebagai BELUM_PROSES!
    const auditNyoman = await fetch(`${baseUrl}/api/audit/1400002002/history`).then((r) => r.json());
    assert.strictEqual(auditNyoman.jamaah.status_nusuk, 'BELUM_PROSES', 'Baris kosong di file hasil robot harus dipegang di Data Master');
    console.log('   OK: Smart Auto-Scan & Auto-Route 3 tipe file + pegang Master otomatis lolos 100%!');

    console.log('10. Menguji Smart Merge Urutan Acak (File Lama Masuk Belakangan -> Anti Turun Status + Lengkapi Kolom Kosong)...');
    // 1400002001 (MADE SUDAH VALID) sudah TERIMA_NUSUK tapi kloter kosong "".
    // Sekarang file lama (GAGAL CEK, punya kloter "DPS-05") + 1 data hilang baru (1400002099) masuk via Smart Import!
    const oldOutOfOrderPath = path.join(tmpRoot, 'FILE_LAMA_MINGGU_LALU.xlsx');
    await createSampleExcel(
      oldOutOfOrderPath,
      ['No', 'kloter', 'Kode Porsi', 'Nama', 'Nomor Paspor', 'Kabupaten', 'status', 'keterangan'],
      [
        [1, 'DPS-05', '1400002001', 'MADE SUDAH VALID', 'X5100002', 'KOTA DENPASAR', 'GAGAL CEK', 'Upload file gagal'],
        [2, 'DPS-05', '1400002002', 'NYOMAN BELUM JALAN', 'X5100003', 'KOTA DENPASAR', 'PASPOR VALID', 'Terbaca di percobaan 1 (JPEG 640x460) - 11 dtk'],
        [3, 'DPS-05', '1400002099', 'DATA YANG SEMPAT HILANG', 'X5100099', 'KOTA DENPASAR', 'PASPOR VALID', 'Terbaca di percobaan 1 (JPEG 640x460) - 11 dtk']
      ]
    );
    const scanForm2 = new FormData();
    scanForm2.append('files', new Blob([fs.readFileSync(oldOutOfOrderPath)]), path.basename(oldOutOfOrderPath));
    const scan2 = await fetch(`${baseUrl}/api/smart-import/scan`, { method: 'POST', body: scanForm2 }).then((r) => r.json());
    assert.strictEqual(scan2.scans[0].preview.newToDb, 1, 'Harus mendeteksi 1 data hilang/baru (1400002099)');
    assert.strictEqual(scan2.scans[0].preview.willUpgradeStatus, 1, 'Harus mendeteksi 1 data naik status (1400002002 BELUM->TERIMA)');
    assert.strictEqual(scan2.scans[0].preview.willEnrichFields, 1, 'Harus mendeteksi 1 data melengkapi kolom kloter (1400002001)');

    await fetch(`${baseUrl}/api/smart-import/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ scanId: scan2.scans[0].scanId, targetRoute: scan2.scans[0].targetRoute, tanggal: '2026-01-01' }]
      })
    });

    const auditMade = await fetch(`${baseUrl}/api/audit/1400002001/history`).then((r) => r.json());
    assert.strictEqual(auditMade.jamaah.status_nusuk, 'TERIMA_NUSUK', 'Status TERIMA_NUSUK tidak boleh turun ke GAGAL_CEK');
    assert.strictEqual(auditMade.jamaah.kloter, 'DPS-05', 'Kolom kloter yang tadinya kosong wajib dilengkapi jadi DPS-05!');
    console.log('   OK: Smart Merge urutan acak + Field Enrichment + Database Diff Preview lolos 100%!');

    console.log('11. Menguji Multi-Sheet Smart Reader (lewati sheet Ringkasan + gabung sheet All Data & per Petugas tanpa duplikat)...');
    const multiSheetPath = path.join(tmpRoot, 'MULTI_SHEET_PERBAIKAN.xlsx');
    const wbMulti = new ExcelJS.Workbook();
    const wsRingkasan = wbMulti.addWorksheet('Ringkasan');
    wsRingkasan.addRow(['LAPORAN RINGKAS HARIAN']);
    wsRingkasan.addRow(['Total', 3]);

    const wsAll = wbMulti.addWorksheet('All Data');
    wsAll.addRow(['no urut', 'Nomor Porsi', 'Nama', 'Nomor Paspor', 'Petugas', 'Provinsi', 'Kabupaten', 'status']);
    wsAll.addRow([1, '2000111001', 'JAMAAH SATU', 'X2000001', 'Dewa', 'KALIMANTAN TIMUR', 'KOTA BALIKPAPAN', '']); // status masih kosong di All Data!
    wsAll.addRow([2, '2000111002', 'JAMAAH DUA', 'X2000002', 'Wulan', 'KALIMANTAN TIMUR', 'KOTA SAMARINDA', '']);

    const wsDewa = wbMulti.addWorksheet('Dewa');
    wsDewa.addRow(['no urut', 'Nomor Porsi', 'Nama', 'Nomor Paspor', 'Petugas', 'Provinsi', 'Kabupaten', 'status']);
    wsDewa.addRow([1, '2000111001', 'JAMAAH SATU', 'X2000001', 'Dewa', 'KALIMANTAN TIMUR', 'KOTA BALIKPAPAN', 'Edit']);

    const wsWulan = wbMulti.addWorksheet('Wulan');
    wsWulan.addRow(['no urut', 'Nomor Porsi', 'Nama', 'Nomor Paspor', 'Petugas', 'Provinsi', 'Kabupaten', 'status']);
    wsWulan.addRow([1, '2000111002', 'JAMAAH DUA', 'X2000002', 'Wulan', 'KALIMANTAN TIMUR', 'KOTA SAMARINDA', 'Upload ulang paspor']);
    wsWulan.addRow([2, '2000111003', 'JAMAAH TIGA', 'X2000003', 'Wulan', 'KALIMANTAN TIMUR', 'KOTA SAMARINDA', 'Edit']);
    await wbMulti.xlsx.writeFile(multiSheetPath);

    const scanMultiForm = new FormData();
    scanMultiForm.append('files', new Blob([fs.readFileSync(multiSheetPath)]), path.basename(multiSheetPath));
    const scanMulti = await fetch(`${baseUrl}/api/smart-import/scan`, { method: 'POST', body: scanMultiForm }).then((r) => r.json());
    assert.strictEqual(scanMulti.scans[0].targetRoute, 'PERBAIKAN');
    assert.strictEqual(scanMulti.scans[0].preview.sheetsRead.length, 3, 'Harus membaca 3 sheet data (All Data, Dewa, Wulan) dan melewati Ringkasan');
    assert.strictEqual(scanMulti.scans[0].preview.totalRows, 3, 'Harus tepat 3 baris unik setelah merge lintas sheet (tidak dobel jadi 5)');
    assert.strictEqual(scanMulti.scans[0].preview.editPaspor, 2, 'Harus mendeteksi 2 Edit Paspor dari sheet Dewa & Wulan');
    assert.strictEqual(scanMulti.scans[0].preview.tolakPaspor, 1, 'Harus mendeteksi 1 Tolak Paspor dari sheet Wulan');
    console.log('   OK: Multi-Sheet Smart Reader (lewati sheet Ringkasan + gabung lintas sheet anti-duplikat) lolos 100%!');

    console.log('12. Menguji Upload Massal 35 File Sekaligus (Anti HTTP 500 > 30 file)...');
    const bulkForm = new FormData();
    const tinyBuf = fs.readFileSync(smartMasterPath);
    for (let i = 1; i <= 35; i++) {
      bulkForm.append('files', new Blob([tinyBuf]), `BULK_${String(i).padStart(2, '0')}.xlsx`);
    }
    const bulkRes = await fetch(`${baseUrl}/api/smart-import/scan`, { method: 'POST', body: bulkForm });
    assert.strictEqual(bulkRes.status, 200, 'Upload 35 file sekaligus harus 200 OK (tidak boleh HTTP 500)');
    const bulkJson = await bulkRes.json();
    assert.strictEqual(bulkJson.scans.length, 35, 'Semua 35 file harus terpindai');
    console.log('   OK: Upload massal 35 file sekaligus lulus tanpa HTTP 500!');

    console.log('\nSEMUA PENGUJIAN END-TO-END NUSUKTRACK DESKTOP BERHASIL!');
  } finally {
    server.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('TEST GAGAL:', err);
  process.exit(1);
});
