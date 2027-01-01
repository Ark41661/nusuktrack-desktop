/**
 * SQLite Database Layer (berbasis sql.js WebAssembly - zero native compile issues di Windows)
 * Fitur: Safe Schema Migration, Atomic File Persistence, Auto-Backup ZIP/DB, Audit Trail, Brankas Arsip.
 */

const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const { PROVINCES, resolveProvinceFromKabupaten, resolveProvinceFromPorsiPrefix } = require('./wilayah');

class DatabaseManager {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.dbPath = path.join(dataDir, 'nusuktrack.db');
    this.vaultDir = path.join(dataDir, 'vault');
    this.backupDir = path.join(dataDir, 'backups');
    this.exportDir = path.join(dataDir, 'exports');
    this.db = null;
    this.SQL = null;
  }

  async init() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.vaultDir, { recursive: true });
    fs.mkdirSync(this.backupDir, { recursive: true });
    fs.mkdirSync(this.exportDir, { recursive: true });

    const unpackedWasm = path.join(__dirname.replace('app.asar', 'app.asar.unpacked'), 'sql-wasm.wasm');
    const localWasm = path.join(__dirname, 'sql-wasm.wasm');
    let sqlConfig;
    if (fs.existsSync(unpackedWasm)) {
      sqlConfig = { wasmBinary: fs.readFileSync(unpackedWasm) };
    } else if (fs.existsSync(localWasm)) {
      sqlConfig = { wasmBinary: fs.readFileSync(localWasm) };
    }
    this.SQL = await initSqlJs(sqlConfig);
    if (fs.existsSync(this.dbPath)) {
      const buffer = fs.readFileSync(this.dbPath);
      this.db = new this.SQL.Database(buffer);
    } else {
      this.db = new this.SQL.Database();
    }

    this.runMigrations();
    this.repairMissingProvinces();
    this.save();
    return this;
  }

  /**
   * Memperbaiki otomatis baris lama yang provinsi_code = 0 menggunakan kamus kabupaten/singkatan
   * (misal JAKPUS/JAKSEL) atau fallback 2 digit awal Nomor Porsi SISKOHAT.
   */
  repairMissingProvinces() {
    const missingMaster = this.all('SELECT nomor_porsi, kabupaten FROM master_jamaah WHERE provinsi_code = 0');
    let fixed = 0;
    for (const r of missingMaster) {
      const provObj =
        resolveProvinceFromKabupaten(r.kabupaten) ||
        resolveProvinceFromPorsiPrefix(r.nomor_porsi);
      if (provObj && provObj.code > 0) {
        this.run('UPDATE master_jamaah SET provinsi_code = ?, provinsi_label = ? WHERE nomor_porsi = ?', [
          provObj.code,
          provObj.label,
          r.nomor_porsi
        ]);
        fixed++;
      }
    }

    const missingLogs = this.all('SELECT id, nomor_porsi, kabupaten FROM perbaikan_logs WHERE provinsi_code = 0');
    for (const l of missingLogs) {
      const m = this.get('SELECT provinsi_code, provinsi_label FROM master_jamaah WHERE nomor_porsi = ?', [l.nomor_porsi]);
      const provObj =
        (m && Number(m.provinsi_code) > 0 ? { code: Number(m.provinsi_code), label: m.provinsi_label } : null) ||
        resolveProvinceFromKabupaten(l.kabupaten) ||
        resolveProvinceFromPorsiPrefix(l.nomor_porsi);
      if (provObj && provObj.code > 0) {
        this.run('UPDATE perbaikan_logs SET provinsi_code = ?, provinsi_label = ? WHERE id = ?', [
          provObj.code,
          provObj.label,
          l.id
        ]);
      }
    }
    return fixed;
  }

  runMigrations() {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS master_jamaah (
        nomor_porsi TEXT PRIMARY KEY,
        kloter TEXT DEFAULT '',
        nama TEXT NOT NULL,
        nomor_paspor TEXT DEFAULT '',
        provinsi_code INTEGER DEFAULT 0,
        provinsi_label TEXT DEFAULT '',
        kabupaten TEXT DEFAULT '',
        status_nusuk TEXT DEFAULT 'BELUM_PROSES',
        status_perbaikan TEXT DEFAULT 'NONE',
        assigned_petugas TEXT DEFAULT '',
        assigned_date TEXT DEFAULT '',
        perbaikan_date TEXT DEFAULT '',
        last_error_code TEXT DEFAULT '',
        last_keterangan TEXT DEFAULT '',
        last_raw_status TEXT DEFAULT '',
        retry_count INTEGER DEFAULT 0,
        is_locked_terima INTEGER DEFAULT 0,
        terima_source TEXT DEFAULT '',
        terima_date TEXT DEFAULT '',
        last_batch_id TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_jamaah_prov ON master_jamaah(provinsi_code);
      CREATE INDEX IF NOT EXISTS idx_jamaah_status_nusuk ON master_jamaah(status_nusuk);
      CREATE INDEX IF NOT EXISTS idx_jamaah_status_perbaikan ON master_jamaah(status_perbaikan);
      CREATE INDEX IF NOT EXISTS idx_jamaah_kab ON master_jamaah(kabupaten);

      CREATE TABLE IF NOT EXISTS batch_robot (
        batch_id TEXT PRIMARY KEY,
        jenis_batch TEXT NOT NULL,
        provinsi_code INTEGER DEFAULT 0,
        kabupaten_filter TEXT DEFAULT '',
        label_pc TEXT DEFAULT '',
        export_filename TEXT DEFAULT '',
        total_keluar INTEGER DEFAULT 0,
        total_kembali INTEGER DEFAULT 0,
        status_batch TEXT DEFAULT 'OPEN',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS batch_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        batch_id TEXT NOT NULL,
        nomor_porsi TEXT NOT NULL,
        is_returned INTEGER DEFAULT 0,
        hasil_status TEXT DEFAULT '',
        returned_at TEXT DEFAULT '',
        UNIQUE(batch_id, nomor_porsi)
      );

      CREATE INDEX IF NOT EXISTS idx_batch_items_batch ON batch_items(batch_id);
      CREATE INDEX IF NOT EXISTS idx_batch_items_porsi ON batch_items(nomor_porsi);

      CREATE TABLE IF NOT EXISTS import_vault (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        file_hash TEXT UNIQUE NOT NULL,
        original_filename TEXT NOT NULL,
        stored_filename TEXT NOT NULL,
        stored_path TEXT NOT NULL,
        tipe_import TEXT NOT NULL,
        batch_id TEXT DEFAULT '',
        total_rows INTEGER DEFAULT 0,
        inserted_rows INTEGER DEFAULT 0,
        updated_rows INTEGER DEFAULT 0,
        skipped_rows INTEGER DEFAULT 0,
        protected_rows INTEGER DEFAULT 0,
        error_rows INTEGER DEFAULT 0,
        aktor TEXT DEFAULT 'Admin Laporan',
        imported_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS status_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nomor_porsi TEXT NOT NULL,
        jalur TEXT NOT NULL,
        status_lama TEXT DEFAULT '',
        status_baru TEXT NOT NULL,
        sumber TEXT DEFAULT '',
        keterangan TEXT DEFAULT '',
        aktor TEXT DEFAULT '',
        vault_id INTEGER DEFAULT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_history_porsi ON status_history(nomor_porsi);
      CREATE INDEX IF NOT EXISTS idx_history_date ON status_history(created_at);

      CREATE TABLE IF NOT EXISTS perbaikan_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nomor_porsi TEXT NOT NULL,
        petugas TEXT NOT NULL,
        provinsi_code INTEGER DEFAULT 0,
        provinsi_label TEXT DEFAULT '',
        kabupaten TEXT DEFAULT '',
        status_hasil TEXT NOT NULL,
        keterangan TEXT DEFAULT '',
        tanggal_kerja TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_perbaikan_tgl ON perbaikan_logs(tanggal_kerja);
      CREATE INDEX IF NOT EXISTS idx_perbaikan_petugas ON perbaikan_logs(petugas);

      CREATE TABLE IF NOT EXISTS precheck_errors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        vault_id INTEGER,
        row_index INTEGER,
        raw_porsi TEXT,
        nama TEXT,
        nomor_paspor TEXT,
        kabupaten TEXT,
        provinsi_label TEXT,
        alasan TEXT,
        created_at TEXT NOT NULL
      );
    `);

    // Seed default settings jika belum ada
    const defaults = {
      schema_version: '1',
      siskohat_cutoff_time: '08:05',
      auto_sync_tolak_verifikasi: 'true',
      petugas_list: JSON.stringify(['Budi Santoso', 'Rina Kartika', 'Ahmad Fauzi', 'Dewi Lestari']),
      backup_folder: this.backupDir,
      update_github_owner: 'Ark41661',
      update_github_repo: 'nusuktrack-desktop',
      update_auto_check_internet: 'true',
      lan_port: '8484'
    };

    for (const [k, v] of Object.entries(defaults)) {
      this.run('INSERT OR IGNORE INTO app_meta (key, value) VALUES (?, ?)', [k, v]);
    }
  }

  save() {
    if (!this.db) return;
    const data = this.db.export();
    const buffer = Buffer.from(data);
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, this.dbPath);
  }

  run(sql, params = []) {
    this.db.run(sql, params);
  }

  all(sql, params = []) {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  }

  get(sql, params = []) {
    const rows = this.all(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  getSetting(key, fallback = '') {
    const row = this.get('SELECT value FROM app_meta WHERE key = ?', [key]);
    return row ? row.value : fallback;
  }

  setSetting(key, value) {
    this.run('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)', [key, String(value)]);
    this.save();
  }

  getAllSettings() {
    const rows = this.all('SELECT key, value FROM app_meta');
    const obj = {};
    for (const r of rows) obj[r.key] = r.value;
    return obj;
  }

  createBackup(targetDir = null) {
    this.save();
    const destDir = targetDir && fs.existsSync(targetDir) ? targetDir : this.backupDir;
    fs.mkdirSync(destDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `nusuktrack-backup-${stamp}.db`;
    const destPath = path.join(destDir, filename);
    fs.copyFileSync(this.dbPath, destPath);
    this.setSetting('last_backup_at', new Date().toISOString());
    this.setSetting('last_backup_file', destPath);
    return { filename, path: destPath, sizeBytes: fs.statSync(destPath).size };
  }

  getProvincesSummary() {
    const aggRows = this.all(`
      SELECT
        provinsi_code,
        COUNT(*) AS total_master,
        SUM(CASE WHEN status_nusuk IN ('TOLAK_VERIFIKASI','TERIMA_NUSUK','TOLAK_NUSUK','GAGAL_CEK') THEN 1 ELSE 0 END) AS data_masuk,
        SUM(CASE WHEN status_nusuk = 'TOLAK_VERIFIKASI' THEN 1 ELSE 0 END) AS tolak_verifikasi,
        SUM(CASE WHEN status_nusuk = 'TERIMA_NUSUK' THEN 1 ELSE 0 END) AS terima_nusuk,
        SUM(CASE WHEN status_nusuk = 'TOLAK_NUSUK' THEN 1 ELSE 0 END) AS tolak_nusuk,
        SUM(CASE WHEN status_nusuk = 'GAGAL_CEK' THEN 1 ELSE 0 END) AS gagal_cek,
        SUM(CASE WHEN status_nusuk = 'BELUM_PROSES' THEN 1 ELSE 0 END) AS belum_proses,
        SUM(CASE WHEN status_nusuk = 'PROSES_ROBOT' THEN 1 ELSE 0 END) AS proses_robot
      FROM master_jamaah
      GROUP BY provinsi_code
    `);

    const byCode = new Map();
    for (const r of aggRows) byCode.set(Number(r.provinsi_code), r);

    const rows = PROVINCES.map((p) => {
      const m = byCode.get(p.code) || {};
      const totalMaster = Number(m.total_master || 0);
      const belumProsesTotal = Number(m.belum_proses || 0) + Number(m.proses_robot || 0);
      const sudahTrial = Number(m.data_masuk || 0);
      return {
        no: p.code,
        provinsi_code: p.code,
        provinsi: p.label,
        total_master: totalMaster,
        // Data Masuk = acuan total Data Master (sudah diproses maupun belum diproses)
        data_masuk: totalMaster,
        sudah_trial: sudahTrial,
        tolak_verifikasi: Number(m.tolak_verifikasi || 0),
        terima_nusuk: Number(m.terima_nusuk || 0),
        tolak_nusuk: Number(m.tolak_nusuk || 0),
        gagal_cek: Number(m.gagal_cek || 0),
        belum_proses: belumProsesTotal,
        proses_robot: Number(m.proses_robot || 0)
      };
    });

    const totals = rows.reduce(
      (acc, r) => {
        acc.total_master += r.total_master;
        acc.data_masuk += r.data_masuk;
        acc.sudah_trial += r.sudah_trial;
        acc.tolak_verifikasi += r.tolak_verifikasi;
        acc.terima_nusuk += r.terima_nusuk;
        acc.tolak_nusuk += r.tolak_nusuk;
        acc.gagal_cek += r.gagal_cek;
        acc.belum_proses += r.belum_proses;
        acc.proses_robot += r.proses_robot;
        return acc;
      },
      {
        total_master: 0,
        data_masuk: 0,
        sudah_trial: 0,
        tolak_verifikasi: 0,
        terima_nusuk: 0,
        tolak_nusuk: 0,
        gagal_cek: 0,
        belum_proses: 0,
        proses_robot: 0
      }
    );

    const today = new Date().toISOString().slice(0, 10);
    const deltaToday = this.all(
      `
      SELECT terima_source, COUNT(*) AS cnt
      FROM master_jamaah
      WHERE status_nusuk = 'TERIMA_NUSUK' AND terima_date = ?
      GROUP BY terima_source
    `,
      [today]
    );

    const delta = { total: 0, AWAL: 0, RETRY: 0, PERBAIKAN: 0 };
    for (const d of deltaToday) {
      const k = d.terima_source || 'AWAL';
      delta[k] = (delta[k] || 0) + Number(d.cnt);
      delta.total += Number(d.cnt);
    }

    return { rows, totals, delta };
  }
}

module.exports = { DatabaseManager };
