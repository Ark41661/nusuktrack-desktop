import React, { useEffect, useState, useCallback } from 'react';
import { UploadCloud, ShieldCheck, AlertTriangle, Download } from 'lucide-react';
import { apiGet, apiPostForm, downloadFileFromApi } from '../api';

export default function PascaRobotPage({ provinces, refreshTick, showToast, onDataChanged }) {
  const [fallbackProv, setFallbackProv] = useState('');
  const [batchId, setBatchId] = useState('');
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [batches, setBatches] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [lastImport, setLastImport] = useState(null);
  const [wrongFileAlert, setWrongFileAlert] = useState('');
  const [recentRows, setRecentRows] = useState([]);
  const [statusFilter, setStatusFilter] = useState('ALL');

  const loadData = useCallback(async () => {
    try {
      const [bRes, rRes] = await Promise.all([
        apiGet('/api/pra-robot/batches'),
        apiGet(`/api/pasca-robot/recent?status=${statusFilter}&limit=100`)
      ]);
      setBatches(bRes.batches || []);
      setRecentRows(rRes.rows || []);
    } catch {
      // ignore offline
    }
  }, [statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshTick]);

  const handleMultiImport = async (fileList) => {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    setWrongFileAlert('');
    try {
      const fd = new FormData();
      Array.from(fileList).forEach((f) => fd.append('files', f));
      if (fallbackProv) fd.append('provinsi_code', fallbackProv);
      if (batchId) fd.append('batch_id', batchId);
      if (allowDuplicate) fd.append('allow_duplicate_file', 'true');

      const res = await apiPostForm('/api/pasca-robot/import', fd);
      setLastImport(res);
      const s = res.summary;
      showToast(
        `Import ${s.filesProcessed} file selesai! Terima: ${s.terima}, Tolak: ${s.tolak}, Gagal: ${s.gagal}, Verif: ${s.tolakVerifikasi} (${s.protectedFinalTerima} status final dilindungi).`
      );
      onDataChanged();
      loadData();
    } catch (err) {
      if (err.payload?.wrongFileType) {
        setWrongFileAlert(err.message);
        showToast(err.message, 'warning');
      } else {
        showToast(err.message, 'error');
      }
    } finally {
      setUploading(false);
    }
  };

  const handleExportMissing = async (bId) => {
    try {
      const fname = await downloadFileFromApi(`/api/pra-robot/batches/${bId}/download?missing=true`, `SUSULAN_${bId}.xlsx`);
      showToast(`Berhasil export data hilang: ${fname}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const badgeForStatus = (st) => {
    if (st === 'TERIMA_NUSUK') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (st === 'TOLAK_NUSUK') return 'bg-amber-50 text-amber-700 border-amber-200';
    if (st === 'GAGAL_CEK') return 'bg-rose-50 text-rose-700 border-rose-200';
    if (st === 'TOLAK_VERIFIKASI') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    return 'bg-slate-100 text-slate-600 border-slate-200';
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Pasca-Robot: Import Massal Hasil &amp; Rekonsiliasi Pintar</h1>
        <p className="text-xs text-slate-500">
          Pilih banyak file Excel hasil dari berbagai PC robot sekaligus. Sistem otomatis memetakan PASPOR VALID, PASPOR TIDAK VALID, GAGAL CEK, dan TOLAK VERIFIKASI.
        </p>
      </div>

      {wrongFileAlert && (
        <div className="bg-amber-50 border-2 border-amber-400 rounded-xl p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">Upload Ditolak Otomatis (Perlindungan Anti Salah File)</div>
            <p className="mt-0.5">{wrongFileAlert}</p>
          </div>
        </div>
      )}

      {/* Multi-file Upload Box */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-slate-600 font-medium">Kaitkan dengan Batch ID (opsional — otomatis terbaca dari nama file)</span>
            <select
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
            >
              <option value="">-- Deteksi Otomatis dari Nama File / Nomor Porsi --</option>
              {batches
                .filter((b) => b.status_batch !== 'CLOSED')
                .map((b) => (
                  <option key={b.batch_id} value={b.batch_id}>
                    {b.batch_id} — {b.label_pc} ({b.total_keluar} data)
                  </option>
                ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-slate-600 font-medium">Provinsi Fallback (jika data belum ada di master &amp; kabupaten tidak dikenal)</span>
            <select
              value={fallbackProv}
              onChange={(e) => setFallbackProv(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
            >
              <option value="">-- Otomatis dari Master / Kabupaten --</option>
              {provinces.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.code}. {p.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={allowDuplicate}
            onChange={(e) => setAllowDuplicate(e.target.checked)}
            className="accent-emerald-600"
          />
          <span>Izinkan import ulang file yang sama (status final TERIMA NUSUK tetap terlindungi)</span>
        </label>

        <label className="block border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-xl p-6 text-center cursor-pointer transition bg-slate-50/50">
          <UploadCloud className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
          <div className="text-sm font-semibold text-slate-800">
            {uploading ? 'Sedang memproses & merekonsiliasi file hasil robot...' : 'Pilih 1 atau Banyak File Excel Hasil Robot (.xlsx / .xls 97-2003 / .csv)'}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Semua file asli otomatis disalin ke Brankas Arsip (File Vault) &amp; dilindungi dari import ganda (Hash SHA-256)
          </div>
          <input
            type="file"
            multiple
            accept=".xlsx,.xls,.csv"
            disabled={uploading}
            onChange={(e) => {
              handleMultiImport(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />
        </label>
      </div>

      {/* Reconciliation Summary Cards */}
      {lastImport && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="bg-white border border-emerald-200 rounded-xl p-4 space-y-2 shadow-sm">
            <div className="flex items-center gap-2 font-bold text-emerald-700">
              <ShieldCheck className="w-4 h-4" />
              Ringkasan Parsing &amp; Proteksi
            </div>
            <div className="grid grid-cols-2 gap-1.5 font-mono">
              <div>Terima Nusuk: <strong className="text-emerald-700">{lastImport.summary.terima}</strong></div>
              <div>Tolak Nusuk: <strong className="text-amber-600">{lastImport.summary.tolak}</strong></div>
              <div>Gagal Cek: <strong className="text-rose-600">{lastImport.summary.gagal}</strong></div>
              <div>Tolak Verif: <strong className="text-indigo-600">{lastImport.summary.tolakVerifikasi}</strong></div>
            </div>
            <div className="pt-1 border-t border-slate-100 text-emerald-700 font-medium">
              Status Final TERIMA Dilindungi: {lastImport.summary.protectedFinalTerima} baris
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2 shadow-sm">
            <div className="font-bold text-slate-800">Status Per File ({lastImport.resultsPerFile.length})</div>
            <div className="space-y-1 max-h-28 overflow-y-auto">
              {lastImport.resultsPerFile.map((rf, i) => (
                <div key={i} className="flex justify-between gap-2">
                  <span className="truncate font-mono">{rf.filename}</span>
                  {rf.rejected ? (
                    <span className="text-rose-600 font-semibold shrink-0">Ditolak (Duplikat)</span>
                  ) : (
                    <span className="text-emerald-700 shrink-0">{rf.totalRows} baris</span>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-amber-200 rounded-xl p-4 space-y-2 shadow-sm">
            <div className="flex items-center gap-2 font-bold text-amber-700">
              <AlertTriangle className="w-4 h-4" />
              Rekonsiliasi Batch (Deteksi Data Hilang)
            </div>
            {lastImport.batchReconciliation.length === 0 ? (
              <p className="text-slate-500">Tidak ada Batch ID terkait (di-import sebagai update langsung).</p>
            ) : (
              lastImport.batchReconciliation.map((br) => (
                <div key={br.batch_id} className="space-y-1">
                  <div className="flex justify-between font-mono">
                    <strong>{br.batch_id}</strong>
                    <span>{br.total_kembali}/{br.total_keluar} kembali</span>
                  </div>
                  {br.missing > 0 ? (
                    <button
                      onClick={() => handleExportMissing(br.batch_id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" /> Export {br.missing} Data Hilang
                    </button>
                  ) : (
                    <span className="text-emerald-700 font-semibold">Lengkap 100%!</span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Recent Parsed Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-800">Data Hasil Parsing Robot Terbaru</h2>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {[
              { id: 'ALL', label: 'Semua' },
              { id: 'TERIMA_NUSUK', label: 'Terima Nusuk' },
              { id: 'TOLAK_NUSUK', label: 'Tolak Nusuk' },
              { id: 'GAGAL_CEK', label: 'Gagal Cek' },
              { id: 'TOLAK_VERIFIKASI', label: 'Tolak Verifikasi' }
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setStatusFilter(f.id)}
                className={`px-2.5 py-1 rounded-lg font-medium border ${
                  statusFilter === f.id
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-slate-700">
              <tr>
                <th className="py-2 px-3 text-left">Kode Porsi</th>
                <th className="py-2 px-3 text-left">Nama &amp; Paspor</th>
                <th className="py-2 px-3 text-left">Kabupaten → Provinsi</th>
                <th className="py-2 px-3 text-left">Status Asli Robot</th>
                <th className="py-2 px-3 text-left">Keterangan Robot</th>
                <th className="py-2 px-3 text-left">Status Aplikasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    Belum ada data hasil robot yang di-import.
                  </td>
                </tr>
              ) : (
                recentRows.map((r) => (
                  <tr key={r.nomor_porsi} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-800">{r.nomor_porsi}</td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900">{r.nama}</div>
                      <div className="font-mono text-slate-500">{r.nomor_paspor}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div>{r.kabupaten || '-'}</div>
                      <div className="text-slate-500">{r.provinsi_label || '(Belum dipetakan)'}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">{r.last_raw_status || '-'}</td>
                    <td className="py-2.5 px-3 text-slate-600 max-w-xs truncate" title={r.last_keterangan}>
                      {r.last_keterangan || '-'}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2 py-0.5 rounded-full border font-semibold ${badgeForStatus(r.status_nusuk)}`}>
                        {r.status_nusuk}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
