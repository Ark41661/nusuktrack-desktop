import React, { useEffect, useState, useCallback } from 'react';
import { Search, Download, Clock } from 'lucide-react';
import { apiGet, downloadFileFromApi } from '../api';
import InfoTip from '../components/InfoTip';
import {
  labelStatusNusuk,
  labelStatusPerbaikan,
  badgeClassStatusNusuk,
  badgeClassStatusPerbaikan,
  TIPE_ARSIP_LABEL,
  formatDateTimeShort
} from '../utils/labels';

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
        showToast('Data jamaah tidak ditemukan.', 'warning');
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
      showToast(`Salinan file ${f.original_filename} berhasil diunduh.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const formatHistoryStatus = (jalur, code) => {
    if (!code) return '';
    return jalur === 'PERBAIKAN' ? labelStatusPerbaikan(code) : labelStatusNusuk(code);
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Arsip File &amp; Lacak Data Jamaah</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Cari riwayat status seorang jamaah atau unduh kembali file Excel asli yang pernah dimasukkan
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Lacak Data Jamaah */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-800 flex items-center">
            Lacak Riwayat Jamaah
            <InfoTip text="Masukkan Nomor Porsi, Nama, atau Nomor Paspor untuk melihat seluruh riwayat perubahan status jamaah dari awal sampai akhir." align="left" />
          </h2>
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari Nomor Porsi, Nama, atau Nomor Paspor..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs outline-none focus:border-emerald-500 focus:bg-white transition"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition"
            >
              Cari
            </button>
          </form>

          {searchResult.jamaah.length > 1 && (
            <div className="flex flex-wrap gap-1.5 text-xs">
              {searchResult.jamaah.map((j) => (
                <button
                  key={j.nomor_porsi}
                  onClick={() => handleSelectJamaah(j)}
                  className={`px-2.5 py-1 rounded-lg border transition ${
                    selectedJamaah?.nomor_porsi === j.nomor_porsi
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {j.nomor_porsi} — {j.nama}
                </button>
              ))}
            </div>
          )}

          {selectedJamaah ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                <div className="font-bold text-slate-900 text-sm">{selectedJamaah.nama}</div>
                <div className="text-slate-600">
                  No. Porsi: <span className="font-mono font-semibold">{selectedJamaah.nomor_porsi}</span> &bull; Paspor:{' '}
                  <span className="font-mono font-semibold">{selectedJamaah.nomor_paspor || '-'}</span>
                </div>
                <div className="text-slate-500">
                  {selectedJamaah.provinsi_label || '-'} &mdash; {selectedJamaah.kabupaten || '-'}
                </div>
                <div className="pt-1.5 flex flex-wrap gap-1.5">
                  <span className={`px-2.5 py-0.5 rounded-full border font-semibold ${badgeClassStatusNusuk(selectedJamaah.status_nusuk)}`}>
                    {labelStatusNusuk(selectedJamaah.status_nusuk)}
                  </span>
                  {selectedJamaah.status_perbaikan && selectedJamaah.status_perbaikan !== 'NONE' && (
                    <span className={`px-2.5 py-0.5 rounded-full border font-semibold ${badgeClassStatusPerbaikan(selectedJamaah.status_perbaikan)}`}>
                      Perbaikan: {labelStatusPerbaikan(selectedJamaah.status_perbaikan)}
                    </span>
                  )}
                </div>
              </div>

              <ol className="relative border-l-2 border-slate-200 ml-2.5 space-y-3.5 pl-5 text-xs max-h-[340px] overflow-y-auto">
                {searchResult.history.map((h) => (
                  <li key={h.id}>
                    <span className="absolute -left-[7px] w-3 h-3 rounded-full bg-emerald-500 border-2 border-white" />
                    <div className="font-semibold text-slate-800">
                      {h.status_lama
                        ? `${formatHistoryStatus(h.jalur, h.status_lama)} → ${formatHistoryStatus(h.jalur, h.status_baru)}`
                        : formatHistoryStatus(h.jalur, h.status_baru)}
                    </div>
                    <div className="text-slate-500">{h.keterangan || '-'}</div>
                    <div className="text-[11px] text-slate-400 inline-flex items-center gap-1 mt-0.5">
                      <Clock className="w-3 h-3" /> {formatDateTimeShort(h.created_at)}
                      {h.aktor ? ` • ${h.aktor}` : ''}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <div className="py-12 px-4 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
              Ketik Nomor Porsi atau Nama jamaah di kotak pencarian di atas.
            </div>
          )}
        </div>

        {/* Arsip File Excel */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-800 flex items-center">
            Arsip File Excel ({vaultFiles.length})
            <InfoTip text="Setiap file Excel yang Anda masukkan otomatis disimpan salinannya di sini. Jika file asli di komputer terhapus atau lupa ditaruh, Anda dapat mengunduhnya kembali." align="left" />
          </h2>

          <div className="space-y-2 max-h-[470px] overflow-y-auto pr-1 text-xs">
            {vaultFiles.length === 0 ? (
              <div className="py-12 px-4 text-center text-slate-400 border border-dashed border-slate-200 rounded-xl">
                Belum ada arsip file Excel.
              </div>
            ) : (
              vaultFiles.map((f) => (
                <div
                  key={f.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 truncate">{f.original_filename}</div>
                    <div className="text-slate-500 mt-0.5">
                      {TIPE_ARSIP_LABEL[f.tipe_import] || f.tipe_import} &bull; {Number(f.total_rows || 0).toLocaleString('id-ID')} baris &bull;{' '}
                      {formatDateTimeShort(f.imported_at)}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {f.inserted_rows > 0 ? `${f.inserted_rows} data baru` : '0 data baru'}
                      {f.updated_rows > 0 ? ` • ${f.updated_rows} diperbarui` : ''}
                    </div>
                  </div>
                  <button
                    onClick={() => handleDownloadVault(f)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold shrink-0 transition"
                  >
                    <Download className="w-3.5 h-3.5" /> Unduh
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
