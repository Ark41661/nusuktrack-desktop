/**
 * Express API Server untuk NusukTrack Desktop
 * Jalan embedded di PC Host (port 8484) sehingga PC Client (Koordinator Tim Perbaikan)
 * di jaringan LAN kantor bisa langsung terhubung secara real-time,
 * sekaligus menyediakan endpoint Local Update Feed LAN untuk auto-update offline.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const multer = require('multer');

const {
  PROVINCES,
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
const {
  readExcelFile,
  buildPraRobotWorkbook,
  buildRekapProvinsiWorkbook,
  buildLaporanHarianPerbaikanWorkbook,
  buildKanwilTolakPasporWorkbook,
  buildPrecheckErrorWorkbook,
  buildFilteredJamaahWorkbook,
  buildFairAssignWorkbook
} = require('./excelService');
const { registerSmartImportRoutes } = require('./smartImport');

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function getLocalLanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

function formatPerbaikanLabel(code) {
  if (code === 'EDIT_PASPOR') return 'Edit Paspor / Perbaikan';
  if (code === 'TOLAK_PASPOR') return 'Tolak Paspor (Upload Ulang Kanwil)';
  if (code === 'TOLAK_VERIFIKASI') return 'Tolak Verifikasi';
  if (code === 'PROSES_PERBAIKAN') return 'Proses Perbaikan';
  return 'Belum Dibagi';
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

  // Jika kolom Provinsi ternyata diisi nama Kabupaten/Kota (misal "JAKARTA UTARA"),
  // petakan provinsinya dari nama tersebut dan jadikan sebagai Kabupaten bila kabupaten kosong.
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

function createServerApp(dbManager, options = {}) {
  const app = express();
  const appVersion = options.appVersion || '1.0.0';
  const updatesDir = path.join(dbManager.dataDir, 'lan-updates');
  fs.mkdirSync(updatesDir, { recursive: true });

  app.use(cors());
  app.use(express.json({ limit: '50mb' }));

  // Temporary upload folder
  const uploadTmpDir = path.join(dbManager.dataDir, 'tmp-uploads');
  fs.mkdirSync(uploadTmpDir, { recursive: true });
  const upload = multer({ dest: uploadTmpDir });

  // Serve folder LAN updates (untuk Auto-Update offline dari Host ke Client)
  app.use('/updates', express.static(updatesDir));

  // ==================== HEALTH & SYSTEM INFO ====================
  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      app: 'NusukTrack Desktop',
      version: appVersion,
      lanIps: getLocalLanIps(),
      timestamp: new Date().toISOString()
    });
  });

  app.get('/api/provinces', (req, res) => {
    res.json({ provinces: PROVINCES });
  });

  // ==================== DASHBOARD & REKAP 34 PROVINSI ====================
  app.get('/api/dashboard/summary', (req, res) => {
    try {
      const summary = dbManager.getProvincesSummary();
      const errorCodes = dbManager.all(`
        SELECT last_error_code AS code, COUNT(*) AS total
        FROM master_jamaah
        WHERE status_nusuk IN ('TOLAK_NUSUK', 'GAGAL_CEK') AND last_error_code != ''
        GROUP BY last_error_code
        ORDER BY total DESC
        LIMIT 8
      `);
      const openBatches = dbManager.get(
        `SELECT COUNT(*) AS cnt FROM batch_robot WHERE status_batch != 'CLOSED'`
      );
      const settings = dbManager.getAllSettings();
      res.json({
        ...summary,
        errorCodes,
        openBatches: Number(openBatches?.cnt || 0),
        cutoffTime: settings.siskohat_cutoff_time || '08:05',
        lastBackupAt: settings.last_backup_at || null
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/dashboard/province/:code/kabupaten', (req, res) => {
    try {
      const code = Number(req.params.code);
      const rows = dbManager.all(
        `
        SELECT
          COALESCE(NULLIF(kabupaten, ''), '(Belum Diisi)') AS kabupaten,
          COUNT(*) AS total_master,
          SUM(CASE WHEN status_nusuk IN ('TOLAK_VERIFIKASI','TERIMA_NUSUK','TOLAK_NUSUK','GAGAL_CEK') THEN 1 ELSE 0 END) AS data_masuk,
          SUM(CASE WHEN status_nusuk = 'TOLAK_VERIFIKASI' THEN 1 ELSE 0 END) AS tolak_verifikasi,
          SUM(CASE WHEN status_nusuk = 'TERIMA_NUSUK' THEN 1 ELSE 0 END) AS terima_nusuk,
          SUM(CASE WHEN status_nusuk = 'TOLAK_NUSUK' THEN 1 ELSE 0 END) AS tolak_nusuk,
          SUM(CASE WHEN status_nusuk = 'GAGAL_CEK' THEN 1 ELSE 0 END) AS gagal_cek,
          SUM(CASE WHEN status_nusuk = 'BELUM_PROSES' THEN 1 ELSE 0 END) AS belum_proses
        FROM master_jamaah
        WHERE provinsi_code = ?
        GROUP BY kabupaten
        ORDER BY total_master DESC
      `,
        [code]
      );
      res.json({ province: getProvinceByCode(code), rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Export Rekap 34 Provinsi (Persis template resmi)
  app.get('/api/reports/rekap-provinsi/export', async (req, res) => {
    try {
      const cutoffTime = req.query.cutoff || dbManager.getSetting('siskohat_cutoff_time', '08:05');
      const reportDate = req.query.date || new Date().toISOString().slice(0, 10);
      const summary = dbManager.getProvincesSummary();

      const kabupatenRows = dbManager.all(`
        SELECT
          provinsi_label,
          COALESCE(NULLIF(kabupaten, ''), '(Belum Diisi)') AS kabupaten,
          COUNT(*) AS total_master,
          SUM(CASE WHEN status_nusuk IN ('TOLAK_VERIFIKASI','TERIMA_NUSUK','TOLAK_NUSUK','GAGAL_CEK') THEN 1 ELSE 0 END) AS data_masuk,
          SUM(CASE WHEN status_nusuk = 'TOLAK_VERIFIKASI' THEN 1 ELSE 0 END) AS tolak_verifikasi,
          SUM(CASE WHEN status_nusuk = 'TERIMA_NUSUK' THEN 1 ELSE 0 END) AS terima_nusuk,
          SUM(CASE WHEN status_nusuk = 'TOLAK_NUSUK' THEN 1 ELSE 0 END) AS tolak_nusuk,
          SUM(CASE WHEN status_nusuk = 'GAGAL_CEK' THEN 1 ELSE 0 END) AS gagal_cek,
          SUM(CASE WHEN status_nusuk = 'BELUM_PROSES' THEN 1 ELSE 0 END) AS belum_proses
        FROM master_jamaah
        GROUP BY provinsi_code, kabupaten
        ORDER BY provinsi_code ASC, total_master DESC
      `);

      const deltaRows = dbManager.all(
        `
        SELECT terima_date, nomor_porsi, nama, provinsi_label, kabupaten, terima_source, last_keterangan
        FROM master_jamaah
        WHERE status_nusuk = 'TERIMA_NUSUK' AND terima_date = ?
        ORDER BY updated_at DESC
      `,
        [reportDate]
      );

      const wb = await buildRekapProvinsiWorkbook({
        provincesRows: summary.rows,
        kabupatenRows,
        deltaRows,
        reportDate,
        cutoffTime
      });

      const filename = `REKAPITULASI_TRIAL_NUSUK_${reportDate}_${cutoffTime.replace(':', '')}.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Export Data Jamaah Terfilter per Provinsi / Kabupaten / Status
  app.get('/api/reports/export-filtered', async (req, res) => {
    try {
      const provCode = req.query.provinsi_code ? Number(req.query.provinsi_code) : 0;
      const kabupatenRaw = String(req.query.kabupaten || '').trim();
      const statusNusuk = String(req.query.status_nusuk || 'ALL').trim();

      const conds = [];
      const params = [];
      if (provCode > 0) {
        conds.push('provinsi_code = ?');
        params.push(provCode);
      }
      if (kabupatenRaw) {
        const kabs = kabupatenRaw.split(',').map((s) => s.trim()).filter(Boolean);
        if (kabs.length === 1) {
          conds.push('kabupaten = ?');
          params.push(kabs[0]);
        } else if (kabs.length > 1) {
          conds.push(`kabupaten IN (${kabs.map(() => '?').join(',')})`);
          params.push(...kabs);
        }
      }
      if (statusNusuk && statusNusuk !== 'ALL') {
        conds.push('status_nusuk = ?');
        params.push(statusNusuk);
      }

      const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      const rows = dbManager.all(
        `SELECT * FROM master_jamaah ${whereSql} ORDER BY provinsi_code ASC, kabupaten ASC, nomor_porsi ASC`,
        params
      );

      if (rows.length === 0) {
        return res.status(404).json({ error: 'Tidak ada data jamaah untuk filter wilayah/status tersebut.' });
      }

      const provObj = provCode > 0 ? getProvinceByCode(provCode) : null;
      const regionTag = kabupatenRaw
        ? kabupatenRaw.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 28)
        : provObj
        ? provObj.label.replace(/[^a-zA-Z0-9]/g, '_')
        : 'NASIONAL';
      const title = `DATA JAMAAH ${provObj ? provObj.label : 'NASIONAL'}${kabupatenRaw ? ' — ' + kabupatenRaw : ''} (${statusNusuk})`;
      const wb = await buildFilteredJamaahWorkbook({ title, rows });
      const fname = `DATA_${regionTag}_${statusNusuk}_${rows.length}data.xlsx`;

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ==================== MODUL PRA-ROBOT ====================
  // 1. Import Master SISKOHAT + Pre-Check 10 digit & Auto-Deduplikasi
  app.post('/api/pra-robot/import-siskohat', upload.single('file'), async (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'File Excel wajib diunggah.' });

    try {
      const fallbackProvCode = req.body.provinsi_code ? Number(req.body.provinsi_code) : null;
      const allowDuplicateFile = req.body.allow_duplicate_file === 'true';
      const aktor = req.body.aktor || 'Admin Laporan';

      const fileHash = sha256File(file.path);
      const existingVault = dbManager.get('SELECT * FROM import_vault WHERE file_hash = ?', [fileHash]);
      if (existingVault && !allowDuplicateFile) {
        fs.unlinkSync(file.path);
        return res.status(409).json({
          error: `File ini sudah pernah di-import pada ${existingVault.imported_at} (${existingVault.original_filename}).`,
          duplicateFile: true,
          existingVault
        });
      }

      const isCsv = file.originalname.toLowerCase().endsWith('.csv');
      const { records, headers } = await readExcelFile(file.path, isCsv);

      // Guard Anti Salah Upload File di Pra-Robot
      const detectedType = detectExcelFileType(headers, records);
      if (detectedType.type === 'LAPORAN_PERBAIKAN') {
        fs.unlinkSync(file.path);
        return res.status(422).json({
          wrongFileType: true,
          detectedType: detectedType.type,
          suggestedMenu: 'perbaikan',
          error: `Salah menu upload! "${file.originalname}" terdeteksi sebagai file Laporan Tim Perbaikan (${detectedType.reason}). Silakan upload di menu "4. Tim Perbaikan" agar data tidak tercampur.`
        });
      }
      if (detectedType.type === 'HASIL_ROBOT') {
        fs.unlinkSync(file.path);
        return res.status(422).json({
          wrongFileType: true,
          detectedType: detectedType.type,
          suggestedMenu: 'pascarobot',
          error: `Salah menu upload! "${file.originalname}" sudah berisi hasil robot (${detectedType.reason}). Silakan upload di menu "3. Pasca-Robot".`
        });
      }

      const now = new Date().toISOString();
      const storedFilename = `${now.slice(0, 10)}_SISKOHAT_${Date.now()}_${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const storedPath = path.join(dbManager.vaultDir, storedFilename);
      fs.copyFileSync(file.path, storedPath);
      fs.unlinkSync(file.path);

      // Insert vault record dulu
      const effectiveHash = existingVault ? `${fileHash}_${Date.now()}` : fileHash;
      dbManager.run(
        `INSERT INTO import_vault (file_hash, original_filename, stored_filename, stored_path, tipe_import, total_rows, aktor, imported_at)
         VALUES (?, ?, ?, ?, 'SISKOHAT', ?, ?, ?)`,
        [effectiveHash, file.originalname, storedFilename, storedPath, records.length, aktor, now]
      );
      const vaultRow = dbManager.get('SELECT id FROM import_vault WHERE file_hash = ?', [effectiveHash]);
      const vaultId = vaultRow.id;

      let inserted = 0;
      let duplicateSkipped = 0;
      let formatErrors = 0;
      let autoFixed9Digit = 0;
      const seenInFile = new Set();

      for (const rec of records) {
        const check = validatePreCheck(rec);
        const provObj =
          resolveProvinceFromName(rec.provinsi) ||
          resolveProvinceFromKabupaten(rec.kabupaten, fallbackProvCode) ||
          (fallbackProvCode ? getProvinceByCode(fallbackProvCode) : null);

        if (!check.valid) {
          formatErrors++;
          dbManager.run(
            `INSERT INTO precheck_errors (vault_id, row_index, raw_porsi, nama, nomor_paspor, kabupaten, provinsi_label, alasan, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              vaultId,
              rec.rowIndex,
              rec.nomor_porsi,
              rec.nama,
              rec.nomor_paspor,
              rec.kabupaten,
              provObj ? provObj.label : '',
              check.errors.join('; '),
              now
            ]
          );
          continue;
        }

        if (check.autoPaddedZero) {
          autoFixed9Digit++;
        }

        const porsi = check.nomor_porsi;
        if (seenInFile.has(porsi)) {
          duplicateSkipped++;
          continue;
        }
        seenInFile.add(porsi);

        const existing = dbManager.get('SELECT nomor_porsi FROM master_jamaah WHERE nomor_porsi = ?', [porsi]);
        if (existing) {
          duplicateSkipped++;
          continue;
        }

        dbManager.run(
          `INSERT INTO master_jamaah (
            nomor_porsi, kloter, nama, nomor_paspor, provinsi_code, provinsi_label, kabupaten,
            status_nusuk, status_perbaikan, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'BELUM_PROSES', 'NONE', ?, ?)`,
          [
            porsi,
            rec.kloter || '',
            rec.nama,
            rec.nomor_paspor,
            provObj ? provObj.code : 0,
            provObj ? provObj.label : '',
            rec.kabupaten || '',
            now,
            now
          ]
        );

        dbManager.run(
          `INSERT INTO status_history (nomor_porsi, jalur, status_lama, status_baru, sumber, keterangan, aktor, vault_id, created_at)
           VALUES (?, 'NUSUK', '', 'BELUM_PROSES', 'IMPORT_SISKOHAT', ?, ?, ?, ?)`,
          [
            porsi,
            check.autoPaddedZero
              ? `Import file ${file.originalname} (Auto-fix 9→10 digit: 0+${rec.nomor_porsi})`
              : `Import file ${file.originalname}`,
            aktor,
            vaultId,
            now
          ]
        );
        inserted++;
      }

      dbManager.run(
        `UPDATE import_vault SET inserted_rows = ?, skipped_rows = ?, error_rows = ? WHERE id = ?`,
        [inserted, duplicateSkipped, formatErrors, vaultId]
      );
      dbManager.save();

      res.json({
        ok: true,
        vaultId,
        filename: file.originalname,
        totalRows: records.length,
        inserted,
        duplicateSkipped,
        formatErrors,
        autoFixed9Digit
      });
    } catch (err) {
      if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path);
      res.status(500).json({ error: err.message });
    }
  });

  // Export langsung hasil konversi SISKOHAT mentah (vaultId) menjadi Excel format Pra-Robot siap jalan
  app.get('/api/pra-robot/import-vault/:vaultId/export-pra-robot', async (req, res) => {
    try {
      const vaultId = Number(req.params.vaultId);
      const vault = dbManager.get('SELECT * FROM import_vault WHERE id = ?', [vaultId]);
      if (!vault) return res.status(404).json({ error: 'Riwayat import tidak ditemukan.' });

      const rows = dbManager.all(
        `
        SELECT m.*
        FROM status_history sh
        JOIN master_jamaah m ON m.nomor_porsi = sh.nomor_porsi
        WHERE sh.vault_id = ? AND sh.sumber = 'IMPORT_SISKOHAT'
        ORDER BY sh.id ASC
      `,
        [vaultId]
      );

      if (rows.length === 0) {
        return res.status(404).json({ error: 'Tidak ada data baru pada file import tersebut.' });
      }

      const wb = await buildPraRobotWorkbook(rows);
      const baseName = vault.original_filename.replace(/\.(xlsx|xls|csv)$/i, '');
      const fname = `PRA_ROBOT_${baseName}_${rows.length}data.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Lihat & Export daftar Pre-Check Error
  app.get('/api/pra-robot/precheck-errors', (req, res) => {
    const rows = dbManager.all('SELECT * FROM precheck_errors ORDER BY id DESC LIMIT 200');
    res.json({ rows });
  });

  app.get('/api/pra-robot/precheck-errors/export', async (req, res) => {
    try {
      const vaultId = req.query.vault_id ? Number(req.query.vault_id) : null;
      const rows = vaultId
        ? dbManager.all('SELECT * FROM precheck_errors WHERE vault_id = ? ORDER BY row_index ASC', [vaultId])
        : dbManager.all('SELECT * FROM precheck_errors ORDER BY id DESC LIMIT 5000');
      const wb = await buildPrecheckErrorWorkbook(rows);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="ERROR_FORMAT_PRECHECK.xlsx"');
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Hitung antrean tersedia untuk Batch Splitter
  app.get('/api/pra-robot/queue-stats', (req, res) => {
    const provCode = req.query.provinsi_code ? Number(req.query.provinsi_code) : 0;
    const kab = req.query.kabupaten ? String(req.query.kabupaten).trim() : '';

    const whereExtra = [];
    const params = [];
    if (provCode > 0) {
      whereExtra.push('provinsi_code = ?');
      params.push(provCode);
    }
    if (kab) {
      whereExtra.push('kabupaten = ?');
      params.push(kab);
    }
    const extraSql = whereExtra.length ? ` AND ${whereExtra.join(' AND ')}` : '';

    const baru = dbManager.get(
      `SELECT COUNT(*) AS cnt FROM master_jamaah WHERE status_nusuk = 'BELUM_PROSES'${extraSql}`,
      params
    );
    const retry = dbManager.get(
      `SELECT COUNT(*) AS cnt FROM master_jamaah WHERE status_nusuk = 'GAGAL_CEK'${extraSql}`,
      params
    );
    const editUlang = dbManager.get(
      `SELECT COUNT(*) AS cnt FROM master_jamaah WHERE status_perbaikan = 'EDIT_PASPOR' AND status_nusuk != 'TERIMA_NUSUK'${extraSql}`,
      params
    );

    const kabupatenList = dbManager.all(
      provCode > 0
        ? `SELECT DISTINCT kabupaten FROM master_jamaah WHERE provinsi_code = ? AND kabupaten != '' ORDER BY kabupaten ASC`
        : `SELECT DISTINCT kabupaten FROM master_jamaah WHERE kabupaten != '' ORDER BY kabupaten ASC`,
      provCode > 0 ? [provCode] : []
    );

    res.json({
      baru: Number(baru?.cnt || 0),
      retry: Number(retry?.cnt || 0),
      edit_ulang: Number(editUlang?.cnt || 0),
      kabupatenList: kabupatenList.map((k) => k.kabupaten)
    });
  });

  // Generate Batch & Export Excel Pra-Robot (kunci data agar tidak bentrok antar PC)
  app.post('/api/pra-robot/create-batch', async (req, res) => {
    try {
      const {
        jenis_batch = 'BARU', // BARU | RETRY | EDIT_ULANG
        provinsi_code = 0,
        kabupaten = '',
        limit = 3000,
        label_pc = 'PC-ROBOT-01',
        aktor = 'Admin Laporan'
      } = req.body || {};

      const conds = [];
      const params = [];

      if (jenis_batch === 'BARU') {
        conds.push(`status_nusuk = 'BELUM_PROSES'`);
      } else if (jenis_batch === 'RETRY') {
        conds.push(`status_nusuk = 'GAGAL_CEK'`);
      } else if (jenis_batch === 'EDIT_ULANG') {
        conds.push(`status_perbaikan = 'EDIT_PASPOR' AND status_nusuk != 'TERIMA_NUSUK'`);
      } else {
        return res.status(400).json({ error: 'Jenis batch tidak dikenal.' });
      }

      if (Number(provinsi_code) > 0) {
        conds.push('provinsi_code = ?');
        params.push(Number(provinsi_code));
      }
      if (kabupaten) {
        conds.push('kabupaten = ?');
        params.push(kabupaten);
      }

      const maxLimit = Math.max(1, Math.min(Number(limit) || 3000, 10000));
      const rows = dbManager.all(
        `SELECT * FROM master_jamaah WHERE ${conds.join(' AND ')} ORDER BY provinsi_code ASC, kabupaten ASC, nomor_porsi ASC LIMIT ?`,
        [...params, maxLimit]
      );

      if (rows.length === 0) {
        return res.status(404).json({ error: 'Tidak ada data tersedia untuk filter batch tersebut.' });
      }

      const countRow = dbManager.get('SELECT COUNT(*) AS cnt FROM batch_robot');
      const seq = Number(countRow?.cnt || 0) + 1;
      const batchId = `BATCH-${String(seq).padStart(3, '0')}`;
      const now = new Date().toISOString();
      const provObj = Number(provinsi_code) > 0 ? getProvinceByCode(provinsi_code) : null;
      const regionTag = kabupaten
        ? kabupaten.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 18)
        : provObj
        ? provObj.label.replace(/[^a-zA-Z0-9]/g, '')
        : 'NASIONAL';
      const exportFilename = `${batchId}_${jenis_batch}_${regionTag}_${label_pc.replace(/[^a-zA-Z0-9-_]/g, '')}_${rows.length}data.xlsx`;

      dbManager.run(
        `INSERT INTO batch_robot (batch_id, jenis_batch, provinsi_code, kabupaten_filter, label_pc, export_filename, total_keluar, total_kembali, status_batch, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'OPEN', ?, ?)`,
        [batchId, jenis_batch, Number(provinsi_code) || 0, kabupaten || '', label_pc, exportFilename, rows.length, now, now]
      );

      for (const r of rows) {
        dbManager.run(
          `INSERT OR REPLACE INTO batch_items (batch_id, nomor_porsi, is_returned, hasil_status) VALUES (?, ?, 0, '')`,
          [batchId, r.nomor_porsi]
        );
        // Tandai sedang proses robot jika sebelumnya BELUM_PROSES
        const nextStatus = r.status_nusuk === 'BELUM_PROSES' ? 'PROSES_ROBOT' : r.status_nusuk;
        dbManager.run(
          `UPDATE master_jamaah SET status_nusuk = ?, last_batch_id = ?, updated_at = ? WHERE nomor_porsi = ?`,
          [nextStatus, batchId, now, r.nomor_porsi]
        );
        dbManager.run(
          `INSERT INTO status_history (nomor_porsi, jalur, status_lama, status_baru, sumber, keterangan, aktor, created_at)
           VALUES (?, 'NUSUK', ?, ?, ?, ?, ?, ?)`,
          [r.nomor_porsi, r.status_nusuk, nextStatus, `BATCH_${jenis_batch}`, `Keluar di ${batchId} (${label_pc})`, aktor, now]
        );
      }

      dbManager.save();

      res.json({
        ok: true,
        batch_id: batchId,
        export_filename: exportFilename,
        total_keluar: rows.length
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Download file Excel untuk Batch tertentu
  app.get('/api/pra-robot/batches/:batchId/download', async (req, res) => {
    try {
      const { batchId } = req.params;
      const onlyMissing = req.query.missing === 'true';
      const batch = dbManager.get('SELECT * FROM batch_robot WHERE batch_id = ?', [batchId]);
      if (!batch) return res.status(404).json({ error: 'Batch tidak ditemukan.' });

      const rows = dbManager.all(
        `
        SELECT m.*
        FROM batch_items bi
        JOIN master_jamaah m ON m.nomor_porsi = bi.nomor_porsi
        WHERE bi.batch_id = ? ${onlyMissing ? 'AND bi.is_returned = 0' : ''}
        ORDER BY bi.id ASC
      `,
        [batchId]
      );

      const wb = await buildPraRobotWorkbook(rows);
      const fname = onlyMissing
        ? `SUSULAN_HILANG_${batchId}_${rows.length}data.xlsx`
        : batch.export_filename || `${batchId}.xlsx`;

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/pra-robot/batches', (req, res) => {
    const batches = dbManager.all('SELECT * FROM batch_robot ORDER BY created_at DESC LIMIT 100');
    res.json({ batches });
  });

  // ==================== MODUL PASCA-ROBOT (IMPORT MASSAL & REKONSILIASI) ====================
  app.post('/api/pasca-robot/import', upload.array('files', 500), async (req, res) => {
    const files = req.files || [];
    if (files.length === 0) return res.status(400).json({ error: 'Minimal 1 file Excel hasil robot wajib diunggah.' });

    const fallbackProvCode = req.body.provinsi_code ? Number(req.body.provinsi_code) : null;
    const targetBatchId = req.body.batch_id ? String(req.body.batch_id).trim() : '';
    const allowDuplicateFile = req.body.allow_duplicate_file === 'true';
    const aktor = req.body.aktor || 'Admin Laporan';

    const resultsPerFile = [];
    const aggregate = {
      filesProcessed: 0,
      filesRejectedDuplicate: 0,
      totalRows: 0,
      terima: 0,
      tolak: 0,
      gagal: 0,
      tolakVerifikasi: 0,
      unknown: 0,
      protectedFinalTerima: 0,
      newlyInserted: 0,
      updated: 0,
      affectedBatches: new Set()
    };

    try {
      for (const file of files) {
        const isCsv = file.originalname.toLowerCase().endsWith('.csv');
        const { records, headers } = await readExcelFile(file.path, isCsv);

        // Guard Anti Salah Upload File di Pasca-Robot (dicek sebelum hash agar langsung memberi tahu salah menu!)
        const detectedType = detectExcelFileType(headers, records);
        if (detectedType.type === 'LAPORAN_PERBAIKAN') {
          fs.unlinkSync(file.path);
          resultsPerFile.push({
            filename: file.originalname,
            rejected: true,
            wrongFileType: true,
            suggestedMenu: 'perbaikan',
            reason: `Salah menu! Ini file Laporan Tim Perbaikan (${detectedType.reason}). Upload di menu "4. Tim Perbaikan".`
          });
          continue;
        }
        if (detectedType.type === 'SISKOHAT_RAW' || detectedType.type === 'PRA_ROBOT_EMPTY') {
          fs.unlinkSync(file.path);
          resultsPerFile.push({
            filename: file.originalname,
            rejected: true,
            wrongFileType: true,
            suggestedMenu: 'prarobot',
            reason: `Salah menu! File ini belum memiliki hasil robot (${detectedType.reason}). Upload di menu "2. Pra-Robot".`
          });
          continue;
        }

        const fileHash = sha256File(file.path);
        const existingVault = dbManager.get('SELECT * FROM import_vault WHERE file_hash = ?', [fileHash]);
        const prevWasEmptyImport =
          existingVault &&
          Number(existingVault.inserted_rows || 0) === 0 &&
          Number(existingVault.updated_rows || 0) === 0;
        if (existingVault && !allowDuplicateFile && !prevWasEmptyImport) {
          fs.unlinkSync(file.path);
          aggregate.filesRejectedDuplicate++;
          resultsPerFile.push({
            filename: file.originalname,
            rejected: true,
            reason: `File persis sama sudah pernah di-import pada ${existingVault.imported_at}`
          });
          continue;
        }

        const now = new Date().toISOString();
        const today = now.slice(0, 10);

        // Deteksi batch_id dari nama file jika tidak dipilih manual
        let detectedBatchId = targetBatchId;
        if (!detectedBatchId) {
          const m = file.originalname.match(/(BATCH-\d+)/i);
          if (m) detectedBatchId = m[1].toUpperCase();
        }

        const storedFilename = `${today}_HASILROBOT_${Date.now()}_${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const storedPath = path.join(dbManager.vaultDir, storedFilename);
        fs.copyFileSync(file.path, storedPath);
        fs.unlinkSync(file.path);

        const effectiveHash = existingVault ? `${fileHash}_${Date.now()}` : fileHash;
        dbManager.run(
          `INSERT INTO import_vault (file_hash, original_filename, stored_filename, stored_path, tipe_import, batch_id, total_rows, aktor, imported_at)
           VALUES (?, ?, ?, ?, 'HASIL_ROBOT', ?, ?, ?, ?)`,
          [effectiveHash, file.originalname, storedFilename, storedPath, detectedBatchId, records.length, aktor, now]
        );
        const vaultId = dbManager.get('SELECT id FROM import_vault WHERE file_hash = ?', [effectiveHash]).id;

        const fileStats = {
          filename: file.originalname,
          vaultId,
          batchId: detectedBatchId,
          totalRows: records.length,
          terima: 0,
          tolak: 0,
          gagal: 0,
          tolakVerifikasi: 0,
          unknown: 0,
          protectedFinalTerima: 0,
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

          if (parsed.status_nusuk === 'UNKNOWN') {
            // Baris belum sempat dijalankan robot -> tetap simpan ke Data Master jika belum ada!
            if (!existing && /^\d{10}$/.test(porsi)) {
              dbManager.run(
                `INSERT INTO master_jamaah (
                  nomor_porsi, kloter, nama, nomor_paspor, provinsi_code, provinsi_label, kabupaten,
                  status_nusuk, status_perbaikan, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'BELUM_PROSES', 'NONE', ?, ?)`,
                [porsi, rec.kloter || '', rec.nama || '(Tanpa Nama)', rec.nomor_paspor || '', provObj ? provObj.code : 0, provObj ? provObj.label : '', kabupaten, now, now]
              );
              fileStats.inserted++;
              aggregate.newlyInserted++;
            }
            fileStats.unknown++;
            aggregate.unknown++;
            continue;
          }

          // Proteksi status final TERIMA_NUSUK (anti timpa mundur!)
          if (existing && existing.is_locked_terima === 1 && parsed.status_nusuk !== 'TERIMA_NUSUK') {
            fileStats.protectedFinalTerima++;
            aggregate.protectedFinalTerima++;
            dbManager.run(
              `INSERT INTO status_history (nomor_porsi, jalur, status_lama, status_baru, sumber, keterangan, aktor, vault_id, created_at)
               VALUES (?, 'PROTEKSI', 'TERIMA_NUSUK', 'TERIMA_NUSUK', 'DILINDUNGI', ?, ?, ?, ?)`,
              [porsi, `Dicegah timpa mundur ke ${parsed.status_nusuk} dari ${file.originalname}`, aktor, vaultId, now]
            );
            continue;
          }

          // Hitung sumber perubahan jika masuk TERIMA_NUSUK
          let terimaSource = existing ? existing.terima_source : '';
          let terimaDate = existing ? existing.terima_date : '';
          if (parsed.status_nusuk === 'TERIMA_NUSUK' && (!existing || existing.status_nusuk !== 'TERIMA_NUSUK')) {
            terimaDate = today;
            if (existing && existing.status_perbaikan === 'EDIT_PASPOR') {
              terimaSource = 'PERBAIKAN';
            } else if (existing && (existing.status_nusuk === 'GAGAL_CEK' || existing.retry_count > 0)) {
              terimaSource = 'RETRY';
            } else {
              terimaSource = 'AWAL';
            }
          }

          // Status perbaikan otomatis menjadi BELUM_DIBAGI bila baru masuk TOLAK_NUSUK
          let nextPerbaikan = existing ? existing.status_perbaikan : 'NONE';
          if (parsed.status_nusuk === 'TOLAK_NUSUK') {
            if (!existing || nextPerbaikan === 'NONE' || nextPerbaikan === 'EDIT_PASPOR') {
              nextPerbaikan = 'BELUM_DIBAGI';
            }
          } else if (parsed.status_nusuk === 'TOLAK_VERIFIKASI') {
            nextPerbaikan = 'TOLAK_VERIFIKASI';
          }

          const nextRetryCount =
            (existing ? Number(existing.retry_count || 0) : 0) + (parsed.status_nusuk === 'GAGAL_CEK' ? 1 : 0);
          const nextLocked = parsed.status_nusuk === 'TERIMA_NUSUK' ? 1 : existing ? existing.is_locked_terima : 0;

          if (!existing) {
            dbManager.run(
              `INSERT INTO master_jamaah (
                nomor_porsi, kloter, nama, nomor_paspor, provinsi_code, provinsi_label, kabupaten,
                status_nusuk, status_perbaikan, last_error_code, last_keterangan, last_raw_status,
                retry_count, is_locked_terima, terima_source, terima_date, last_batch_id, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                porsi,
                rec.kloter || '',
                rec.nama || '(Tanpa Nama)',
                rec.nomor_paspor || '',
                provObj ? provObj.code : 0,
                provObj ? provObj.label : '',
                rec.kabupaten || '',
                parsed.status_nusuk,
                nextPerbaikan,
                parsed.error_code || '',
                rec.keterangan || '',
                rec.status || '',
                nextRetryCount,
                nextLocked,
                terimaSource,
                terimaDate,
                detectedBatchId,
                now,
                now
              ]
            );
            fileStats.inserted++;
            aggregate.newlyInserted++;
          } else {
            dbManager.run(
              `UPDATE master_jamaah SET
                kloter = COALESCE(NULLIF(?, ''), kloter),
                nama = COALESCE(NULLIF(?, ''), nama),
                nomor_paspor = COALESCE(NULLIF(?, ''), nomor_paspor),
                provinsi_code = CASE WHEN ? > 0 THEN ? ELSE provinsi_code END,
                provinsi_label = COALESCE(NULLIF(?, ''), provinsi_label),
                kabupaten = COALESCE(NULLIF(?, ''), kabupaten),
                status_nusuk = ?,
                status_perbaikan = ?,
                last_error_code = ?,
                last_keterangan = ?,
                last_raw_status = ?,
                retry_count = ?,
                is_locked_terima = ?,
                terima_source = ?,
                terima_date = ?,
                updated_at = ?
               WHERE nomor_porsi = ?`,
              [
                rec.kloter || '',
                rec.nama || '',
                rec.nomor_paspor || '',
                provObj ? provObj.code : 0,
                provObj ? provObj.code : 0,
                provObj ? provObj.label : '',
                rec.kabupaten || '',
                parsed.status_nusuk,
                nextPerbaikan,
                parsed.error_code || '',
                rec.keterangan || '',
                rec.status || '',
                nextRetryCount,
                nextLocked,
                terimaSource,
                terimaDate,
                now,
                porsi
              ]
            );
            fileStats.updated++;
            aggregate.updated++;
          }

          // Catat status_history
          dbManager.run(
            `INSERT INTO status_history (nomor_porsi, jalur, status_lama, status_baru, sumber, keterangan, aktor, vault_id, created_at)
             VALUES (?, 'NUSUK', ?, ?, ?, ?, ?, ?, ?)`,
            [
              porsi,
              existing ? existing.status_nusuk : '',
              parsed.status_nusuk,
              terimaSource || 'HASIL_ROBOT',
              `${rec.status} — ${rec.keterangan}`.trim(),
              detectedBatchId || aktor,
              vaultId,
              now
            ]
          );

          // Tandai batch_items sebagai returned (baik berdasarkan detectedBatchId maupun last_batch_id jamaah)
          const batchRef = detectedBatchId || (existing ? existing.last_batch_id : '');
          if (batchRef) {
            dbManager.run(
              `UPDATE batch_items SET is_returned = 1, hasil_status = ?, returned_at = ?
               WHERE batch_id = ? AND nomor_porsi = ?`,
              [parsed.status_nusuk, now, batchRef, porsi]
            );
            aggregate.affectedBatches.add(batchRef);
          }

          if (parsed.status_nusuk === 'TERIMA_NUSUK') { fileStats.terima++; aggregate.terima++; }
          else if (parsed.status_nusuk === 'TOLAK_NUSUK') { fileStats.tolak++; aggregate.tolak++; }
          else if (parsed.status_nusuk === 'GAGAL_CEK') { fileStats.gagal++; aggregate.gagal++; }
          else if (parsed.status_nusuk === 'TOLAK_VERIFIKASI') { fileStats.tolakVerifikasi++; aggregate.tolakVerifikasi++; }
        }

        dbManager.run(
          `UPDATE import_vault SET inserted_rows = ?, updated_rows = ?, protected_rows = ?, skipped_rows = ? WHERE id = ?`,
          [fileStats.inserted, fileStats.updated, fileStats.protectedFinalTerima, fileStats.unknown, vaultId]
        );

        aggregate.filesProcessed++;
        aggregate.totalRows += records.length;
        resultsPerFile.push(fileStats);
      }

      // Rekonsiliasi status batch yang terpengaruh (deteksi baris hilang!)
      const batchReconciliation = [];
      for (const bId of aggregate.affectedBatches) {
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
          [totalKembali, statusBatch, new Date().toISOString(), bId]
        );
        batchReconciliation.push({
          batch_id: bId,
          total_keluar: Number(b.total_keluar),
          total_kembali: totalKembali,
          missing,
          status_batch: statusBatch
        });
      }

      dbManager.save();

      // Jika semua file ditolak karena salah menu upload, kembalikan status 422 agar UI menampilkan peringatan jelas
      const wrongFiles = resultsPerFile.filter((r) => r.wrongFileType);
      if (aggregate.filesProcessed === 0 && wrongFiles.length > 0) {
        return res.status(422).json({
          ok: false,
          wrongFileType: true,
          suggestedMenu: wrongFiles[0].suggestedMenu,
          error: wrongFiles.map((w) => `${w.filename}: ${w.reason}`).join(' | '),
          resultsPerFile
        });
      }

      res.json({
        ok: true,
        summary: {
          ...aggregate,
          affectedBatches: Array.from(aggregate.affectedBatches)
        },
        resultsPerFile,
        batchReconciliation
      });
    } catch (err) {
      for (const f of files) {
        if (f && fs.existsSync(f.path)) fs.unlinkSync(f.path);
      }
      res.status(500).json({ error: err.message });
    }
  });

  // Preview data jamaah terbaru (untuk tabel Pasca-Robot)
  app.get('/api/pasca-robot/recent', (req, res) => {
    const status = req.query.status || 'ALL';
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const where = status !== 'ALL' ? 'WHERE status_nusuk = ?' : "WHERE status_nusuk != 'BELUM_PROSES'";
    const rows = dbManager.all(
      `SELECT * FROM master_jamaah ${where} ORDER BY updated_at DESC LIMIT ?`,
      status !== 'ALL' ? [status, limit] : [limit]
    );
    res.json({ rows });
  });

  // ==================== MODUL TIM PERBAIKAN PASPOR ====================
  app.get('/api/perbaikan/overview', (req, res) => {
    try {
      const tanggal = req.query.tanggal || '';
      const provCode = req.query.provinsi_code ? Number(req.query.provinsi_code) : 0;

      const queueConds = [`status_nusuk = 'TOLAK_NUSUK'`];
      const queueParams = [];
      if (provCode > 0) {
        queueConds.push('provinsi_code = ?');
        queueParams.push(provCode);
      }

      const antreanBelumDibagi = dbManager.get(
        `SELECT COUNT(*) AS cnt FROM master_jamaah WHERE ${queueConds.join(' AND ')} AND status_perbaikan = 'BELUM_DIBAGI'`,
        queueParams
      );
      const sedangDiproses = dbManager.get(
        `SELECT COUNT(*) AS cnt FROM master_jamaah WHERE ${queueConds.join(' AND ')} AND status_perbaikan = 'PROSES_PERBAIKAN'`,
        queueParams
      );
      const siapCekUlang = dbManager.get(
        `SELECT COUNT(*) AS cnt FROM master_jamaah WHERE status_perbaikan = 'EDIT_PASPOR' AND status_nusuk != 'TERIMA_NUSUK'`
      );
      const totalTolakPaspor = dbManager.get(
        `SELECT COUNT(*) AS cnt FROM master_jamaah WHERE status_perbaikan = 'TOLAK_PASPOR'`
      );

      // Rekap Harian dari perbaikan_logs
      const logWhere = tanggal ? 'WHERE tanggal_kerja = ?' : '';
      const logParams = tanggal ? [tanggal] : [];

      const dailyTotals = dbManager.get(
        `
        SELECT
          COUNT(*) AS all_data,
          SUM(CASE WHEN status_hasil = 'EDIT_PASPOR' THEN 1 ELSE 0 END) AS edit_paspor,
          SUM(CASE WHEN status_hasil = 'TOLAK_PASPOR' THEN 1 ELSE 0 END) AS tolak_paspor,
          SUM(CASE WHEN status_hasil = 'TOLAK_VERIFIKASI' THEN 1 ELSE 0 END) AS tolak_verifikasi
        FROM perbaikan_logs ${logWhere}
      `,
        logParams
      );

      const rekapPetugas = dbManager.all(
        `
        SELECT
          petugas,
          COUNT(*) AS all_data,
          SUM(CASE WHEN status_hasil = 'EDIT_PASPOR' THEN 1 ELSE 0 END) AS edit_paspor,
          SUM(CASE WHEN status_hasil = 'TOLAK_PASPOR' THEN 1 ELSE 0 END) AS tolak_paspor,
          SUM(CASE WHEN status_hasil = 'TOLAK_VERIFIKASI' THEN 1 ELSE 0 END) AS tolak_verifikasi
        FROM perbaikan_logs ${logWhere}
        GROUP BY petugas
        ORDER BY all_data DESC
      `,
        logParams
      );

      const detailRows = dbManager.all(
        `
        SELECT *
        FROM master_jamaah
        WHERE (status_nusuk = 'TOLAK_NUSUK' OR status_perbaikan IN ('PROSES_PERBAIKAN', 'EDIT_PASPOR', 'TOLAK_PASPOR', 'TOLAK_VERIFIKASI'))
        ${provCode > 0 ? 'AND provinsi_code = ?' : ''}
        ORDER BY updated_at DESC
        LIMIT 200
      `,
        provCode > 0 ? [provCode] : []
      );

      // Rekap Laporan Harian per Provinsi (supaya 1 file laporan selalu 1 Provinsi!)
      const rekapPerProvinsi = dbManager.all(
        `
        SELECT
          provinsi_code,
          COALESCE(NULLIF(provinsi_label, ''), '(Belum Dipetakan)') AS provinsi_label,
          COUNT(*) AS all_data,
          SUM(CASE WHEN status_hasil = 'EDIT_PASPOR' THEN 1 ELSE 0 END) AS edit_paspor,
          SUM(CASE WHEN status_hasil = 'TOLAK_PASPOR' THEN 1 ELSE 0 END) AS tolak_paspor,
          SUM(CASE WHEN status_hasil = 'TOLAK_VERIFIKASI' THEN 1 ELSE 0 END) AS tolak_verifikasi
        FROM perbaikan_logs ${logWhere}
        GROUP BY provinsi_code, provinsi_label
        ORDER BY all_data DESC
      `,
        logParams
      );

      // Beban Tugas Hari Ini per Petugas (lintas provinsi, agar tahu siapa yang baru dapat sedikit)
      const targetDate = tanggal || new Date().toISOString().slice(0, 10);
      const bebanRows = dbManager.all(
        `
        SELECT
          assigned_petugas AS petugas,
          provinsi_label,
          COUNT(*) AS total
        FROM master_jamaah
        WHERE assigned_petugas != ''
          AND (assigned_date = ? OR perbaikan_date = ?)
          AND status_perbaikan IN ('PROSES_PERBAIKAN', 'EDIT_PASPOR', 'TOLAK_PASPOR', 'TOLAK_VERIFIKASI')
        GROUP BY assigned_petugas, provinsi_label
      `,
        [targetDate, targetDate]
      );
      const bebanMap = new Map();
      for (const b of bebanRows) {
        if (!bebanMap.has(b.petugas)) bebanMap.set(b.petugas, { petugas: b.petugas, total: 0, breakdown: [] });
        const item = bebanMap.get(b.petugas);
        item.total += Number(b.total);
        item.breakdown.push({ provinsi: b.provinsi_label || '-', count: Number(b.total) });
      }
      const bebanHarianPetugas = Array.from(bebanMap.values()).sort((a, b) => b.total - a.total);

      // Provinsi yang saat ini sedang dalam proses pengerjaan petugas (PROSES_PERBAIKAN)
      const inProgressByProvince = dbManager.all(`
        SELECT
          provinsi_code,
          COALESCE(NULLIF(provinsi_label, ''), '(Belum Dipetakan)') AS provinsi_label,
          COUNT(*) AS total_sedang_dikerjakan,
          GROUP_CONCAT(DISTINCT assigned_petugas) AS petugas_list
        FROM master_jamaah
        WHERE status_perbaikan = 'PROSES_PERBAIKAN'
        GROUP BY provinsi_code, provinsi_label
        ORDER BY total_sedang_dikerjakan DESC
      `);

      const petugasList = JSON.parse(dbManager.getSetting('petugas_list', '[]'));

      res.json({
        queue: {
          belum_dibagi: Number(antreanBelumDibagi?.cnt || 0),
          sedang_diproses: Number(sedangDiproses?.cnt || 0),
          siap_cek_ulang: Number(siapCekUlang?.cnt || 0),
          tolak_paspor_kanwil: Number(totalTolakPaspor?.cnt || 0)
        },
        dailyTotals: {
          all_data: Number(dailyTotals?.all_data || 0),
          edit_paspor: Number(dailyTotals?.edit_paspor || 0),
          tolak_paspor: Number(dailyTotals?.tolak_paspor || 0),
          tolak_verifikasi: Number(dailyTotals?.tolak_verifikasi || 0)
        },
        rekapPetugas,
        rekapPerProvinsi,
        inProgressByProvince,
        bebanHarianPetugas,
        detailRows,
        petugasList
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Daftar antrean TOLAK_NUSUK per Provinsi & per Kabupaten (untuk Kalkulator Bagi Rata 1 Provinsi)
  app.get('/api/perbaikan/province-queue', (req, res) => {
    try {
      const provCode = req.query.provinsi_code ? Number(req.query.provinsi_code) : 0;
      const provincesWithQueue = dbManager.all(`
        SELECT
          provinsi_code,
          COALESCE(NULLIF(provinsi_label, ''), '(Belum Dipetakan)') AS provinsi_label,
          COUNT(*) AS total_belum_dibagi
        FROM master_jamaah
        WHERE status_nusuk = 'TOLAK_NUSUK' AND status_perbaikan = 'BELUM_DIBAGI' AND provinsi_code > 0
        GROUP BY provinsi_code, provinsi_label
        ORDER BY total_belum_dibagi DESC
      `);

      const selectedCode = provCode > 0 ? provCode : provincesWithQueue[0]?.provinsi_code || 0;
      const kabupatens =
        selectedCode > 0
          ? dbManager.all(
              `
              SELECT
                COALESCE(NULLIF(kabupaten, ''), '(Tanpa Kabupaten)') AS kabupaten,
                COUNT(*) AS total
              FROM master_jamaah
              WHERE status_nusuk = 'TOLAK_NUSUK' AND status_perbaikan = 'BELUM_DIBAGI' AND provinsi_code = ?
              GROUP BY kabupaten
              ORDER BY total DESC
            `,
              [selectedCode]
            )
          : [];

      res.json({
        provincesWithQueue,
        selectedProvCode: selectedCode,
        kabupatens
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Pembagian Tugas Otomatis Bagi Rata (Fair Split) — WAJIB 1 Provinsi, boleh multi-Kabupaten
  app.post('/api/perbaikan/assign-fair', async (req, res) => {
    try {
      const {
        provinsi_code,
        kabupaten_list = [],
        petugas_list = [],
        max_total = 0,
        tanggal = new Date().toISOString().slice(0, 10)
      } = req.body || {};

      const provCode = Number(provinsi_code);
      if (!provCode || provCode <= 0) {
        return res.status(400).json({
          error: 'Aturan Laporan 1 Provinsi: Wajib memilih tepat 1 Provinsi terlebih dahulu (tidak boleh mencampur beda provinsi).'
        });
      }
      const cleanPetugas = (Array.isArray(petugas_list) ? petugas_list : [])
        .map((p) => normalizePetugasName(p))
        .filter(Boolean);
      if (cleanPetugas.length === 0) {
        return res.status(400).json({ error: 'Pilih minimal 1 petugas perbaikan untuk pembagian rata.' });
      }

      const provObj = getProvinceByCode(provCode);
      const provLabel = provObj ? provObj.label : `PROVINSI_${provCode}`;

      const conds = [`status_nusuk = 'TOLAK_NUSUK'`, `status_perbaikan = 'BELUM_DIBAGI'`, `provinsi_code = ?`];
      const params = [provCode];
      const cleanKabs = (Array.isArray(kabupaten_list) ? kabupaten_list : []).filter(Boolean);
      if (cleanKabs.length > 0) {
        conds.push(`COALESCE(NULLIF(kabupaten, ''), '(Tanpa Kabupaten)') IN (${cleanKabs.map(() => '?').join(',')})`);
        params.push(...cleanKabs);
      }

      const limitClause = Number(max_total) > 0 ? 'LIMIT ?' : '';
      if (Number(max_total) > 0) params.push(Number(max_total));

      const rows = dbManager.all(
        `SELECT * FROM master_jamaah WHERE ${conds.join(' AND ')} ORDER BY kabupaten ASC, nomor_porsi ASC ${limitClause}`,
        params
      );

      if (rows.length === 0) {
        return res.status(404).json({ error: 'Tidak ada data TOLAK NUSUK belum dibagi untuk provinsi/kabupaten terpilih.' });
      }

      // Cek beban harian masing-masing petugas agar sisa pembagian (+1) diprioritaskan ke petugas dengan beban paling sedikit!
      const loadRows = dbManager.all(
        `
        SELECT assigned_petugas AS petugas, COUNT(*) AS cnt
        FROM master_jamaah
        WHERE assigned_date = ? AND assigned_petugas != ''
        GROUP BY assigned_petugas
      `,
        [tanggal]
      );
      const currentLoad = new Map();
      for (const l of loadRows) currentLoad.set(l.petugas, Number(l.cnt));

      const orderedPetugas = [...cleanPetugas].sort((a, b) => (currentLoad.get(a) || 0) - (currentLoad.get(b) || 0));
      const baseQty = Math.floor(rows.length / orderedPetugas.length);
      const remainder = rows.length % orderedPetugas.length;

      // Hitung jatah per petugas (misal 11 / 5 => [3, 2, 2, 2, 2])
      const allocations = orderedPetugas.map((petugas, idx) => ({
        petugas,
        quota: baseQty + (idx < remainder ? 1 : 0),
        kabSet: new Set()
      }));

      const now = new Date().toISOString();
      let cursor = 0;
      const assignedRows = [];

      for (const alloc of allocations) {
        for (let k = 0; k < alloc.quota && cursor < rows.length; k++) {
          const r = rows[cursor++];
          dbManager.run(
            `UPDATE master_jamaah SET status_perbaikan = 'PROSES_PERBAIKAN', assigned_petugas = ?, assigned_date = ?, updated_at = ? WHERE nomor_porsi = ?`,
            [alloc.petugas, tanggal, now, r.nomor_porsi]
          );
          dbManager.run(
            `INSERT INTO status_history (nomor_porsi, jalur, status_lama, status_baru, sumber, keterangan, aktor, created_at)
             VALUES (?, 'PERBAIKAN', 'BELUM_DIBAGI', 'PROSES_PERBAIKAN', 'FAIR_SPLIT', ?, 'Koordinator Perbaikan', ?)`,
            [r.nomor_porsi, `Bagi rata 1 Provinsi (${provLabel}) ke ${alloc.petugas}`, now]
          );
          if (r.kabupaten) alloc.kabSet.add(r.kabupaten);
          assignedRows.push({ ...r, assigned_petugas: alloc.petugas, provinsi_label: provLabel });
        }
      }

      dbManager.save();

      const summaryByPetugas = allocations
        .filter((a) => a.quota > 0)
        .map((a) => ({
          petugas: a.petugas,
          count: a.quota,
          kabupatens: Array.from(a.kabSet)
        }));

      const wb = await buildFairAssignWorkbook({
        provinceLabel: provLabel,
        tanggal,
        detailRows: assignedRows,
        summaryByPetugas
      });

      const fname = `TUGAS_PERBAIKAN_${provLabel.replace(/[^a-zA-Z0-9]/g, '_')}_${tanggal}_${assignedRows.length}data.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      res.setHeader('X-Assigned-Count', String(assignedRows.length));
      res.setHeader('X-Fair-Distribution', JSON.stringify(summaryByPetugas.map((s) => `${s.petugas}:${s.count}`)));
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Kembalikan data 'PROSES_PERBAIKAN' pada 1 Provinsi kembali ke antrean 'BELUM_DIBAGI' agar bisa dibagi ulang
  app.post('/api/perbaikan/unassign-province', (req, res) => {
    try {
      const provCode = Number(req.body?.provinsi_code || 0);
      const cond = provCode > 0 ? 'WHERE status_perbaikan = \'PROSES_PERBAIKAN\' AND provinsi_code = ?' : 'WHERE status_perbaikan = \'PROSES_PERBAIKAN\'';
      const params = provCode > 0 ? [provCode] : [];
      const rows = dbManager.all(`SELECT nomor_porsi FROM master_jamaah ${cond}`, params);
      const now = new Date().toISOString();
      for (const r of rows) {
        dbManager.run(
          `UPDATE master_jamaah SET status_perbaikan = 'BELUM_DIBAGI', assigned_petugas = '', assigned_date = '', updated_at = ? WHERE nomor_porsi = ?`,
          [now, r.nomor_porsi]
        );
      }
      dbManager.save();
      res.json({ ok: true, returnedCount: rows.length });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Unduh ulang file Excel tugas untuk data 'PROSES_PERBAIKAN' pada 1 Provinsi
  app.get('/api/perbaikan/export-assigned', async (req, res) => {
    try {
      const provCode = Number(req.query.provinsi_code || 0);
      if (!provCode) return res.status(400).json({ error: 'Pilih 1 Provinsi terlebih dahulu.' });
      const provObj = getProvinceByCode(provCode);
      const provLabel = provObj ? provObj.label : `PROVINSI_${provCode}`;
      const rows = dbManager.all(
        `SELECT * FROM master_jamaah WHERE status_perbaikan = 'PROSES_PERBAIKAN' AND provinsi_code = ? ORDER BY assigned_petugas ASC, kabupaten ASC, nomor_porsi ASC`,
        [provCode]
      );
      if (rows.length === 0) return res.status(404).json({ error: 'Tidak ada data sedang dikerjakan pada provinsi ini.' });

      const byP = new Map();
      for (const r of rows) {
        const p = r.assigned_petugas || 'Petugas';
        if (!byP.has(p)) byP.set(p, { petugas: p, count: 0, kabSet: new Set() });
        byP.get(p).count++;
        if (r.kabupaten) byP.get(p).kabSet.add(r.kabupaten);
      }
      const summaryByPetugas = Array.from(byP.values()).map((x) => ({
        petugas: x.petugas,
        count: x.count,
        kabupatens: Array.from(x.kabSet)
      }));

      const today = new Date().toISOString().slice(0, 10);
      const wb = await buildFairAssignWorkbook({
        provinceLabel: provLabel,
        tanggal: today,
        detailRows: rows,
        summaryByPetugas
      });
      const fname = `TUGAS_PERBAIKAN_${provLabel.replace(/[^a-zA-Z0-9]/g, '_')}_${today}_${rows.length}data.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Bagi tugas TOLAK_NUSUK ke Petugas (kunci anti-dobel) & langsung kirim file Excel (Provinsi + Kabupaten)
  app.post('/api/perbaikan/assign', async (req, res) => {
    try {
      const { provinsi_code = 0, kabupaten = '', petugas, limit = 100 } = req.body || {};
      if (!petugas) return res.status(400).json({ error: 'Nama petugas wajib dipilih.' });

      const conds = [`status_nusuk = 'TOLAK_NUSUK'`, `status_perbaikan = 'BELUM_DIBAGI'`];
      const params = [];
      if (Number(provinsi_code) > 0) {
        conds.push('provinsi_code = ?');
        params.push(Number(provinsi_code));
      }
      if (kabupaten) {
        conds.push('kabupaten = ?');
        params.push(kabupaten);
      }

      const rows = dbManager.all(
        `SELECT * FROM master_jamaah WHERE ${conds.join(' AND ')} ORDER BY provinsi_code ASC, kabupaten ASC, nomor_porsi ASC LIMIT ?`,
        [...params, Math.max(1, Math.min(Number(limit) || 100, 3000))]
      );

      if (rows.length === 0) {
        return res.status(404).json({ error: 'Tidak ada antrean TOLAK NUSUK yang belum dibagikan untuk filter ini.' });
      }

      const now = new Date().toISOString();
      const today = now.slice(0, 10);

      for (const r of rows) {
        dbManager.run(
          `UPDATE master_jamaah SET status_perbaikan = 'PROSES_PERBAIKAN', assigned_petugas = ?, assigned_date = ?, updated_at = ? WHERE nomor_porsi = ?`,
          [petugas, today, now, r.nomor_porsi]
        );
        dbManager.run(
          `INSERT INTO status_history (nomor_porsi, jalur, status_lama, status_baru, sumber, keterangan, aktor, created_at)
           VALUES (?, 'PERBAIKAN', 'BELUM_DIBAGI', 'PROSES_PERBAIKAN', 'ASSIGN_TUGAS', ?, ?, ?)`,
          [r.nomor_porsi, `Dibagikan ke petugas ${petugas}`, 'Koordinator Perbaikan', now]
        );
      }
      dbManager.save();

      // Generate file Excel tugas siap dikerjakan (lengkap Provinsi + Kabupaten)
      const wb = await buildLaporanHarianPerbaikanWorkbook({
        detailRows: rows.map((r) => ({ ...r, assigned_petugas: petugas, status_perbaikan_label: '' })),
        rekapPetugas: null,
        tanggal: today
      });

      const fname = `TUGAS_PERBAIKAN_${today}_${petugas.replace(/[^a-zA-Z0-9]/g, '_')}_${rows.length}data.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      res.setHeader('X-Assigned-Count', String(rows.length));
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Update status perbaikan 1 baris langsung dari UI (cepat untuk koreksi)
  app.post('/api/perbaikan/update-single', (req, res) => {
    try {
      const { nomor_porsi, status_hasil, petugas = 'Tim Perbaikan', keterangan = '' } = req.body || {};
      const existing = dbManager.get('SELECT * FROM master_jamaah WHERE nomor_porsi = ?', [nomor_porsi]);
      if (!existing) return res.status(404).json({ error: 'Nomor porsi tidak ditemukan.' });

      const now = new Date().toISOString();
      const today = now.slice(0, 10);
      const autoSyncVerif = dbManager.getSetting('auto_sync_tolak_verifikasi', 'true') === 'true';

      let nextNusuk = existing.status_nusuk;
      if (status_hasil === 'TOLAK_VERIFIKASI' && autoSyncVerif && existing.is_locked_terima !== 1) {
        nextNusuk = 'TOLAK_VERIFIKASI';
      }

      dbManager.run(
        `UPDATE master_jamaah SET
          status_perbaikan = ?,
          status_nusuk = ?,
          assigned_petugas = COALESCE(NULLIF(?, ''), assigned_petugas),
          perbaikan_date = ?,
          last_keterangan = CASE WHEN ? != '' THEN ? ELSE last_keterangan END,
          updated_at = ?
         WHERE nomor_porsi = ?`,
        [status_hasil, nextNusuk, petugas, today, keterangan, keterangan, now, nomor_porsi]
      );

      dbManager.run(
        `INSERT INTO perbaikan_logs (nomor_porsi, petugas, provinsi_code, provinsi_label, kabupaten, status_hasil, keterangan, tanggal_kerja, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [nomor_porsi, petugas || existing.assigned_petugas || 'Tim Perbaikan', existing.provinsi_code, existing.provinsi_label, existing.kabupaten, status_hasil, keterangan, today, now]
      );

      dbManager.run(
        `INSERT INTO status_history (nomor_porsi, jalur, status_lama, status_baru, sumber, keterangan, aktor, created_at)
         VALUES (?, 'PERBAIKAN', ?, ?, 'UPDATE_HARIAN', ?, ?, ?)`,
        [nomor_porsi, existing.status_perbaikan, status_hasil, keterangan || formatPerbaikanLabel(status_hasil), petugas, now]
      );

      dbManager.save();
      res.json({ ok: true, status_nusuk: nextNusuk, status_perbaikan: status_hasil });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Import Excel hasil kerja Tim Perbaikan Paspor
  app.post('/api/perbaikan/import-hasil', upload.single('file'), async (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'File Excel hasil perbaikan wajib diunggah.' });

    try {
      const defaultPetugas = req.body.petugas || 'Tim Perbaikan';
      const tanggalKerja = req.body.tanggal || new Date().toISOString().slice(0, 10);
      const autoSyncVerif = dbManager.getSetting('auto_sync_tolak_verifikasi', 'true') === 'true';

      const fileHash = sha256File(file.path);
      const now = new Date().toISOString();
      const storedFilename = `${tanggalKerja}_PERBAIKAN_${Date.now()}_${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const storedPath = path.join(dbManager.vaultDir, storedFilename);
      const isCsv = file.originalname.toLowerCase().endsWith('.csv');
      const { records, headers } = await readExcelFile(file.path, isCsv);

      // Guard Anti Salah Upload File di Tim Perbaikan
      const detectedType = detectExcelFileType(headers, records);
      if (detectedType.type === 'SISKOHAT_RAW' || detectedType.type === 'PRA_ROBOT_EMPTY') {
        fs.unlinkSync(file.path);
        return res.status(422).json({
          wrongFileType: true,
          detectedType: detectedType.type,
          suggestedMenu: 'prarobot',
          error: `Salah menu upload! "${file.originalname}" terdeteksi sebagai data mentah SISKOHAT/Pra-Robot (${detectedType.reason}). Silakan upload di menu "2. Pra-Robot".`
        });
      }
      if (detectedType.type === 'HASIL_ROBOT') {
        fs.unlinkSync(file.path);
        return res.status(422).json({
          wrongFileType: true,
          detectedType: detectedType.type,
          suggestedMenu: 'pascarobot',
          error: `Salah menu upload! "${file.originalname}" terdeteksi sebagai file Hasil Robot (${detectedType.reason}), bukan Laporan Petugas Perbaikan. Silakan upload di menu "3. Pasca-Robot".`
        });
      }

      fs.copyFileSync(file.path, storedPath);
      fs.unlinkSync(file.path);

      const existingVault = dbManager.get('SELECT id FROM import_vault WHERE file_hash = ?', [fileHash]);
      const effectiveHash = existingVault ? `${fileHash}_${Date.now()}` : fileHash;
      dbManager.run(
        `INSERT INTO import_vault (file_hash, original_filename, stored_filename, stored_path, tipe_import, total_rows, aktor, imported_at)
         VALUES (?, ?, ?, ?, 'HASIL_PERBAIKAN', ?, ?, ?)`,
        [effectiveHash, file.originalname, storedFilename, storedPath, records.length, defaultPetugas, now]
      );
      const vaultId = dbManager.get('SELECT id FROM import_vault WHERE file_hash = ?', [effectiveHash]).id;

      const stats = { totalRows: records.length, editPaspor: 0, tolakPaspor: 0, tolakVerifikasi: 0, newlyInserted: 0, skipped: 0 };
      const petugasSet = new Set(JSON.parse(dbManager.getSetting('petugas_list', '[]')));

      for (const rec of records) {
        let porsi = sanitizeNomorPorsi(rec.nomor_porsi);
        if (!porsi) continue;
        if (/^\d{9}$/.test(porsi)) porsi = `0${porsi}`;

        // Gunakan header_status & header_keterangan asli (tidak terganggu sisa teks robot di kolom S/T)
        const aksiStatus = rec.header_status !== undefined ? rec.header_status : rec.status;
        const aksiKet = rec.header_keterangan !== undefined ? rec.header_keterangan : rec.keterangan;
        const statusHasil = classifyPerbaikanStatus(aksiStatus, aksiKet);
        if (statusHasil === 'PROSES_PERBAIKAN') {
          stats.skipped++;
          continue;
        }

        const existing = dbManager.get('SELECT * FROM master_jamaah WHERE nomor_porsi = ?', [porsi]);
        const { provObj, kabupaten } = resolveWilayahSmart(rec, existing, null);
        const rawPetugas = rec.petugas || (existing ? existing.assigned_petugas : '') || defaultPetugas;
        const petugas = normalizePetugasName(rawPetugas) || 'Tim Perbaikan';
        if (petugas && petugas !== 'Tim Perbaikan') petugasSet.add(petugas);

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
            [
              porsi,
              rec.kloter || '',
              rec.nama || '(Tanpa Nama)',
              rec.nomor_paspor || '',
              provObj ? provObj.code : 0,
              provObj ? provObj.label : '',
              kabupaten,
              nextNusuk,
              statusHasil,
              petugas,
              tanggalKerja,
              tanggalKerja,
              catatanHasil,
              now,
              now
            ]
          );
          stats.newlyInserted++;
        } else {
          dbManager.run(
            `UPDATE master_jamaah SET
              kloter = COALESCE(NULLIF(?, ''), kloter),
              nama = COALESCE(NULLIF(?, ''), nama),
              nomor_paspor = COALESCE(NULLIF(?, ''), nomor_paspor),
              provinsi_code = CASE WHEN ? > 0 THEN ? ELSE provinsi_code END,
              provinsi_label = COALESCE(NULLIF(?, ''), provinsi_label),
              kabupaten = COALESCE(NULLIF(?, ''), kabupaten),
              status_perbaikan = ?,
              status_nusuk = ?,
              assigned_petugas = ?,
              perbaikan_date = ?,
              last_keterangan = CASE WHEN ? != '' THEN ? ELSE last_keterangan END,
              updated_at = ?
             WHERE nomor_porsi = ?`,
            [
              rec.kloter || '',
              rec.nama || '',
              rec.nomor_paspor || '',
              provObj ? provObj.code : 0,
              provObj ? provObj.code : 0,
              provObj ? provObj.label : '',
              kabupaten,
              statusHasil,
              nextNusuk,
              petugas,
              tanggalKerja,
              catatanHasil,
              catatanHasil,
              now,
              porsi
            ]
          );
        }

        // Hindari log harian ganda jika file yang sama di-import ulang pada tanggal yang sama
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

        if (statusHasil === 'EDIT_PASPOR') stats.editPaspor++;
        else if (statusHasil === 'TOLAK_PASPOR') stats.tolakPaspor++;
        else if (statusHasil === 'TOLAK_VERIFIKASI') stats.tolakVerifikasi++;
      }

      dbManager.setSetting('petugas_list', JSON.stringify(Array.from(petugasSet)));
      dbManager.run(
        `UPDATE import_vault SET inserted_rows = ?, updated_rows = ?, skipped_rows = ? WHERE id = ?`,
        [stats.newlyInserted, stats.editPaspor + stats.tolakPaspor + stats.tolakVerifikasi, stats.skipped, vaultId]
      );
      dbManager.save();

      res.json({ ok: true, vaultId, stats });
    } catch (err) {
      if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path);
      res.status(500).json({ error: err.message });
    }
  });

  // Export Laporan Harian Tim Perbaikan (Terkunci per 1 Provinsi, boleh multi-Kabupaten!)
  app.get('/api/perbaikan/export-harian', async (req, res) => {
    try {
      const tanggal = req.query.tanggal || '';
      const provCode = req.query.provinsi_code ? Number(req.query.provinsi_code) : 0;
      const conds = [];
      const params = [];
      if (tanggal) {
        conds.push('l.tanggal_kerja = ?');
        params.push(tanggal);
      }
      if (provCode > 0) {
        conds.push('l.provinsi_code = ?');
        params.push(provCode);
      }
      const logWhere = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

      const detailRows = dbManager.all(
        `
        SELECT
          l.nomor_porsi, m.nama, m.nomor_paspor, l.petugas,
          l.provinsi_label, l.kabupaten, l.status_hasil, l.keterangan
        FROM perbaikan_logs l
        LEFT JOIN master_jamaah m ON m.nomor_porsi = l.nomor_porsi
        ${logWhere}
        ORDER BY l.kabupaten ASC, l.petugas ASC, l.id DESC
      `,
        params
      );

      if (detailRows.length === 0) {
        return res.status(404).json({ error: 'Belum ada data laporan harian perbaikan untuk provinsi/tanggal tersebut.' });
      }

      const rekapPetugas = dbManager.all(
        `
        SELECT
          petugas,
          COUNT(*) AS all_data,
          SUM(CASE WHEN status_hasil = 'EDIT_PASPOR' THEN 1 ELSE 0 END) AS edit_paspor,
          SUM(CASE WHEN status_hasil = 'TOLAK_PASPOR' THEN 1 ELSE 0 END) AS tolak_paspor,
          SUM(CASE WHEN status_hasil = 'TOLAK_VERIFIKASI' THEN 1 ELSE 0 END) AS tolak_verifikasi
        FROM perbaikan_logs l
        ${logWhere}
        GROUP BY petugas
        ORDER BY all_data DESC
      `,
        params
      );

      const provObj = provCode > 0 ? getProvinceByCode(provCode) : null;
      const provTag = provObj ? provObj.label.replace(/[^a-zA-Z0-9]/g, '_') : 'SEMUA_PROVINSI';
      const wb = await buildLaporanHarianPerbaikanWorkbook({
        detailRows: detailRows.map((r) => ({ ...r, status_perbaikan_label: formatPerbaikanLabel(r.status_hasil) })),
        rekapPetugas,
        tanggal: `${provObj ? provObj.label + ' — ' : ''}${tanggal || 'SEMUA TANGGAL'}`
      });

      const fname = `LAPORAN_HARIAN_PERBAIKAN_${provTag}_${tanggal || 'ALL'}.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Export Daftar Minta Upload Ulang Kanwil (khusus TOLAK_PASPOR)
  app.get('/api/perbaikan/export-kanwil', async (req, res) => {
    try {
      const rows = dbManager.all(`
        SELECT provinsi_label, kabupaten, nomor_porsi, nama, nomor_paspor, assigned_petugas, last_keterangan
        FROM master_jamaah
        WHERE status_perbaikan = 'TOLAK_PASPOR'
        ORDER BY provinsi_code ASC, kabupaten ASC, nomor_porsi ASC
      `);
      const wb = await buildKanwilTolakPasporWorkbook(rows);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="DAFTAR_TOLAK_PASPOR_UPLOAD_ULANG_KANWIL.xlsx"');
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ==================== BRANKAS ARSIP & AUDIT TRAIL ====================
  app.get('/api/vault/files', (req, res) => {
    const files = dbManager.all('SELECT * FROM import_vault ORDER BY id DESC LIMIT 150');
    res.json({ files });
  });

  app.get('/api/vault/files/:id/download', (req, res) => {
    const row = dbManager.get('SELECT * FROM import_vault WHERE id = ?', [Number(req.params.id)]);
    if (!row || !fs.existsSync(row.stored_path)) {
      return res.status(404).json({ error: 'File arsip tidak ditemukan.' });
    }
    res.download(row.stored_path, row.original_filename);
  });

  app.get('/api/audit/search', (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ jamaah: [], history: [] });

    const like = `%${q}%`;
    const jamaah = dbManager.all(
      `SELECT * FROM master_jamaah WHERE nomor_porsi LIKE ? OR nama LIKE ? OR nomor_paspor LIKE ? ORDER BY updated_at DESC LIMIT 20`,
      [like, like, like]
    );
    const firstPorsi = jamaah.length > 0 ? jamaah[0].nomor_porsi : q;
    const history = dbManager.all(
      `SELECT * FROM status_history WHERE nomor_porsi = ? ORDER BY id DESC LIMIT 50`,
      [firstPorsi]
    );
    res.json({ jamaah, history });
  });

  app.get('/api/audit/:porsi/history', (req, res) => {
    const porsi = String(req.params.porsi || '').trim();
    const jamaah = dbManager.get('SELECT * FROM master_jamaah WHERE nomor_porsi = ?', [porsi]);
    const history = dbManager.all(
      'SELECT * FROM status_history WHERE nomor_porsi = ? ORDER BY id DESC LIMIT 100',
      [porsi]
    );
    res.json({ jamaah, history });
  });

  // ==================== PENGATURAN & BACKUP ====================
  app.get('/api/settings', (req, res) => {
    res.json({
      settings: dbManager.getAllSettings(),
      lanIps: getLocalLanIps(),
      version: appVersion,
      dataDir: dbManager.dataDir
    });
  });

  app.post('/api/settings', (req, res) => {
    try {
      const updates = req.body || {};
      for (const [k, v] of Object.entries(updates)) {
        dbManager.setSetting(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
      }
      res.json({ ok: true, settings: dbManager.getAllSettings() });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/backup', (req, res) => {
    try {
      const folder = req.body?.folder || dbManager.getSetting('backup_folder', dbManager.backupDir);
      const info = dbManager.createBackup(folder);
      res.json({ ok: true, backup: info });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Reset bersih database (otomatis membuat backup dulu sebelum mengosongkan tabel transaksi!)
  app.post('/api/database/reset', (req, res) => {
    try {
      const backupInfo = dbManager.createBackup();
      dbManager.run('DELETE FROM master_jamaah');
      dbManager.run('DELETE FROM batch_robot');
      dbManager.run('DELETE FROM batch_items');
      dbManager.run('DELETE FROM import_vault');
      dbManager.run('DELETE FROM status_history');
      dbManager.run('DELETE FROM perbaikan_logs');
      dbManager.run('DELETE FROM precheck_errors');
      dbManager.save();
      res.json({ ok: true, backup: backupInfo });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Daftarkan rute Smart Import (Auto-Scan & Auto-Route)
  registerSmartImportRoutes(app, dbManager, upload);

  // Global JSON Error Handler (mencegah HTML HTTP 500 polos dari multer/express)
  app.use((err, req, res, _next) => {
    const status = err.status || (err.name === 'MulterError' ? 400 : 500);
    const msg =
      err.code === 'LIMIT_UNEXPECTED_FILE'
        ? 'Jumlah file yang dipilih terlalu banyak sekaligus. Silakan coba lagi.'
        : err.message || 'Terjadi kesalahan saat memproses file.';
    res.status(status).json({ ok: false, error: msg });
  });

  return app;
}

module.exports = { createServerApp, getLocalLanIps };
