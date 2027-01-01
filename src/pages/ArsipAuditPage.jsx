import React, { useEffect, useState, useCallback } from 'react';
import { Search, Download, ShieldCheck, Clock } from 'lucide-react';
import { apiGet, downloadFileFromApi } from '../api';

export default function ArsipAuditPage({ refreshTick, showToast }) {
  const [vaultFiles, setVaultFiles] = useState([]);
  const [query, setQuery] = useState('');
  const [searchResult, setSearchResult] = useState({ jamaah: [], history: [] });
  const [selectedJamaah, setSelectedJamaah] = useState(null);

  const loadVault = useCallback(async () => {
    try {
      const res = await apiGet('/api/vault/files');
      setVaultFiles(res.files || []);
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    loadVault();
  }, [loadVault, refreshTick]);

  const handleSearch = async (e) => {
    e?.preventDefault();
    if (!query.trim()) return;
    try {
      const res = await apiGet(`/api/audit/search?q=${encodeURIComponent(query.trim())}`);
      setSearchResult(res);
      setSelectedJamaah(res.jamaah?.[0] || null);
      if (!res.jamaah?.length) {
        showToast('Nomor Porsi / Nama / Paspor tidak ditemukan.', 'warning');
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSelectJamaah = async (j) => {
    setSelectedJamaah(j);
    try {
      const res = await apiGet(`/api/audit/${encodeURIComponent(j.nomor_porsi)}/history`);
      setSearchResult((prev) => ({ ...prev, history: res.history || [] }));
    } catch {
      // ignore
    }
  };

  const handleDownloadVault = async (f) => {
    try {
      await downloadFileFromApi(`/api/vault/files/${f.id}/download`, f.original_filename);
      showToast(`File arsip asli ${f.original_filename} berhasil diunduh.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Brankas Arsip File (File Vault) &amp; Audit Trail</h1>
        <p className="text-xs text-slate-500">
          Setiap file Excel yang pernah masuk disalin otomatis agar tidak pernah hilang. Lacak riwayat status lengkap tiap jamaah.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Audit Trail Lookup */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-800">Lacak Riwayat Jamaah (Audit Trail)</h2>
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ketik Nomor Porsi (10 digit), Nama, atau Nomor Paspor..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs outline-none focus:border-emerald-500"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              Lacak
            </button>
          </form>

          {searchResult.jamaah.length > 1 && (
            <div className="flex flex-wrap gap-1.5 text-xs">
              {searchResult.jamaah.map((j) => (
                <button
                  key={j.nomor_porsi}
                  onClick={() => handleSelectJamaah(j)}
                  className={`px-2.5 py-1 rounded-lg border font-mono ${
                    selectedJamaah?.nomor_porsi === j.nomor_porsi
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  {j.nomor_porsi} — {j.nama}
                </button>
              ))}
            </div>
          )}

          {selectedJamaah ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                <div className="font-bold text-slate-900">
                  {selectedJamaah.nama} &bull; Porsi: <span className="font-mono">{selectedJamaah.nomor_porsi}</span>
                </div>
                <div className="text-slate-600">
                  Paspor: <span className="font-mono">{selectedJamaah.nomor_paspor || '-'}</span> &bull;{' '}
                  {selectedJamaah.provinsi_label || '-'} — {selectedJamaah.kabupaten || '-'}
                </div>
                <div className="pt-1 flex flex-wrap gap-1.5">
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                    Nusuk: {selectedJamaah.status_nusuk} {selectedJamaah.is_locked_terima ? '(Terkunci)' : ''}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold">
                    Perbaikan: {selectedJamaah.status_perbaikan}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 font-mono">
                    Retry: {selectedJamaah.retry_count}x
                  </span>
                </div>
              </div>

              <ol className="relative border-l-2 border-slate-200 ml-2.5 space-y-3.5 pl-5 text-xs max-h-[340px] overflow-y-auto">
                {searchResult.history.map((h) => (
                  <li key={h.id}>
                    <span className="absolute -left-[7px] w-3 h-3 rounded-full bg-emerald-500 border-2 border-white" />
                    <div className="font-semibold text-slate-800">
                      [{h.jalur}] {h.status_lama ? `${h.status_lama} → ` : ''}{h.status_baru}
                    </div>
                    <div className="text-slate-500">{h.keterangan || h.sumber}</div>
                    <div className="text-[11px] text-slate-400 font-mono inline-flex items-center gap-1 mt-0.5">
                      <Clock className="w-3 h-3" /> {h.created_at?.replace('T', ' ').slice(0, 19)} &bull; {h.aktor}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
              Masukkan Nomor Porsi atau Nama untuk melihat seluruh riwayat pergerakan data dari SISKOHAT hingga Terima Nusuk.
            </div>
          )}
        </div>

        {/* File Vault */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-800">Brankas Arsip File Excel ({vaultFiles.length})</h2>
            <span className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" /> Anti-Duplikat Hash
            </span>
          </div>

          <div className="space-y-2 max-h-[450px] overflow-y-auto pr-1 text-xs">
            {vaultFiles.length === 0 ? (
              <div className="p-8 text-center text-slate-400 border border-dashed border-slate-200 rounded-xl">
                Belum ada file yang di-import. Semua file Excel yang Anda masukkan akan diarsipkan otomatis di sini.
              </div>
            ) : (
              vaultFiles.map((f) => (
                <div
                  key={f.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-slate-800 truncate">{f.original_filename}</div>
                    <div className="text-slate-500 mt-0.5">
                      <span className="font-semibold text-slate-700">{f.tipe_import}</span> &bull; {f.total_rows} baris &bull;{' '}
                      {f.imported_at?.replace('T', ' ').slice(0, 16)}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      Hash: {String(f.file_hash || '').slice(0, 12)}... &bull; Baru:{f.inserted_rows} Update:{f.updated_rows} Dilindungi:{f.protected_rows}
                    </div>
                  </div>
                  <button
                    onClick={() => handleDownloadVault(f)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" /> Ambil
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
