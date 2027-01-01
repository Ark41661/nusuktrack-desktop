/**
 * Mesin Parsing Pra-Robot, Pasca-Robot & Tim Perbaikan Paspor
 * Mendukung auto-deteksi nama kolom (Kode Porsi / Nomor Porsi) dan aturan klasifikasi teks nyata robot.
 */

const { normalizeText } = require('./wilayah');

const DEFAULT_PARSING_RULES = {
  terimaKeywords: ['PASPOR VALID', 'TERIMA NUSUK', 'VALID'],
  tolakKeywords: ['PASPOR TIDAK VALID', 'TOLAK NUSUK', 'TIDAK VALID', 'SCAN ULANG'],
  gagalKeywords: ['GAGAL CEK', 'UPLOAD FILE GAGAL', 'TIDAK SIAP', 'TIMEOUT', 'GAGAL'],
  verifikasiKeywords: ['TOLAK VERIFIKASI', 'PASFOTO', 'PAS FOTO', '1 SUKU KATA', 'SATU SUKU KATA', 'ENDORS', 'BIOVISA']
};

/**
 * Normalisasi nomor porsi agar leading zero tidak hilang, dan cek validitas 10 digit.
 */
function sanitizeNomorPorsi(raw) {
  if (raw === null || raw === undefined) return '';
  let str = String(raw).trim();
  // Jika dari Excel dibaca angka ilmiah atau ada .0
  if (/^\d+\.0+$/.test(str)) {
    str = str.replace(/\.0+$/, '');
  }
  return str.replace(/\s+/g, '');
}

function validatePreCheck(row) {
  const errors = [];
  let porsi = sanitizeNomorPorsi(row.nomor_porsi);
  let autoPaddedZero = false;

  if (!porsi) {
    errors.push('Nomor Porsi kosong');
  } else if (/^\d{9}$/.test(porsi)) {
    // Auto-fix: jika 9 digit (angka 0 di depan hilang oleh Excel), otomatis jadikan 10 digit ("0" & noporsi)
    porsi = `0${porsi}`;
    autoPaddedZero = true;
  } else if (!/^\d{10}$/.test(porsi)) {
    errors.push(`Nomor Porsi tidak 9/10 digit (${porsi.length} karakter: "${porsi}")`);
  }

  const nama = String(row.nama || '').trim();
  if (!nama) {
    errors.push('Nama jamaah kosong');
  }

  const paspor = String(row.nomor_paspor || '').trim();
  if (!paspor) {
    errors.push('Nomor Paspor kosong');
  }

  return {
    valid: errors.length === 0,
    nomor_porsi: porsi,
    autoPaddedZero,
    errors
  };
}

/**
 * Ekstrak Error Number (misal: Error Number 01026036) dari keterangan robot.
 */
function extractErrorCode(keterangan) {
  const text = String(keterangan || '');
  const match = text.match(/Error\s*Number\s*[:#-]?\s*(\d+)/i);
  if (match) return match[1];
  if (/Error\s*:/i.test(text)) return 'GENERIC_ERROR';
  if (/Halaman upload paspor tidak siap/i.test(text)) return 'HALAMAN_TIDAK_SIAP';
  if (/Upload file gagal/i.test(text)) return 'UPLOAD_GAGAL';
  return '';
}

/**
 * Ekstrak jumlah percobaan & durasi detik dari keterangan PASPOR VALID.
 * Contoh: "Terbaca di percobaan 3 (PNG 600x400 + ketajaman & kontras) - 56 dtk"
 */
function extractValidMetrics(keterangan) {
  const text = String(keterangan || '');
  const attemptMatch = text.match(/percobaan\s*(\d+)/i);
  const durMatch = text.match(/-\s*(\d+)\s*dtk/i);
  return {
    attempt: attemptMatch ? Number(attemptMatch[1]) : null,
    durationSec: durMatch ? Number(durMatch[1]) : null
  };
}

/**
 * Klasifikasi status hasil robot ke 4 kategori resmi Rekap Provinsi:
 * TERIMA_NUSUK | TOLAK_NUSUK | GAGAL_CEK | TOLAK_VERIFIKASI | UNKNOWN
 */
function classifyRobotResult(rawStatus, rawKeterangan, rules = DEFAULT_PARSING_RULES) {
  const statusUpper = normalizeText(rawStatus);
  const ketUpper = normalizeText(rawKeterangan);
  const combined = `${statusUpper} ${ketUpper}`;

  // 1. Cek Tolak Verifikasi terlebih dahulu (spesifik: pasfoto, 1 suku kata, biovisa)
  for (const kw of rules.verifikasiKeywords || DEFAULT_PARSING_RULES.verifikasiKeywords) {
    if (combined.includes(kw.toUpperCase())) {
      return {
        status_nusuk: 'TOLAK_VERIFIKASI',
        error_code: extractErrorCode(rawKeterangan) || 'VERIFIKASI',
        metrics: {}
      };
    }
  }

  // 2. Cek PASPOR TIDAK VALID / TOLAK NUSUK (harus sebelum VALID agar 'TIDAK VALID' tidak kena 'VALID')
  if (
    statusUpper.includes('TIDAK VALID') ||
    statusUpper.includes('TOLAK NUSUK') ||
    statusUpper === 'DITOLAK'
  ) {
    return {
      status_nusuk: 'TOLAK_NUSUK',
      error_code: extractErrorCode(rawKeterangan),
      metrics: {}
    };
  }

  // 3. Cek PASPOR VALID / TERIMA NUSUK
  if (
    statusUpper.includes('PASPOR VALID') ||
    statusUpper.includes('TERIMA NUSUK') ||
    statusUpper === 'VALID' ||
    statusUpper === 'TERIMA'
  ) {
    return {
      status_nusuk: 'TERIMA_NUSUK',
      error_code: '',
      metrics: extractValidMetrics(rawKeterangan)
    };
  }

  // 4. Cek GAGAL CEK
  for (const kw of rules.gagalKeywords || DEFAULT_PARSING_RULES.gagalKeywords) {
    if (combined.includes(kw.toUpperCase())) {
      return {
        status_nusuk: 'GAGAL_CEK',
        error_code: extractErrorCode(rawKeterangan),
        metrics: {}
      };
    }
  }

  // Fallback jika status kosong namun keterangan mengandung SCAN ULANG
  if (ketUpper.includes('SCAN ULANG')) {
    return {
      status_nusuk: 'TOLAK_NUSUK',
      error_code: extractErrorCode(rawKeterangan),
      metrics: {}
    };
  }

  return {
    status_nusuk: 'UNKNOWN',
    error_code: extractErrorCode(rawKeterangan),
    metrics: {}
  };
}

/**
 * Klasifikasi status hasil kerja Tim Perbaikan Paspor:
 * EDIT_PASPOR | TOLAK_PASPOR | TOLAK_VERIFIKASI | PROSES_PERBAIKAN
 */
function classifyPerbaikanStatus(rawStatus, rawKeterangan = '') {
  const combined = normalizeText(`${rawStatus} ${rawKeterangan}`);
  if (!combined) return 'PROSES_PERBAIKAN';

  if (
    combined.includes('TOLAK VERIFIKASI') ||
    combined.includes('PASFOTO') ||
    combined.includes('PAS FOTO') ||
    combined.includes('1 SUKU KATA') ||
    combined.includes('SATU SUKU KATA') ||
    combined.includes('ENDORS') ||
    combined.includes('BIOVISA')
  ) {
    return 'TOLAK_VERIFIKASI';
  }
  if (
    combined.includes('TOLAK PASPOR') ||
    combined.includes('TOLAK (') ||
    combined.includes('TOLAK') ||
    combined.includes('HOLO') ||
    combined.includes('UPLOAD ULANG') ||
    combined.includes('KANWIL') ||
    combined.includes('TIDAK BISA DIPERBAIKI') ||
    combined.includes('BEDA DATA')
  ) {
    return 'TOLAK_PASPOR';
  }
  if (
    combined.includes('EDIT') ||
    combined.includes('PERBAIK') ||
    combined.includes('SELESAI') ||
    combined.includes('OK')
  ) {
    return 'EDIT_PASPOR';
  }
  return 'PROSES_PERBAIKAN';
}

/**
 * Auto-mapping nama kolom header Excel ke field internal.
 * Presisi terhadap format 25 kolom SISKOHAT mentah (Propinsi, Nomor Paspor vs Paspor/Tgl Paspor Expired,
 * Status vs Status Lunas, Petugas vs Petugas Verifikasi) maupun format Pra-Robot & Laporan Harian.
 */
function detectColumnMap(headers) {
  const map = {};
  headers.forEach((rawHeader, index) => {
    const h = normalizeText(rawHeader);
    if (!h) return;

    if (h.includes('PORSI')) {
      if (map.nomor_porsi === undefined) map.nomor_porsi = index;
    } else if (h === 'KLOTER' || h.includes('KLOTER')) {
      map.kloter = index;
    } else if (h === 'NAMA' || h === 'NAMA JAMAAH' || h === 'NAMA LENGKAP') {
      map.nama = index;
    } else if (h === 'NOMOR PASPOR' || h === 'NO PASPOR' || h === 'NO. PASPOR' || h === 'NO_PASPOR') {
      map.nomor_paspor = index;
    } else if (h === 'KABUPATEN' || h === 'KAB/KOTA' || h === 'KABUPATEN/KOTA' || h === 'KOTA') {
      map.kabupaten = index;
    } else if (h === 'PROPINSI' || h === 'PROVINSI' || h === 'PROV') {
      map.provinsi = index;
    } else if (h === 'PETUGAS' || h === 'OPERATOR' || h === 'STAF') {
      map.petugas = index;
    } else if (h === 'STATUS' || h === 'STATUS ROBOT' || h === 'STATUS HARIAN') {
      map.status = index;
    } else if (h === 'KETERANGAN' || h === 'CATATAN' || h === 'KET') {
      map.keterangan = index;
    } else if (h === 'NIK') {
      map.nik = index;
    } else if (h === 'FOTO') {
      map.foto = index;
    } else if (h === 'ENDORSEMENT') {
      map.endorsement = index;
    } else if (h === 'BIOVISA') {
      map.biovisa = index;
    } else if (h === 'VERIFIKASI') {
      map.verifikasi = index;
    }
  });

  // Fallback jika file tidak punya header 'NOMOR PASPOR' melainkan hanya 'PASPOR' (bukan file 25 kolom SISKOHAT)
  if (map.nomor_paspor === undefined) {
    headers.forEach((rawHeader, index) => {
      const h = normalizeText(rawHeader);
      if (h === 'PASPOR') map.nomor_paspor = index;
    });
  }

  return map;
}

module.exports = {
  DEFAULT_PARSING_RULES,
  sanitizeNomorPorsi,
  validatePreCheck,
  extractErrorCode,
  extractValidMetrics,
  classifyRobotResult,
  classifyPerbaikanStatus,
  detectColumnMap
};
