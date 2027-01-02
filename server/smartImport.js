/**
 * Smart Import Engine v2 (Auto-Scan, Database Diff Preview, Smart Merge & Field Enrichment)
 * Memungkinkan user melempar banyak file Excel dari 1 minggu terakhir dalam urutan acak:
 * - Zero duplikasi (kunci Nomor Porsi 10 digit, auto-pad 9->10 digit)
 * - Status Rank Hierarchy: status tidak pernah turun mundur (BELUM_PROSES < GAGAL_CEK < TOLAK_NUSUK < TOLAK_VERIFIKASI < TERIMA_NUSUK)
 * - Field Enrichment: otomatis melengkapi kolom kosong (kloter, provinsi, kabupaten, nomor_paspor, nama) dari file lain
 * - Database Diff Preview saat Scan: tampilkan persis berapa +Data Baru/Terlompati, +Naik Status, +Lengkapi Kolom, & Duplikat Aman!
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const {
  getProvinceByCode,
  resolveProvinceFromName,
  resolveProvinceFromKabupaten
} = require('./wilayah');
const {
  sanitizeNomorPorsi,
  validatePreCheck,
  classifyRobotResult,
  classifyPerbaikanStatus,
  detectExcelFileType
} = require('./parser');
const { readExcelFile } = require('./excelService');

const STATUS_RANK = {
  BELUM_PROSES: 0,
  PROSES_ROBOT: 0,
  GAGAL_CEK: 1,
  TOLAK_NUSUK: 2,
  TOLAK_VERIFIKASI: 3,
  TERIMA_NUSUK: 4
};

function getStatusRank(status) {
  return STATUS_RANK[status] ?? 0;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function normalizePetugasName(name) {
  const clean = String(name || '').trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  return clean
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function resolveWilayahSmart(rec, existing = null, fallbackProvCode = null) {
  let provObj = resolveProvinceFromName(rec.provinsi);
  let kabupaten = String(rec.kabupaten || '').trim();

  if (!provObj && rec.provinsi) {
    const inferredFromProvCol = resolveProvinceFromKabupaten(rec.provinsi);
    if (inferredFromProvCol) {
      provObj = inferredFromProvCol;
      if (!kabupaten) kabupaten = String(rec.provinsi).trim();
    }
  }
  if (!provObj && kabupaten) {
    provObj = resolveProvinceFromKabupaten(kabupaten, fallbackProvCode);
  }
  if (!provObj && existing && existing.provinsi_code) {
    provObj = getProvinceByCode(existing.provinsi_code);
  }
  if (!provObj && fallbackProvCode) {
    provObj = getProvinceByCode(fallbackProvCode);
  }

  return {
    provObj,
    kabupaten: kabupaten || (existing ? existing.kabupaten : '')
  };
}

function hasMissingFieldsToEnrich(existing, rec, provObj, kabupaten) {
  if (!existing) return false;
  if (!existing.kloter && rec.kloter) return true;
  if ((!existing.nama || existing.nama === '(Tanpa Nama)') && rec.nama) return true;
  if (!existing.nomor_paspor && rec.nomor_paspor) return true;
  if ((!existing.provinsi_code || Number(existing.provinsi_code) === 0) && provObj && provObj.code > 0) return true;
  if (!existing.kabupaten && kabupaten) return true;
  return false;
}

function formatPerbaikanLabel(code) {
  if (code === 'EDIT_PASPOR') return 'Edit Paspor / Perbaikan';
  if (code === 'TOLAK_PASPOR') return 'Tolak Paspor (Upload Ulang Kanwil)';
  if (code === 'TOLAK_VERIFIKASI') return 'Tolak Verifikasi';
  if (code === 'PROSES_PERBAIKAN') return 'Proses Perbaikan';
  return 'Belum Dibagi';
}

function mapDetectedToRoute(detectedType) {
  if (detectedType === 'LAPORAN_PERBAIKAN') return 'PERBAIKAN';
  if (detectedType === 'HASIL_ROBOT') return 'PASCA_ROBOT';
  return 'MASTER_ENTRY';
}

function registerSmartImportRoutes(app, dbManager, upload) {
  const scanStoreDir = path.join(dbManager.dataDir, 'smart-scans');
  fs.mkdirSync(scanStoreDir, { recursive: true });
  const pendingScans = new Map();

  // ==================== 1. AUTO-SCAN + DATABASE DIFF PREVIEW ====================
  app.post('/api/smart-import/scan', upload.array('files', 500), async (req, res) => {
    const files = req.files || [];
    if (files.length === 0) {
      return res.status(400).json({ error: 'Pilih minimal 1 file Excel (.xlsx / .xls / .csv) untuk dipindai.' });
    }

    // Muat indeks cepat master_jamaah yang sudah ada di DB untuk diff preview real-time
    const existingRows = dbManager.all(
      'SELECT nomor_porsi, kloter, nama, nomor_paspor, provinsi_code, kabupaten, status_nusuk, status_perbaikan, is_locked_terima FROM master_jamaah'
    );
    const existingMap = new Map();
    for (const r of existingRows) existingMap.set(r.nomor_porsi, r);

    const scans = [];
    try {
      for (const file of files) {
        const scanId = `scan_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        const stagedPath = path.join(scanStoreDir, `${scanId}_${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`);
        fs.copyFileSync(file.path, stagedPath);
        fs.unlinkSync(file.path);

        try {
          const isCsv = file.originalname.toLowerCase().endsWith('.csv');
          const { records, headers, sheetsRead = [], skippedSheets = [] } = await readExcelFile(stagedPath, isCsv);
          const detected = detectExcelFileType(headers, records);
          const targetRoute = mapDetectedToRoute(detected.type);
          const fileHash = sha256File(stagedPath);
          const existingVault = dbManager.get('SELECT * FROM import_vault WHERE file_hash = ?', [fileHash]);
          const prevWasEmpty =
            existingVault &&
            Number(existingVault.inserted_rows || 0) === 0 &&
            Number(existingVault.updated_rows || 0) === 0;

          const preview = {
            totalRows: records.length,
            sheetsRead,
            skippedSheets,
            provincesFound: [],
            // Smart Diff vs Database (menunjukkan data yang terlompati / akan melengkapi!)
            newToDb: 0,
            willUpgradeStatus: 0,
            willEnrichFields: 0,
            alreadySameOrBetter: 0,
            // Master stats
            validMaster: 0,
            autoFix9Digit: 0,
            formatErrors: 0,
            // Robot stats
            terima: 0,
            tolak: 0,
            gagal: 0,
            tolakVerifikasi: 0,
            belumAdaStatus: 0,
            // Perbaikan stats
            editPaspor: 0,
            tolakPaspor: 0,
            perbTolakVerif: 0,
            petugasFound: []
          };

          const provSet = new Set();
          const petugasSet = new Set();
          const seenInFile = new Set();

          for (const rec of records) {
            const { provObj, kabupaten } = resolveWilayahSmart(rec, null, null);
            if (provObj) provSet.add(provObj.label);

            const pre = validatePreCheck(rec);
            if (pre.valid) {
              preview.validMaster++;
              if (pre.autoPaddedZero) preview.autoFix9Digit++;
            } else {
              preview.formatErrors++;
            }

            let porsi = sanitizeNomorPorsi(rec.nomor_porsi);
            if (/^\d{9}$/.test(porsi)) porsi = `0${porsi}`;

            const rClass = classifyRobotResult(rec.status, rec.keterangan);
            if (rClass.status_nusuk === 'TERIMA_NUSUK') preview.terima++;
            else if (rClass.status_nusuk === 'TOLAK_NUSUK') preview.tolak++;
            else if (rClass.status_nusuk === 'GAGAL_CEK') preview.gagal++;
            else if (rClass.status_nusuk === 'TOLAK_VERIFIKASI') preview.tolakVerifikasi++;
            else preview.belumAdaStatus++;

            const aksiStatus = rec.header_status !== undefined ? rec.header_status : rec.status;
            const aksiKet = rec.header_keterangan !== undefined ? rec.header_keterangan : rec.keterangan;
            const pClass = classifyPerbaikanStatus(aksiStatus, aksiKet);
            if (pClass === 'EDIT_PASPOR') preview.editPaspor++;
            else if (pClass === 'TOLAK_PASPOR') preview.tolakPaspor++;
            else if (pClass === 'TOLAK_VERIFIKASI') preview.perbTolakVerif++;

            if (rec.petugas) {
              const pName = normalizePetugasName(rec.petugas);
              if (pName) petugasSet.add(pName);
            }

            // Hitung Smart Diff terhadap DB saat ini
            if (/^\d{10}$/.test(porsi)) {
              if (seenInFile.has(porsi)) {
                preview.alreadySameOrBetter++;
                continue;
              }
              seenInFile.add(porsi);

              const ex = existingMap.get(porsi);
              if (!ex) {
                preview.newToDb++;
              } else {
                const canEnrich = hasMissingFieldsToEnrich(ex, rec, provObj, kabupaten);
                let willUpgrade = false;
                if (targetRoute === 'PASCA_ROBOT' && rClass.status_nusuk !== 'UNKNOWN') {
                  if (ex.is_locked_terima !== 1 && getStatusRank(rClass.status_nusuk) > getStatusRank(ex.status_nusuk)) {
                    willUpgrade = true;
                  }
                } else if (targetRoute === 'PERBAIKAN' && pClass !== 'PROSES_PERBAIKAN') {
                  if (ex.status_perbaikan !== pClass) willUpgrade = true;
                }

                if (willUpgrade) preview.willUpgradeStatus++;
                else if (canEnrich) preview.willEnrichFields++;
                else preview.alreadySameOrBetter++;
              }
            }
          }

          preview.provincesFound = Array.from(provSet).slice(0, 6);
          preview.petugasFound = Array.from(petugasSet).slice(0, 10);

          pendingScans.set(scanId, {
            scanId,
            stagedPath,
            originalFilename: file.originalname,
            fileHash,
            isCsv,
            createdAt: Date.now()
          });

          scans.push({
            scanId,
            filename: file.originalname,
            detectedType: detected.type,
            targetRoute,
            reason: detected.reason,
            alreadyInVault: Boolean(existingVault && !prevWasEmpty),
            existingImportedAt: existingVault?.imported_at || null,
            preview
          });
        } catch (parseErr) {
          if (fs.existsSync(stagedPath)) fs.unlinkSync(stagedPath);
          scans.push({
            scanId: null,
            filename: file.originalname,
            error: parseErr.message
          });
        }
      }

      res.json({ ok: true, scans });
    } catch (err) {
      for (const f of files) {
        if (f && fs.existsSync(f.path)) fs.unlinkSync(f.path);
      }
      res.status(500).json({ error: err.message });
    }
  });

  // ==================== 2. COMMIT SMART MERGE (HIGHEST STATUS WINS + ENRICH) ====================
  app.post('/api/smart-import/commit', async (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
      return res.status(400).json({ error: 'Tidak ada file yang dipilih untuk diproses.' });
    }

    const results = [];
    const now = new Date().toISOString();
    const today = now.slice(0, 10);

    try {
      for (const item of items) {
        const meta = pendingScans.get(item.scanId);
        if (!meta || !fs.existsSync(meta.stagedPath)) {
          results.push({ scanId: item.scanId, ok: false, error: 'File scan sudah kadaluarsa, silakan scan ulang.' });
          continue;
        }

        const route = item.targetRoute || 'MASTER_ENTRY';
        const fallbackProvCode = item.provinsi_code ? Number(item.provinsi_code) : null;
        const tanggalKerja = item.tanggal || today;
        const allowDuplicate = Boolean(item.allow_duplicate_file);

        const existingVault = dbManager.get('SELECT * FROM import_vault WHERE file_hash = ?', [meta.fileHash]);
        const prevWasEmpty =
          existingVault &&
          Number(existingVault.inserted_rows || 0) === 0 &&
          Number(existingVault.updated_rows || 0) === 0;

        if (existingVault && !allowDuplicate && !prevWasEmpty && route !== 'PERBAIKAN') {
          results.push({
            scanId: item.scanId,
            filename: meta.originalFilename,
            targetRoute: route,
            ok: false,
            duplicateFile: true,
            error: `File persis sama sudah pernah di-import pada ${existingVault.imported_at}. Centang "Import Ulang" bila tetap ingin memproses.`
          });
          continue;
        }

        const { records } = await readExcelFile(meta.stagedPath, meta.isCsv);
        const tipeImport = route === 'PERBAIKAN' ? 'HASIL_PERBAIKAN' : route === 'PASCA_ROBOT' ? 'HASIL_ROBOT' : 'SISKOHAT';
        const storedFilename = `${today}_${tipeImport}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}_${meta.originalFilename.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const storedPath = path.join(dbManager.vaultDir, storedFilename);
        fs.copyFileSync(meta.stagedPath, storedPath);

        const effectiveHash = existingVault
          ? `${meta.fileHash}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`
          : meta.fileHash;
        dbManager.run('BEGIN TRANSACTION');
        try {
        dbManager.run(
          `INSERT INTO import_vault (file_hash, original_filename, stored_filename, stored_path, tipe_import, total_rows, aktor, imported_at)
           VALUES (?, ?, ?, ?, ?, ?, 'Smart Import', ?)`,
          [effectiveHash, meta.originalFilename, storedFilename, storedPath, tipeImport, records.length, now]
        );
        const vaultId = dbManager.get('SELECT id FROM import_vault WHERE file_hash = ?', [effectiveHash]).id;

        if (route === 'MASTER_ENTRY') {
          let inserted = 0;
          let enriched = 0;
          let duplicateSkipped = 0;
          let formatErrors = 0;
          let autoFixed9Digit = 0;
          const seen = new Set();

          for (const rec of records) {
            const check = validatePreCheck(rec);
            const { provObj, kabupaten } = resolveWilayahSmart(rec, null, fallbackProvCode);

            if (!check.valid) {
              formatErrors++;
              dbManager.run(
                `INSERT INTO precheck_errors (vault_id, row_index, raw_porsi, nama, nomor_paspor, kabupaten, provinsi_label, alasan, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [vaultId, rec.rowIndex, rec.nomor_porsi, rec.nama, rec.nomor_paspor, kabupaten, provObj ? provObj.label : '', check.errors.join('; '), now]
              );
              continue;
            }
            if (check.autoPaddedZero) autoFixed9Digit++;
            const porsi = check.nomor_porsi;
            if (seen.has(porsi)) { duplicateSkipped++; continue; }
            seen.add(porsi);

            const existing = dbManager.get('SELECT * FROM master_jamaah WHERE nomor_porsi = ?', [porsi]);
            if (existing) {
              // Smart Field Enrichment: lengkapi kolom yang masih kosong tanpa mengubah status!
              if (hasMissingFieldsToEnrich(existing, rec, provObj, kabupaten)) {
                dbManager.run(
                  `UPDATE master_jamaah SET
                    kloter = CASE WHEN kloter = '' THEN ? ELSE kloter END,
                    nama = CASE WHEN nama = '' OR nama = '(Tanpa Nama)' THEN ? ELSE nama END,
                    nomor_paspor = CASE WHEN nomor_paspor = '' THEN ? ELSE nomor_paspor END,
                    provinsi_code = CASE WHEN provinsi_code = 0 AND ? > 0 THEN ? ELSE provinsi_code END,
                    provinsi_label = CASE WHEN provinsi_label = '' THEN ? ELSE provinsi_label END,
                    kabupaten = CASE WHEN kabupaten = '' THEN ? ELSE kabupaten END,
                    updated_at = ?
                   WHERE nomor_porsi = ?`,
                  [
                    rec.kloter || '', rec.nama || '', rec.nomor_paspor || '',
                    provObj ? provObj.code : 0, provObj ? provObj.code : 0,
                    provObj ? provObj.label : '', kabupaten || '', now, porsi
                  ]
                );
                enriched++;
              } else {
                duplicateSkipped++;
              }
              continue;
            }

            dbManager.run(
              `INSERT INTO master_jamaah (
                nomor_porsi, kloter, nama, nomor_paspor, provinsi_code, provinsi_label, kabupaten,
                status_nusuk, status_perbaikan, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, 'BELUM_PROSES', 'NONE', ?, ?)`,
              [porsi, rec.kloter || '', rec.nama, rec.nomor_paspor, provObj ? provObj.code : 0, provObj ? provObj.label : '', kabupaten, now, now]
            );
            dbManager.run(
              `INSERT INTO status_history (nomor_porsi, jalur, status_lama, status_baru, sumber, keterangan, aktor, vault_id, created_at)
               VALUES (?, 'NUSUK', '', 'BELUM_PROSES', 'IMPORT_SISKOHAT', ?, 'Smart Import', ?, ?)`,
              [porsi, `Entry Master dari ${meta.originalFilename}`, vaultId, now]
            );
            inserted++;
          }

          dbManager.run(
            `UPDATE import_vault SET inserted_rows = ?, updated_rows = ?, skipped_rows = ?, error_rows = ? WHERE id = ?`,
            [inserted, enriched, duplicateSkipped, formatErrors, vaultId]
          );
          results.push({
            scanId: item.scanId,
            filename: meta.originalFilename,
            targetRoute: route,
            ok: true,
            vaultId,
            summaryText: `Entry Data Master: +${inserted} baru (${autoFixed9Digit} auto-fix 9→10), +${enriched} dilengkapi kolom kosong, ${duplicateSkipped} duplikat aman, ${formatErrors} error format.`,
            stats: { inserted, enriched, autoFixed9Digit, duplicateSkipped, formatErrors }
          });
        } else if (route === 'PASCA_ROBOT') {
          const st = {
            terima: 0,
            tolak: 0,
            gagal: 0,
            tolakVerifikasi: 0,
            heldAsMaster: 0,
            enriched: 0,
            protectedDowngrade: 0,
            inserted: 0,
            updated: 0
          };

          for (const rec of records) {
            let porsi = sanitizeNomorPorsi(rec.nomor_porsi);
            if (!porsi) continue;
            if (/^\d{9}$/.test(porsi)) porsi = `0${porsi}`;

            const parsed = classifyRobotResult(rec.status, rec.keterangan);
            const existing = dbManager.get('SELECT * FROM master_jamaah WHERE nomor_porsi = ?', [porsi]);
            const { provObj, kabupaten } = resolveWilayahSmart(rec, existing, fallbackProvCode);

            // Jika baris belum selesai dijalankan robot (kosong), pegang sebagai Data Master atau lengkapi kolom kosong
            if (parsed.status_nusuk === 'UNKNOWN') {
              if (!existing && /^\d{10}$/.test(porsi)) {
                dbManager.run(
                  `INSERT INTO master_jamaah (
                    nomor_porsi, kloter, nama, nomor_paspor, provinsi_code, provinsi_label, kabupaten,
                    status_nusuk, status_perbaikan, created_at, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, 'BELUM_PROSES', 'NONE', ?, ?)`,
                  [porsi, rec.kloter || '', rec.nama || '(Tanpa Nama)', rec.nomor_paspor || '', provObj ? provObj.code : 0, provObj ? provObj.label : '', kabupaten, now, now]
                );
                st.heldAsMaster++;
                st.inserted++;
              } else if (existing && hasMissingFieldsToEnrich(existing, rec, provObj, kabupaten)) {
                dbManager.run(
                  `UPDATE master_jamaah SET
                    kloter = CASE WHEN kloter = '' THEN ? ELSE kloter END,
                    provinsi_code = CASE WHEN provinsi_code = 0 AND ? > 0 THEN ? ELSE provinsi_code END,
                    provinsi_label = CASE WHEN provinsi_label = '' THEN ? ELSE provinsi_label END,
                    kabupaten = CASE WHEN kabupaten = '' THEN ? ELSE kabupaten END,
                    updated_at = ?
                   WHERE nomor_porsi = ?`,
                  [rec.kloter || '', provObj ? provObj.code : 0, provObj ? provObj.code : 0, provObj ? provObj.label : '', kabupaten || '', now, porsi]
                );
                st.enriched++;
              }
              continue;
            }

            // Smart Merge Priority: jangan pernah menurunkan status yang lebih baik/valid (termasuk file urutan acak 1 minggu!)
            // Namun tetap lengkapi kolom kosong (kloter/provinsi/kabupaten) bila ada!
            if (existing) {
              const oldRank = getStatusRank(existing.status_nusuk);
              const newRank = getStatusRank(parsed.status_nusuk);
              const isLockedDowngrade = existing.is_locked_terima === 1 && parsed.status_nusuk !== 'TERIMA_NUSUK';
              if (isLockedDowngrade || newRank < oldRank) {
                if (hasMissingFieldsToEnrich(existing, rec, provObj, kabupaten)) {
                  dbManager.run(
                    `UPDATE master_jamaah SET
                      kloter = CASE WHEN kloter = '' THEN ? ELSE kloter END,
                      provinsi_code = CASE WHEN provinsi_code = 0 AND ? > 0 THEN ? ELSE provinsi_code END,
                      provinsi_label = CASE WHEN provinsi_label = '' THEN ? ELSE provinsi_label END,
                      kabupaten = CASE WHEN kabupaten = '' THEN ? ELSE kabupaten END,
                      updated_at = ?
                     WHERE nomor_porsi = ?`,
                    [rec.kloter || '', provObj ? provObj.code : 0, provObj ? provObj.code : 0, provObj ? provObj.label : '', kabupaten || '', now, porsi]
                  );
                  st.enriched++;
                }
                st.protectedDowngrade++;
                continue;
              }
            }

            let terimaSource = existing ? existing.terima_source : '';
            let terimaDate = existing ? existing.terima_date : '';
            const recPetugas = normalizePetugasName(rec.petugas || '');
            const recPerbClass = classifyPerbaikanStatus(
              rec.header_status !== undefined ? rec.header_status : '',
              rec.header_keterangan !== undefined ? rec.header_keterangan : ''
            );
            const hasEmbeddedEdit =
              recPetugas !== '' &&
              (recPerbClass === 'EDIT_PASPOR' || recPerbClass === 'TOLAK_PASPOR' || recPerbClass === 'TOLAK_VERIFIKASI');

            if (parsed.status_nusuk === 'TERIMA_NUSUK' && (!existing || existing.status_nusuk !== 'TERIMA_NUSUK')) {
              terimaDate = today;
              if (hasEmbeddedEdit || (existing && existing.status_perbaikan === 'EDIT_PASPOR')) terimaSource = 'PERBAIKAN';
              else if (existing && (existing.status_nusuk === 'GAGAL_CEK' || existing.retry_count > 0)) terimaSource = 'RETRY';
              else terimaSource = 'AWAL';
            }

            let nextPerbaikan = existing ? existing.status_perbaikan : 'NONE';
            if (hasEmbeddedEdit) {
              nextPerbaikan = recPerbClass;
            } else if (parsed.status_nusuk === 'TOLAK_NUSUK' && (!existing || nextPerbaikan === 'NONE' || nextPerbaikan === 'EDIT_PASPOR')) {
              nextPerbaikan = 'BELUM_DIBAGI';
            } else if (parsed.status_nusuk === 'TOLAK_VERIFIKASI') {
              nextPerbaikan = 'TOLAK_VERIFIKASI';
            }

            const nextPetugas = recPetugas || (existing ? existing.assigned_petugas : '');
            const nextRetry = (existing ? Number(existing.retry_count || 0) : 0) + (parsed.status_nusuk === 'GAGAL_CEK' ? 1 : 0);
            const nextLocked = parsed.status_nusuk === 'TERIMA_NUSUK' ? 1 : existing ? existing.is_locked_terima : 0;

            if (!existing) {
              dbManager.run(
                `INSERT INTO master_jamaah (
                  nomor_porsi, kloter, nama, nomor_paspor, provinsi_code, provinsi_label, kabupaten,
                  status_nusuk, status_perbaikan, assigned_petugas, last_error_code, last_keterangan, last_raw_status,
                  retry_count, is_locked_terima, terima_source, terima_date, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                  porsi, rec.kloter || '', rec.nama || '(Tanpa Nama)', rec.nomor_paspor || '',
                  provObj ? provObj.code : 0, provObj ? provObj.label : '', kabupaten,
                  parsed.status_nusuk, nextPerbaikan, nextPetugas, parsed.error_code || '', rec.keterangan || '', rec.status || '',
                  nextRetry, nextLocked, terimaSource, terimaDate, now, now
                ]
              );
              st.inserted++;
            } else {
              dbManager.run(
                `UPDATE master_jamaah SET
                  kloter = COALESCE(NULLIF(?, ''), kloter),
                  nama = COALESCE(NULLIF(?, ''), nama),
                  nomor_paspor = COALESCE(NULLIF(?, ''), nomor_paspor),
                  provinsi_code = CASE WHEN ? > 0 THEN ? ELSE provinsi_code END,
                  provinsi_label = COALESCE(NULLIF(?, ''), provinsi_label),
                  kabupaten = COALESCE(NULLIF(?, ''), kabupaten),
                  status_nusuk = ?, status_perbaikan = ?,
                  assigned_petugas = COALESCE(NULLIF(?, ''), assigned_petugas),
                  last_error_code = ?, last_keterangan = ?, last_raw_status = ?,
                  retry_count = ?, is_locked_terima = ?, terima_source = ?, terima_date = ?, updated_at = ?
                 WHERE nomor_porsi = ?`,
                [
                  rec.kloter || '', rec.nama || '', rec.nomor_paspor || '',
                  provObj ? provObj.code : 0, provObj ? provObj.code : 0, provObj ? provObj.label : '', kabupaten,
                  parsed.status_nusuk, nextPerbaikan, nextPetugas, parsed.error_code || '', rec.keterangan || '', rec.status || '',
                  nextRetry, nextLocked, terimaSource, terimaDate, now, porsi
                ]
              );
              st.updated++;
            }

            if (hasEmbeddedEdit) {
              dbManager.run('DELETE FROM perbaikan_logs WHERE nomor_porsi = ? AND tanggal_kerja = ?', [porsi, tanggalKerja]);
              dbManager.run(
                `INSERT INTO perbaikan_logs (nomor_porsi, petugas, provinsi_code, provinsi_label, kabupaten, status_hasil, keterangan, tanggal_kerja, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [porsi, recPetugas, provObj ? provObj.code : 0, provObj ? provObj.label : '', kabupaten, recPerbClass, rec.header_status || formatPerbaikanLabel(recPerbClass), tanggalKerja, now]
              );
            }

            dbManager.run(
              `INSERT INTO status_history (nomor_porsi, jalur, status_lama, status_baru, sumber, keterangan, aktor, vault_id, created_at)
               VALUES (?, 'NUSUK', ?, ?, ?, ?, 'Smart Import', ?, ?)`,
              [porsi, existing ? existing.status_nusuk : '', parsed.status_nusuk, terimaSource || 'HASIL_ROBOT', `${rec.status} — ${rec.keterangan}`.trim(), vaultId, now]
            );

            if (parsed.status_nusuk === 'TERIMA_NUSUK') st.terima++;
            else if (parsed.status_nusuk === 'TOLAK_NUSUK') st.tolak++;
            else if (parsed.status_nusuk === 'GAGAL_CEK') st.gagal++;
            else if (parsed.status_nusuk === 'TOLAK_VERIFIKASI') st.tolakVerifikasi++;

            // Sinkronisasi paket keluar (deteksi otomatis jika ada baris terpotong/hilang dari paket PC!)
            const mBatch = meta.originalFilename.match(/(BATCH-\d+)/i);
            const batchRef = (mBatch ? mBatch[1].toUpperCase() : '') || (existing ? existing.last_batch_id : '');
            if (batchRef) {
              dbManager.run(
                `UPDATE batch_items SET is_returned = 1, hasil_status = ?, returned_at = ?
                 WHERE batch_id = ? AND nomor_porsi = ?`,
                [parsed.status_nusuk, now, batchRef, porsi]
              );
              st.affectedBatches = st.affectedBatches || new Set();
              st.affectedBatches.add(batchRef);
            }
          }

          // Perbarui status rekonsiliasi paket keluar yang terpengaruh
          const batchReconciliation = [];
          if (st.affectedBatches) {
            for (const bId of st.affectedBatches) {
              const b = dbManager.get('SELECT * FROM batch_robot WHERE batch_id = ?', [bId]);
              if (!b) continue;
              const retRow = dbManager.get(
                'SELECT COUNT(*) AS cnt FROM batch_items WHERE batch_id = ? AND is_returned = 1',
                [bId]
              );
              const totalKembali = Number(retRow?.cnt || 0);
              const missing = Math.max(0, Number(b.total_keluar) - totalKembali);
              const statusBatch = missing === 0 ? 'CLOSED' : totalKembali > 0 ? 'PARTIAL' : 'OPEN';
              dbManager.run(
                `UPDATE batch_robot SET total_kembali = ?, status_batch = ?, updated_at = ? WHERE batch_id = ?`,
                [totalKembali, statusBatch, now, bId]
              );
              batchReconciliation.push({ batch_id: bId, total_keluar: Number(b.total_keluar), total_kembali: totalKembali, missing });
            }
            delete st.affectedBatches;
          }

          dbManager.run(
            `UPDATE import_vault SET inserted_rows = ?, updated_rows = ?, protected_rows = ? WHERE id = ?`,
            [st.inserted, st.updated, st.protectedDowngrade, vaultId]
          );
          results.push({
            scanId: item.scanId,
            filename: meta.originalFilename,
            targetRoute: route,
            ok: true,
            vaultId,
            batchReconciliation,
            summaryText: `Hasil Robot tersimpan: ${st.terima} Terima Nusuk, ${st.tolak} Tolak Nusuk, ${st.gagal} Gagal Cek, ${st.tolakVerifikasi} Tolak Verifikasi${st.heldAsMaster > 0 ? ` (+${st.heldAsMaster} data belum diproses ikut disimpan)` : ''}.`,
            stats: st
          });
        } else if (route === 'PERBAIKAN') {
          const autoSyncVerif = dbManager.getSetting('auto_sync_tolak_verifikasi', 'true') === 'true';
          const st = { editPaspor: 0, tolakPaspor: 0, tolakVerifikasi: 0, newlyInserted: 0, skipped: 0 };
          const petugasSet = new Set(JSON.parse(dbManager.getSetting('petugas_list', '[]')));

          for (const rec of records) {
            let porsi = sanitizeNomorPorsi(rec.nomor_porsi);
            if (!porsi) continue;
            if (/^\d{9}$/.test(porsi)) porsi = `0${porsi}`;

            const aksiStatus = rec.header_status !== undefined ? rec.header_status : rec.status;
            const aksiKet = rec.header_keterangan !== undefined ? rec.header_keterangan : rec.keterangan;
            const statusHasil = classifyPerbaikanStatus(aksiStatus, aksiKet);
            if (statusHasil === 'PROSES_PERBAIKAN') { st.skipped++; continue; }

            const existing = dbManager.get('SELECT * FROM master_jamaah WHERE nomor_porsi = ?', [porsi]);
            const { provObj, kabupaten } = resolveWilayahSmart(rec, existing, fallbackProvCode);
            const petugas = normalizePetugasName(rec.petugas || (existing ? existing.assigned_petugas : '') || 'Tim Perbaikan') || 'Tim Perbaikan';
            if (petugas !== 'Tim Perbaikan') petugasSet.add(petugas);
            const catatanHasil = aksiKet || aksiStatus || formatPerbaikanLabel(statusHasil);

            let nextNusuk = existing ? existing.status_nusuk : 'TOLAK_NUSUK';
            if (statusHasil === 'TOLAK_VERIFIKASI' && autoSyncVerif && (!existing || existing.is_locked_terima !== 1)) {
              nextNusuk = 'TOLAK_VERIFIKASI';
            }

            if (!existing) {
              dbManager.run(
                `INSERT INTO master_jamaah (
                  nomor_porsi, kloter, nama, nomor_paspor, provinsi_code, provinsi_label, kabupaten,
                  status_nusuk, status_perbaikan, assigned_petugas, assigned_date, perbaikan_date,
                  last_keterangan, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [porsi, rec.kloter || '', rec.nama || '(Tanpa Nama)', rec.nomor_paspor || '', provObj ? provObj.code : 0, provObj ? provObj.label : '', kabupaten, nextNusuk, statusHasil, petugas, tanggalKerja, tanggalKerja, catatanHasil, now, now]
              );
              st.newlyInserted++;
            } else {
              dbManager.run(
                `UPDATE master_jamaah SET
                  provinsi_code = CASE WHEN ? > 0 THEN ? ELSE provinsi_code END,
                  provinsi_label = COALESCE(NULLIF(?, ''), provinsi_label),
                  kabupaten = COALESCE(NULLIF(?, ''), kabupaten),
                  status_perbaikan = ?, status_nusuk = ?, assigned_petugas = ?, perbaikan_date = ?,
                  last_keterangan = CASE WHEN ? != '' THEN ? ELSE last_keterangan END, updated_at = ?
                 WHERE nomor_porsi = ?`,
                [provObj ? provObj.code : 0, provObj ? provObj.code : 0, provObj ? provObj.label : '', kabupaten, statusHasil, nextNusuk, petugas, tanggalKerja, catatanHasil, catatanHasil, now, porsi]
              );
            }

            dbManager.run('DELETE FROM perbaikan_logs WHERE nomor_porsi = ? AND tanggal_kerja = ?', [porsi, tanggalKerja]);
            dbManager.run(
              `INSERT INTO perbaikan_logs (nomor_porsi, petugas, provinsi_code, provinsi_label, kabupaten, status_hasil, keterangan, tanggal_kerja, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [porsi, petugas, provObj ? provObj.code : 0, provObj ? provObj.label : '', kabupaten, statusHasil, catatanHasil, tanggalKerja, now]
            );
            dbManager.run(
              `INSERT INTO status_history (nomor_porsi, jalur, status_lama, status_baru, sumber, keterangan, aktor, vault_id, created_at)
               VALUES (?, 'PERBAIKAN', ?, ?, 'IMPORT_PERBAIKAN', ?, ?, ?, ?)`,
              [porsi, existing ? existing.status_perbaikan : '', statusHasil, catatanHasil, petugas, vaultId, now]
            );

            if (statusHasil === 'EDIT_PASPOR') st.editPaspor++;
            else if (statusHasil === 'TOLAK_PASPOR') st.tolakPaspor++;
            else if (statusHasil === 'TOLAK_VERIFIKASI') st.tolakVerifikasi++;
          }

          dbManager.run(
            `INSERT OR REPLACE INTO app_meta (key, value) VALUES ('petugas_list', ?)`,
            [JSON.stringify(Array.from(petugasSet))]
          );
          dbManager.run(
            `UPDATE import_vault SET inserted_rows = ?, updated_rows = ?, skipped_rows = ? WHERE id = ?`,
            [st.newlyInserted, st.editPaspor + st.tolakPaspor + st.tolakVerifikasi, st.skipped, vaultId]
          );
          results.push({
            scanId: item.scanId,
            filename: meta.originalFilename,
            targetRoute: route,
            ok: true,
            vaultId,
            summaryText: `Laporan Perbaikan: ${st.editPaspor} Edit Paspor, ${st.tolakPaspor} Tolak Paspor (Kanwil), ${st.tolakVerifikasi} Tolak Verifikasi.`,
            stats: st
          });
        }

        dbManager.run('COMMIT');
        } catch (fileErr) {
          try { dbManager.run('ROLLBACK'); } catch { /* ignore */ }
          results.push({
            scanId: item.scanId,
            filename: meta.originalFilename,
            targetRoute: route,
            ok: false,
            error: `Gagal memproses file ini: ${fileErr.message}`
          });
        }

        if (fs.existsSync(meta.stagedPath)) fs.unlinkSync(meta.stagedPath);
        pendingScans.delete(item.scanId);
      }

      dbManager.save();
      res.json({ ok: true, results });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}

module.exports = { registerSmartImportRoutes, STATUS_RANK, getStatusRank };
