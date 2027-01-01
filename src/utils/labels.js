/**
 * Pemetaan kode internal menjadi label Bahasa Indonesia yang bersih & mudah dipahami pegawai kantor.
 */

export const STATUS_NUSUK_LABEL = {
  BELUM_PROSES: 'Belum Proses',
  PROSES_ROBOT: 'Sedang Diproses',
  TERIMA_NUSUK: 'Terima Nusuk',
  TOLAK_NUSUK: 'Tolak Nusuk',
  GAGAL_CEK: 'Gagal Cek',
  TOLAK_VERIFIKASI: 'Tolak Verifikasi'
};

export const STATUS_PERBAIKAN_LABEL = {
  NONE: '-',
  BELUM_DIBAGI: 'Belum Dibagi',
  PROSES_PERBAIKAN: 'Sedang Dikerjakan',
  EDIT_PASPOR: 'Edit Paspor',
  TOLAK_PASPOR: 'Tolak Paspor',
  TOLAK_VERIFIKASI: 'Tolak Verifikasi'
};

export const TIPE_ARSIP_LABEL = {
  SISKOHAT: 'Data Master (SISKOHAT)',
  HASIL_ROBOT: 'Hasil Robot',
  HASIL_PERBAIKAN: 'Laporan Perbaikan'
};

export const JENIS_PAKET_LABEL = {
  BARU: 'Data Baru',
  RETRY: 'Ulang Gagal Cek',
  EDIT_ULANG: 'Cek Ulang Edit Paspor'
};

export function labelStatusNusuk(code) {
  return STATUS_NUSUK_LABEL[code] || code || '-';
}

export function labelStatusPerbaikan(code) {
  return STATUS_PERBAIKAN_LABEL[code] || code || '-';
}

export function badgeClassStatusNusuk(code) {
  if (code === 'TERIMA_NUSUK') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (code === 'TOLAK_NUSUK') return 'bg-amber-50 text-amber-700 border-amber-200';
  if (code === 'GAGAL_CEK') return 'bg-rose-50 text-rose-700 border-rose-200';
  if (code === 'TOLAK_VERIFIKASI') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

export function badgeClassStatusPerbaikan(code) {
  if (code === 'EDIT_PASPOR') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (code === 'TOLAK_PASPOR') return 'bg-amber-50 text-amber-700 border-amber-200';
  if (code === 'TOLAK_VERIFIKASI') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  if (code === 'PROSES_PERBAIKAN') return 'bg-sky-50 text-sky-700 border-sky-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

export function formatDateTimeShort(iso) {
  if (!iso) return '-';
  return String(iso).replace('T', ' ').slice(0, 16);
}
