/**
 * Mesin Baca & Export Excel (ExcelJS)
 * Menghasilkan file Excel sesuai 100% template operasional user:
 * 1. Pra-Robot Batch (No | kloter | Kode Porsi | Nama | Nomor Paspor | Kabupaten | status | keterangan)
 * 2. Rekapitulasi 34 Provinsi (REKAPITULASI DATA PASPOR SUDAH TRIAL NUSUK + RichText jam merah + =SUM)
 * 3. File Kerja & Laporan Harian Tim Perbaikan (Provinsi + Kabupaten)
 * 4. Daftar Kanwil Upload Ulang (Tolak Paspor)
 * 5. Daftar Error Format / Data Hilang Batch
 */

const ExcelJS = require('exceljs');
const XLSX = require('xlsx');
const { detectColumnMap, sanitizeNomorPorsi, classifyRobotResult, classifyPerbaikanStatus } = require('./parser');
const { resolveProvinceFromName, resolveProvinceFromKabupaten } = require('./wilayah');

const HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

function formatTanggalIndonesia(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return String(dateInput || '');
  return `${HARI_ID[d.getDay()]}, ${d.getDate()} ${BULAN_ID[d.getMonth()]} ${d.getFullYear()}`;
}

function cellToString(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if (Array.isArray(val.richText)) {
      return val.richText.map((t) => t.text || '').join('').trim();
    }
    if (val.result !== undefined && val.result !== null) {
      return String(val.result).trim();
    }
    if (val.text !== undefined) {
      return String(val.text).trim();
    }
    if (val instanceof Date) {
      return val.toISOString().slice(0, 10);
    }
  }
  return String(val).trim();
}

function rawCellToString(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  if (typeof val === 'number') {
    if (Number.isFinite(val)) return String(val);
    return '';
  }
  return String(val).trim();
}

const ROBOT_STATUS_PATTERN = /(PASPOR\s+VALID|PASPOR\s+TIDAK\s+VALID|TERIMA\s+NUSUK|TOLAK\s+NUSUK|GAGAL\s+CEK|TOLAK\s+VERIFIKASI)/i;
const ROBOT_KET_PATTERN = /(Terbaca di percobaan|SCAN ULANG|Error Number|Halaman upload paspor|Upload file gagal|pasfoto|1 suku kata|biovisa)/i;

function extractRobotStatusFallback(rowArr, colMap) {
  let headerStatus = colMap.status !== undefined ? rawCellToString(rowArr[colMap.status]) : '';
  const headerKeterangan = colMap.keterangan !== undefined ? rawCellToString(rowArr[colMap.keterangan]) : '';
  let status = headerStatus;
  let keterangan = headerKeterangan;
  let inferredProvinsi = '';

  const reservedIdCols = new Set(
    [colMap.nomor_porsi, colMap.kloter, colMap.nama, colMap.nomor_paspor, colMap.kabupaten, colMap.provinsi, colMap.petugas].filter(
      (v) => v !== undefined
    )
  );

  // Jika ada 2 kolom 'status' (misal sheet Terima Edit Paspor: col 4 = "edit", col 7 = "PASPOR VALID"),
  // atau jika kolom provinsi tidak ada headernya tapi sel berisi nama provinsi (misal "bangka belitung"),
  // pindai sel non-identitas untuk melengkapi headerStatus (aksi perbaikan), status robot, & provinsi.
  if (ROBOT_STATUS_PATTERN.test(headerStatus) || !headerStatus) {
    for (let c = 0; c < rowArr.length; c++) {
      if (reservedIdCols.has(c) || c === colMap.status) continue;
      const cellVal = rawCellToString(rowArr[c]);
      if (!cellVal || ROBOT_STATUS_PATTERN.test(cellVal)) continue;
      const pClass = classifyPerbaikanStatus(cellVal, '');
      if (pClass === 'EDIT_PASPOR' || pClass === 'TOLAK_PASPOR' || pClass === 'TOLAK_VERIFIKASI') {
        headerStatus = cellVal;
        break;
      }
    }
  }

  // Deteksi provinsi tanpa header (misal col 5 = "bangka belitung" di sheet All Data tanpa header Provinsi)
  if (colMap.provinsi === undefined) {
    for (let c = 0; c < rowArr.length; c++) {
      if (reservedIdCols.has(c)) continue;
      const cellVal = rawCellToString(rowArr[c]);
      if (!cellVal || ROBOT_STATUS_PATTERN.test(cellVal)) continue;
      const matchedProv = resolveProvinceFromName(cellVal);
      if (matchedProv) {
        inferredProvinsi = matchedProv.label;
        break;
      }
    }
  }

  const hasKnownStatus = ROBOT_STATUS_PATTERN.test(status);
  if (!hasKnownStatus) {
    const reservedCols = new Set([...reservedIdCols, ...(colMap.status !== undefined ? [colMap.status] : [])]);
    for (let c = 0; c < rowArr.length; c++) {
      if (reservedCols.has(c)) continue;
      const cellVal = rawCellToString(rowArr[c]);
      if (!cellVal) continue;
      if (ROBOT_STATUS_PATTERN.test(cellVal)) {
        status = cellVal;
        const nextVal = c + 1 < rowArr.length ? rawCellToString(rowArr[c + 1]) : '';
        if (nextVal && (!headerKeterangan || c === colMap.keterangan)) {
          keterangan = nextVal;
        }
        break;
      }
    }
    if (!status && !keterangan) {
      for (let c = 0; c < rowArr.length; c++) {
        if (reservedCols.has(c)) continue;
        const cellVal = rawCellToString(rowArr[c]);
        if (cellVal && ROBOT_KET_PATTERN.test(cellVal)) {
          keterangan = cellVal;
          break;
        }
      }
    }
  }

  return { status, keterangan, headerStatus, headerKeterangan, inferredProvinsi };
}

function scoreRecordCompleteness(rec) {
  let score = 0;
  const aksiStatus = rec.header_status !== undefined ? rec.header_status : rec.status;
  const aksiKet = rec.header_keterangan !== undefined ? rec.header_keterangan : rec.keterangan;
  const pClass = classifyPerbaikanStatus(aksiStatus, aksiKet);
  if (pClass === 'EDIT_PASPOR' || pClass === 'TOLAK_PASPOR' || pClass === 'TOLAK_VERIFIKASI') {
    score += 45;
  }

  const rClass = classifyRobotResult(rec.status, rec.keterangan);
  if (rClass.status_nusuk === 'TERIMA_NUSUK') score += 50;
  else if (rClass.status_nusuk === 'TOLAK_VERIFIKASI') score += 42;
  else if (rClass.status_nusuk === 'TOLAK_NUSUK') score += 35;
  else if (rClass.status_nusuk === 'GAGAL_CEK') score += 25;

  if (rec.petugas) score += 5;
  if (rec.kabupaten) score += 2;
  if (rec.provinsi) score += 2;
  if (rec.kloter) score += 1;
  return score;
}

function mergeTwoRecords(existing, incoming) {
  const existingScore = scoreRecordCompleteness(existing);
  const incomingScore = scoreRecordCompleteness(incoming);
  const primary = incomingScore > existingScore ? incoming : existing;
  const secondary = incomingScore > existingScore ? existing : incoming;

  return {
    ...primary,
    kloter: primary.kloter || secondary.kloter || '',
    nama: primary.nama || secondary.nama || '',
    nomor_paspor: primary.nomor_paspor || secondary.nomor_paspor || '',
    kabupaten: primary.kabupaten || secondary.kabupaten || '',
    provinsi: primary.provinsi || secondary.provinsi || '',
    petugas: primary.petugas || secondary.petugas || '',
    status: primary.status || secondary.status || '',
    keterangan: primary.keterangan || secondary.keterangan || '',
    header_status: primary.header_status || secondary.header_status || '',
    header_keterangan: primary.header_keterangan || secondary.header_keterangan || ''
  };
}

function extractRecordsFromMatrix(matrix, sheetName = '') {
  if (!matrix || matrix.length === 0) return null;

  let headerRowIdx = -1;
  let colMap = {};
  const maxScan = Math.min(matrix.length, 15);
  for (let r = 0; r < maxScan; r++) {
    const headers = (matrix[r] || []).map((v) => rawCellToString(v));
    const detected = detectColumnMap(headers);
    if (detected.nomor_porsi !== undefined) {
      headerRowIdx = r;
      colMap = detected;
      break;
    }
  }

  if (headerRowIdx === -1 || colMap.nomor_porsi === undefined) {
    return null; // Sheet ini tidak punya kolom Kode Porsi / Nomor Porsi (misal sheet Ringkasan/Rekap)
  }

  // Cek apakah nama sheet sendiri merupakan nama Provinsi atau Kabupaten yang sah (sebagai fallback jika sel kosong)
  const sheetProv = resolveProvinceFromName(sheetName);
  const sheetKabProv = !sheetProv ? resolveProvinceFromKabupaten(sheetName) : null;
  const sheetInferredProv = sheetProv ? sheetProv.label : sheetKabProv ? sheetKabProv.label : '';
  const sheetInferredKab = sheetKabProv ? String(sheetName || '').trim() : '';

  const headers = (matrix[headerRowIdx] || []).map((v) => rawCellToString(v));
  const records = [];

  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rowArr = matrix[r] || [];
    const getVal = (field) => {
      if (colMap[field] === undefined) return '';
      return rawCellToString(rowArr[colMap[field]]);
    };

    const porsi = getVal('nomor_porsi');
    const nama = getVal('nama');
    const paspor = getVal('nomor_paspor');

    if (!porsi && !nama && !paspor) continue;

    const { status, keterangan, headerStatus, headerKeterangan, inferredProvinsi } = extractRobotStatusFallback(rowArr, colMap);

    records.push({
      rowIndex: r + 1,
      sheetName,
      kloter: getVal('kloter'),
      nomor_porsi: porsi,
      nama,
      nomor_paspor: paspor,
      kabupaten: getVal('kabupaten') || sheetInferredKab,
      provinsi: getVal('provinsi') || inferredProvinsi || sheetInferredProv,
      petugas: getVal('petugas'),
      status,
      keterangan,
      header_status: headerStatus,
      header_keterangan: headerKeterangan
    });
  }

  return { records, colMap, headers, headerRowIdx: headerRowIdx + 1 };
}

/**
 * Multi-Sheet Smart Reader:
 * Membaca SEMUA sheet yang memiliki kolom Kode Porsi / Nomor Porsi (.xlsx, .xls 97-2003, HTML-table .xls, .csv),
 * melewati sheet ringkasan/rekap secara otomatis, dan menggabungkan Nomor Porsi yang sama lintas sheet
 * (selalu mengambil baris dengan status paling lengkap, tanpa duplikasi!).
 */
async function readExcelFile(filePath, isCsv = false) {
  const sheetMatrices = [];

  try {
    const wb = XLSX.readFile(filePath, {
      raw: true,
      cellDates: true,
      codepage: 65001
    });
    if (!wb.SheetNames || wb.SheetNames.length === 0) {
      throw new Error('File Excel tidak memiliki worksheet.');
    }
    for (const sn of wb.SheetNames) {
      const ws = wb.Sheets[sn];
      if (!ws) continue;
      const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
      sheetMatrices.push({ name: sn, matrix });
    }
  } catch (xlsxErr) {
    const workbook = new ExcelJS.Workbook();
    if (isCsv || filePath.toLowerCase().endsWith('.csv')) {
      await workbook.csv.readFile(filePath);
    } else {
      await workbook.xlsx.readFile(filePath);
    }
    if (!workbook.worksheets || workbook.worksheets.length === 0) throw xlsxErr;
    for (const sheet of workbook.worksheets) {
      const matrix = [];
      for (let r = 1; r <= sheet.rowCount; r++) {
        const row = sheet.getRow(r);
        const arr = [];
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          arr[colNumber - 1] = cellToString(cell.value);
        });
        matrix.push(arr);
      }
      sheetMatrices.push({ name: sheet.name, matrix });
    }
  }

  const sheetsRead = [];
  const skippedSheets = [];
  const combinedHeaderSet = new Set();
  const dedupedByPorsi = new Map();
  const orderedRecords = [];
  let firstColMap = {};
  let firstHeaderRowIdx = 1;

  for (const { name, matrix } of sheetMatrices) {
    const parsed = extractRecordsFromMatrix(matrix, name);
    if (!parsed) {
      skippedSheets.push(name);
      continue;
    }

    if (sheetsRead.length === 0) {
      firstColMap = parsed.colMap;
      firstHeaderRowIdx = parsed.headerRowIdx;
    }
    sheetsRead.push(name);
    for (const h of parsed.headers) {
      if (h) combinedHeaderSet.add(h);
    }

    // Jika hanya ada 1 sheet yang dibaca, pertahankan baris duplikat dalam sheet yang sama agar Pre-Check dapat melaporkannya.
    // Jika multi-sheet (>1 sheet) dan Nomor Porsi yang sama muncul di sheet berbeda, gabungkan (merge) mengambil status paling lengkap!
    for (const rec of parsed.records) {
      let normPorsi = sanitizeNomorPorsi(rec.nomor_porsi);
      if (/^\d{9}$/.test(normPorsi)) normPorsi = `0${normPorsi}`;

      if (/^\d{10}$/.test(normPorsi) && dedupedByPorsi.has(normPorsi)) {
        const prevRef = dedupedByPorsi.get(normPorsi);
        if (prevRef.rec.sheetName !== name) {
          // Muncul lagi di sheet berbeda -> gabungkan tanpa duplikat, ambil status paling lengkap!
          const merged = mergeTwoRecords(prevRef.rec, rec);
          orderedRecords[prevRef.idx] = merged;
          prevRef.rec = merged;
          continue;
        }
      }

      const idx = orderedRecords.length;
      orderedRecords.push(rec);
      if (/^\d{10}$/.test(normPorsi) && !dedupedByPorsi.has(normPorsi)) {
        dedupedByPorsi.set(normPorsi, { idx, rec });
      }
    }
  }

  if (sheetsRead.length === 0) {
    throw new Error('Kolom "Kode Porsi" atau "Nomor Porsi" tidak ditemukan pada seluruh sheet di file Excel ini.');
  }
  if (orderedRecords.length === 0) {
    throw new Error('File Excel ini tidak berisi baris data jamaah (kosong atau hanya file rekap).');
  }

  return {
    records: orderedRecords,
    colMap: firstColMap,
    headers: Array.from(combinedHeaderSet),
    headerRowIdx: firstHeaderRowIdx,
    sheetsRead,
    skippedSheets
  };
}

/**
 * 1. Export Excel Paket Pra-Robot (Kolom A-F tetap persis untuk robot + Provinsi)
 */
async function buildPraRobotWorkbook(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Pra-Robot');

  ws.columns = [
    { header: 'No', key: 'no', width: 7 },
    { header: 'kloter', key: 'kloter', width: 12 },
    { header: 'Kode Porsi', key: 'nomor_porsi', width: 16 },
    { header: 'Nama', key: 'nama', width: 32 },
    { header: 'Nomor Paspor', key: 'nomor_paspor', width: 16 },
    { header: 'Kabupaten', key: 'kabupaten', width: 24 },
    { header: 'Provinsi', key: 'provinsi_label', width: 22 },
    { header: 'status', key: 'status', width: 20 },
    { header: 'keterangan', key: 'keterangan', width: 42 }
  ];

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };

  rows.forEach((r, idx) => {
    const row = ws.addRow({
      no: idx + 1,
      kloter: r.kloter || '',
      nomor_porsi: String(r.nomor_porsi || ''),
      nama: r.nama || '',
      nomor_paspor: r.nomor_paspor || '',
      kabupaten: r.kabupaten || '',
      provinsi_label: r.provinsi_label || '',
      status: '',
      keterangan: ''
    });
    // Pastikan Kode Porsi disimpan sebagai teks agar leading zero tidak hilang
    row.getCell(3).numFmt = '@';
  });

  ws.eachRow((row) => {
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
      };
    });
  });

  return wb;
}

/**
 * 2. Export Excel Rekapitulasi 34 Provinsi (Persis template resmi gambar 3 user)
 * + Sheet 2: Rincian Kabupaten/Kota
 * + Sheet 3: Penambahan Terima Harian (Delta)
 */
async function buildRekapProvinsiWorkbook({
  provincesRows,
  kabupatenRows,
  deltaRows,
  reportDate,
  cutoffTime = '08:05'
}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Rekap Provinsi');

  // Judul utama
  ws.mergeCells('A1:H1');
  const titleCell = ws.getCell('A1');
  titleCell.value = 'REKAPITULASI DATA PASPOR SUDAH TRIAL NUSUK';
  titleCell.font = { name: 'Calibri', size: 15, bold: true };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 26;

  // Subjudul Tanggal
  ws.mergeCells('A3:H3');
  const dateCell = ws.getCell('A3');
  dateCell.value = `Hari/ Tanggal: ${formatTanggalIndonesia(reportDate)}`;
  dateCell.font = { name: 'Calibri', size: 11, bold: true };

  // Subjudul Cut-off dengan jam warna merah persis gambar
  ws.mergeCells('A4:H4');
  const cutoffCell = ws.getCell('A4');
  cutoffCell.value = {
    richText: [
      { text: 'Sumber Data Siskohat s.d Pukul ', font: { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF000000' } } },
      { text: `${cutoffTime}`, font: { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFDC2626' } } },
      { text: ' WIB', font: { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF000000' } } }
    ]
  };

  // Lebar kolom (Data masuk = acuan total Data Master, termasuk Belum Proses)
  ws.getColumn(1).width = 6;
  ws.getColumn(2).width = 28;
  ws.getColumn(3).width = 16;
  ws.getColumn(4).width = 15;
  ws.getColumn(5).width = 17;
  ws.getColumn(6).width = 15;
  ws.getColumn(7).width = 14;
  ws.getColumn(8).width = 13;

  // Header baris 5
  const headers = ['No', 'Provinsi', 'Data masuk', 'Belum Proses', 'Tolak Verifikasi', 'Terima Nusuk', 'Tolak Nusuk', 'Gagal Cek'];
  const headerRow = ws.getRow(5);
  headers.forEach((h, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 11, bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9D9D9' } };
    cell.alignment = { horizontal: i === 1 ? 'left' : 'center', vertical: 'middle' };
    cell.border = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'thin' },
      right: { style: 'thin' }
    };
  });
  headerRow.height = 22;

  // Isi 34 Provinsi (baris 6 s.d. 39)
  provincesRows.forEach((p, idx) => {
    const rowNum = 6 + idx;
    const row = ws.getRow(rowNum);
    row.getCell(1).value = p.no;
    row.getCell(1).alignment = { horizontal: 'right' };
    row.getCell(2).value = p.provinsi;
    row.getCell(3).value = p.data_masuk > 0 ? p.data_masuk : null;
    row.getCell(4).value = p.belum_proses > 0 ? p.belum_proses : null;
    row.getCell(5).value = p.tolak_verifikasi > 0 ? p.tolak_verifikasi : null;
    row.getCell(6).value = p.terima_nusuk > 0 ? p.terima_nusuk : null;
    row.getCell(7).value = p.tolak_nusuk > 0 ? p.tolak_nusuk : null;
    row.getCell(8).value = p.gagal_cek > 0 ? p.gagal_cek : null;

    for (let c = 1; c <= 8; c++) {
      const cell = row.getCell(c);
      cell.font = { name: 'Calibri', size: 11 };
      if (c >= 3) {
        cell.alignment = { horizontal: 'right' };
        cell.numFmt = '#,##0';
      }
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' }
      };
    }
  });

  // Baris 40: JUMLAH TOTAL dengan rumus Excel =SUM(...)
  const totalRowNum = 6 + provincesRows.length;
  ws.mergeCells(`A${totalRowNum}:B${totalRowNum}`);
  const totalRow = ws.getRow(totalRowNum);
  totalRow.getCell(1).value = 'JUMLAH TOTAL';
  totalRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };

  const cols = ['C', 'D', 'E', 'F', 'G', 'H'];
  cols.forEach((colLetter, idx) => {
    const cell = totalRow.getCell(3 + idx);
    cell.value = { formula: `SUM(${colLetter}6:${colLetter}${totalRowNum - 1})` };
    cell.numFmt = '#,##0';
    cell.alignment = { horizontal: 'right', vertical: 'middle' };
  });

  for (let c = 1; c <= 8; c++) {
    const cell = totalRow.getCell(c);
    cell.font = { name: 'Calibri', size: 11, bold: true };
    cell.border = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'double' },
      right: { style: 'thin' }
    };
  }

  // Sheet 2: Rincian Kabupaten / Kota
  const wsKab = wb.addWorksheet('Rincian Kabupaten');
  wsKab.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Provinsi', key: 'provinsi_label', width: 24 },
    { header: 'Kabupaten / Kota', key: 'kabupaten', width: 28 },
    { header: 'Total Master', key: 'total_master', width: 14 },
    { header: 'Data Masuk', key: 'data_masuk', width: 14 },
    { header: 'Tolak Verifikasi', key: 'tolak_verifikasi', width: 16 },
    { header: 'Terima Nusuk', key: 'terima_nusuk', width: 14 },
    { header: 'Tolak Nusuk', key: 'tolak_nusuk', width: 14 },
    { header: 'Gagal Cek', key: 'gagal_cek', width: 13 },
    { header: 'Belum Proses', key: 'belum_proses', width: 14 }
  ];
  wsKab.getRow(1).font = { bold: true };
  wsKab.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9D9D9' } };
  (kabupatenRows || []).forEach((k, i) => {
    wsKab.addRow({ no: i + 1, ...k });
  });

  // Sheet 3: Penambahan Terima Harian (Delta)
  const wsDelta = wb.addWorksheet('Penambahan Harian');
  wsDelta.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Tanggal Terima', key: 'terima_date', width: 15 },
    { header: 'Nomor Porsi', key: 'nomor_porsi', width: 16 },
    { header: 'Nama', key: 'nama', width: 30 },
    { header: 'Provinsi', key: 'provinsi_label', width: 22 },
    { header: 'Kabupaten', key: 'kabupaten', width: 24 },
    { header: 'Sumber Penambahan', key: 'terima_source', width: 18 },
    { header: 'Keterangan Robot', key: 'last_keterangan', width: 42 }
  ];
  wsDelta.getRow(1).font = { bold: true };
  wsDelta.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9D9D9' } };
  (deltaRows || []).forEach((d, i) => {
    const r = wsDelta.addRow({ no: i + 1, ...d });
    r.getCell(3).numFmt = '@';
  });

  return wb;
}

/**
 * 3. Export File Kerja & Laporan Harian Tim Perbaikan (Provinsi + Kabupaten)
 */
async function buildLaporanHarianPerbaikanWorkbook({ detailRows, rekapPetugas, tanggal }) {
  const wb = new ExcelJS.Workbook();

  // Sheet 1: Detail Kerja / Format Laporan Harian (persis gambar 2 + Kabupaten)
  const wsDetail = wb.addWorksheet('Data Harian Perbaikan');
  wsDetail.columns = [
    { header: 'no urut', key: 'no', width: 10 },
    { header: 'Nomor Porsi', key: 'nomor_porsi', width: 16 },
    { header: 'Nama', key: 'nama', width: 30 },
    { header: 'Nomor Paspor', key: 'nomor_paspor', width: 16 },
    { header: 'Petugas', key: 'petugas', width: 20 },
    { header: 'Provinsi', key: 'provinsi_label', width: 22 },
    { header: 'Kabupaten', key: 'kabupaten', width: 24 },
    { header: 'status', key: 'status', width: 22 },
    { header: 'keterangan', key: 'keterangan', width: 36 }
  ];
  wsDetail.getRow(1).font = { bold: true };
  wsDetail.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };

  (detailRows || []).forEach((r, idx) => {
    const row = wsDetail.addRow({
      no: idx + 1,
      nomor_porsi: String(r.nomor_porsi || ''),
      nama: r.nama || '',
      nomor_paspor: r.nomor_paspor || '',
      petugas: r.assigned_petugas || r.petugas || '',
      provinsi_label: r.provinsi_label || '',
      kabupaten: r.kabupaten || '',
      status: r.status_perbaikan_label || r.status_hasil || '',
      keterangan: r.last_keterangan || r.keterangan || ''
    });
    row.getCell(2).numFmt = '@';
  });

  // Sheet 2: Rekap Ringkas Harian per Petugas (All Data, Edit Paspor, Tolak Paspor, Tolak Verifikasi)
  if (rekapPetugas) {
    const wsRekap = wb.addWorksheet('Rekap Per Petugas');
    wsRekap.mergeCells('A1:F1');
    wsRekap.getCell('A1').value = `REKAP HARIAN TIM PERBAIKAN PASPOR — ${tanggal || 'SEMUA TANGGAL'}`;
    wsRekap.getCell('A1').font = { size: 13, bold: true };

    wsRekap.getRow(3).values = [
      'No',
      'Petugas',
      'All Data',
      'Edit Paspor / Perbaikan',
      'Tolak Paspor (Kanwil Upload Ulang)',
      'Tolak Verifikasi'
    ];
    wsRekap.getRow(3).font = { bold: true };
    wsRekap.getRow(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9D9D9' } };
    wsRekap.columns = [
      { width: 6 },
      { width: 24 },
      { width: 12 },
      { width: 24 },
      { width: 32 },
      { width: 18 }
    ];

    rekapPetugas.forEach((p, idx) => {
      wsRekap.addRow([
        idx + 1,
        p.petugas,
        Number(p.all_data || 0),
        Number(p.edit_paspor || 0),
        Number(p.tolak_paspor || 0),
        Number(p.tolak_verifikasi || 0)
      ]);
    });
  }

  return wb;
}

/**
 * 4. Export Daftar Tolak Paspor (Minta Upload Ulang Kanwil)
 */
async function buildKanwilTolakPasporWorkbook(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Minta Upload Ulang Kanwil');
  ws.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Provinsi / Kanwil', key: 'provinsi_label', width: 24 },
    { header: 'Kabupaten', key: 'kabupaten', width: 24 },
    { header: 'Nomor Porsi', key: 'nomor_porsi', width: 16 },
    { header: 'Nama', key: 'nama', width: 30 },
    { header: 'Nomor Paspor', key: 'nomor_paspor', width: 16 },
    { header: 'Petugas Pemeriksa', key: 'assigned_petugas', width: 20 },
    { header: 'Alasan / Error Robot', key: 'last_keterangan', width: 42 }
  ];
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };

  rows.forEach((r, idx) => {
    const row = ws.addRow({ no: idx + 1, ...r });
    row.getCell(4).numFmt = '@';
  });
  return wb;
}

/**
 * 5. Export Daftar Error Format Awal (9 digit, paspor kosong, dll)
 */
async function buildPrecheckErrorWorkbook(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Error Format Pre-Check');
  ws.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Baris Excel', key: 'row_index', width: 12 },
    { header: 'Kode Porsi Asli', key: 'raw_porsi', width: 18 },
    { header: 'Nama', key: 'nama', width: 30 },
    { header: 'Nomor Paspor', key: 'nomor_paspor', width: 16 },
    { header: 'Kabupaten', key: 'kabupaten', width: 24 },
    { header: 'Provinsi', key: 'provinsi_label', width: 22 },
    { header: 'Alasan Error', key: 'alasan', width: 42 }
  ];
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };

  rows.forEach((r, idx) => {
    const row = ws.addRow({ no: idx + 1, ...r });
    row.getCell(3).numFmt = '@';
  });
  return wb;
}

/**
 * 6. Export Data Jamaah Terfilter (per Provinsi / per Kabupaten / per Status)
 */
async function buildFilteredJamaahWorkbook({ title, rows }) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data Terfilter');

  ws.mergeCells('A1:J1');
  ws.getCell('A1').value = title || 'DATA JAMAAH TERFILTER';
  ws.getCell('A1').font = { size: 13, bold: true };

  ws.getRow(3).values = [
    'No',
    'Kloter',
    'Nomor Porsi',
    'Nama',
    'Nomor Paspor',
    'Provinsi',
    'Kabupaten',
    'Status Trial Nusuk',
    'Status Perbaikan',
    'Keterangan Terakhir'
  ];
  ws.getRow(3).font = { bold: true };
  ws.getRow(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };

  ws.columns = [
    { width: 6 },
    { width: 10 },
    { width: 16 },
    { width: 30 },
    { width: 16 },
    { width: 22 },
    { width: 24 },
    { width: 18 },
    { width: 18 },
    { width: 42 }
  ];

  rows.forEach((r, idx) => {
    const row = ws.addRow([
      idx + 1,
      r.kloter || '',
      String(r.nomor_porsi || ''),
      r.nama || '',
      r.nomor_paspor || '',
      r.provinsi_label || '',
      r.kabupaten || '',
      r.status_nusuk || '',
      r.status_perbaikan || '',
      r.last_keterangan || ''
    ]);
    row.getCell(3).numFmt = '@';
  });

  return wb;
}

/**
 * 7. Export Paket Bagi Rata Tim Perbaikan (WAJIB 1 Provinsi, boleh multi-Kabupaten)
 * Sheet 1: All Data (1 Provinsi)
 * Sheet 2: Ringkasan Bagi Rata per Petugas
 * Sheet 3..N: Sheet masing-masing Petugas agar langsung siap kerja!
 */
async function buildFairAssignWorkbook({ provinceLabel, tanggal, detailRows, summaryByPetugas }) {
  const wb = new ExcelJS.Workbook();

  const addTaskSheet = (sheetName, rows) => {
    const safeName = String(sheetName || 'Sheet').replace(/[\\/*?:[\]]/g, '').slice(0, 31) || 'Data';
    const ws = wb.addWorksheet(safeName);
    ws.columns = [
      { header: 'no urut', key: 'no', width: 9 },
      { header: 'Nomor Porsi', key: 'nomor_porsi', width: 16 },
      { header: 'Nama', key: 'nama', width: 30 },
      { header: 'Nomor Paspor', key: 'nomor_paspor', width: 16 },
      { header: 'Petugas', key: 'petugas', width: 18 },
      { header: 'Provinsi', key: 'provinsi_label', width: 22 },
      { header: 'Kabupaten', key: 'kabupaten', width: 24 },
      { header: 'status', key: 'status', width: 24 },
      { header: 'keterangan_robot', key: 'keterangan_robot', width: 40 }
    ];
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };

    rows.forEach((r, idx) => {
      const row = ws.addRow({
        no: idx + 1,
        nomor_porsi: String(r.nomor_porsi || ''),
        nama: r.nama || '',
        nomor_paspor: r.nomor_paspor || '',
        petugas: r.assigned_petugas || '',
        provinsi_label: provinceLabel || r.provinsi_label || '',
        kabupaten: r.kabupaten || '',
        status: '',
        keterangan_robot: r.last_keterangan || ''
      });
      row.getCell(2).numFmt = '@';
    });
  };

  // Sheet 1: All Data (1 Provinsi)
  addTaskSheet(`All Data`, detailRows);

  // Sheet 2: Ringkasan Bagi Rata
  const wsSum = wb.addWorksheet('Ringkasan Pembagian');
  wsSum.mergeCells('A1:D1');
  wsSum.getCell('A1').value = `PEMBAGIAN TUGAS PERBAIKAN PASPOR — PROVINSI ${provinceLabel} (${tanggal})`;
  wsSum.getCell('A1').font = { size: 12, bold: true };
  wsSum.getRow(3).values = ['No', 'Nama Petugas', 'Jumlah Data (Provinsi Ini)', 'Kabupaten Tercakup'];
  wsSum.getRow(3).font = { bold: true };
  wsSum.getRow(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9D9D9' } };
  wsSum.columns = [{ width: 6 }, { width: 24 }, { width: 24 }, { width: 42 }];

  summaryByPetugas.forEach((s, idx) => {
    wsSum.addRow([idx + 1, s.petugas, s.count, s.kabupatens.join(', ')]);
  });

  // Sheet 3..N: Per Petugas
  const byPetugas = new Map();
  for (const r of detailRows) {
    const p = r.assigned_petugas || 'Petugas';
    if (!byPetugas.has(p)) byPetugas.set(p, []);
    byPetugas.get(p).push(r);
  }
  for (const [petugasName, pRows] of byPetugas.entries()) {
    addTaskSheet(petugasName, pRows);
  }

  return wb;
}

module.exports = {
  formatTanggalIndonesia,
  readExcelFile,
  buildPraRobotWorkbook,
  buildRekapProvinsiWorkbook,
  buildLaporanHarianPerbaikanWorkbook,
  buildKanwilTolakPasporWorkbook,
  buildPrecheckErrorWorkbook,
  buildFilteredJamaahWorkbook,
  buildFairAssignWorkbook
};
