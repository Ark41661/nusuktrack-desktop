import React, { useEffect, useState, useCallback } from 'react';
import { Download, Layers } from 'lucide-react';
import { apiGet, apiPostJson, downloadFileFromApi } from '../api';
import InfoTip from '../components/InfoTip';
import { JENIS_PAKET_LABEL } from '../utils/labels';

export default function PraRobotPage({ provinces, refreshTick, showToast, onDataChanged }) {
  const [jenisBatch, setJenisBatch] = useState('BARU');
  const [filterProv, setFilterProv] = useState('0');
  const [filterKab, setFilterKab] = useState('');
  const [batchLimit, setBatchLimit] = useState(3000);
  const [labelPc, setLabelPc] = useState('PC-1');
  const [queueStats, setQueueStats] = useState({ baru: 0, retry: 0, edit_ulang: 0, kabupatenList: [] });
  const [batches, setBatches] = useState([]);
  const [creatingBatch, setCreatingBatch] = useState(false);

  const loadQueueAndBatches = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (Number(filterProv) > 0) qs.set('provinsi_code', filterProv);
      if (filterKab) qs.set('kabupaten', filterKab);
      const [qData, bData] = await Promise.all([
        apiGet(`/api/pra-robot/queue-stats?${qs.toString()}`),
        apiGet('/api/pra-robot/batches')
      ]);
      setQueueStats(qData);
      setBatches(bData.batches || []);
    } catch {
      // ignore offline
    }
  }, [filterProv, filterKab]);

  useEffect(() => {
    loadQueueAndBatches();
  }, [loadQueueAndBatches, refreshTick]);

  const handleCreateAndDownloadBatch = async () => {
    setCreatingBatch(true);
    try {
      const res = await apiPostJson('/api/pra-robot/create-batch', {
        jenis_batch: jenisBatch,
        provinsi_code: Number(filterProv) || 0,
        kabupaten: filterKab,
        limit: Number(batchLimit) || 3000,
        label_pc: labelPc
      });
      await downloadFileFromApi(`/api/pra-robot/batches/${res.batch_id}/download`, res.export_filename);
      showToast(`File siap robot berhasil dibuat (${res.total_keluar.toLocaleString('id-ID')} data untuk ${labelPc}).`);
      onDataChanged();
      loadQueueAndBatches();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setCreatingBatch(false);
    }
  };

  const handleDownloadBatch = async (batchId, missingOnly = false) => {
    try {
      const fname = await downloadFileFromApi(
        `/api/pra-robot/batches/${batchId}/download${missingOnly ? '?missing=true' : ''}`,
        `${batchId}.xlsx`
      );
      showToast(`File ${fname} berhasil diunduh.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900 flex items-center">
          Siapkan Data untuk Robot
          <InfoTip
            text="Gunakan menu ini untuk membuat file Excel siap dijalankan di beberapa komputer sekaligus agar tidak ada komputer yang mengerjakan jamaah yang sama."
            align="left"
          />
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Bagi data menjadi file Excel per komputer dan pantau mana yang sudah selesai kembali
        </p>
      </div>

      {/* Ringkasan Antrean Siap Kirim */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-xs">
        <button
          onClick={() => setJenisBatch('BARU')}
          className={`p-4 rounded-2xl border text-left transition ${
            jenisBatch === 'BARU'
              ? 'bg-emerald-50/70 border-emerald-500'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-slate-500 font-medium">Data Baru Belum Dicek</div>
          <div className="text-2xl font-bold tabular-nums text-slate-900 mt-1">
            {queueStats.baru.toLocaleString('id-ID')}
          </div>
        </button>
        <button
          onClick={() => setJenisBatch('RETRY')}
          className={`p-4 rounded-2xl border text-left transition ${
            jenisBatch === 'RETRY'
              ? 'bg-rose-50/70 border-rose-400'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-slate-500 font-medium">Gagal Cek (Coba Lagi)</div>
          <div className="text-2xl font-bold tabular-nums text-rose-600 mt-1">
            {queueStats.retry.toLocaleString('id-ID')}
          </div>
        </button>
        <button
          onClick={() => setJenisBatch('EDIT_ULANG')}
          className={`p-4 rounded-2xl border text-left transition ${
            jenisBatch === 'EDIT_ULANG'
              ? 'bg-indigo-50/70 border-indigo-400'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-slate-500 font-medium">Selesai Edit Paspor (Cek Ulang)</div>
          <div className="text-2xl font-bold tabular-nums text-indigo-600 mt-1">
            {queueStats.edit_ulang.toLocaleString('id-ID')}
          </div>
        </button>
      </div>

      {/* Form Pembuat File Paket */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 text-xs">
        <div className="text-sm font-bold text-slate-800 flex items-center">
          Buat File Excel per Komputer
          <InfoTip text="Format file otomatis menyesuaikan kolom robot (Kode Porsi 10 digit rapi + Kabupaten + Provinsi)." align="left" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className="space-y-1">
            <span className="text-slate-500 font-medium block">Provinsi</span>
            <select
              value={filterProv}
              onChange={(e) => {
                setFilterProv(e.target.value);
                setFilterKab('');
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
            >
              <option value="0">Semua Provinsi</option>
              {provinces.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.code}. {p.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-slate-500 font-medium block">Kabupaten / Kota</span>
            <select
              value={filterKab}
              onChange={(e) => setFilterKab(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
            >
              <option value="">Semua Kabupaten</option>
              {(queueStats.kabupatenList || []).map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-slate-500 font-medium block">Nama Komputer</span>
            <input
              type="text"
              value={labelPc}
              onChange={(e) => setLabelPc(e.target.value)}
              placeholder="PC-1"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium"
            />
          </label>

          <label className="space-y-1">
            <span className="text-slate-500 font-medium block">Jumlah Data per File</span>
            <input
              type="number"
              min="50"
              max="10000"
              step="100"
              value={batchLimit}
              onChange={(e) => setBatchLimit(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 tabular-nums font-semibold"
            />
          </label>
        </div>

        <div className="flex justify-end">
          <button
            disabled={creatingBatch}
            onClick={handleCreateAndDownloadBatch}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-2 shadow-sm transition disabled:opacity-50"
          >
            <Layers className="w-4 h-4" />
            {creatingBatch ? 'Membuat File...' : `Buat & Unduh File Excel (${JENIS_PAKET_LABEL[jenisBatch]})`}
          </button>
        </div>
      </div>

      {/* Tabel Pantauan Kiriman */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-800 flex items-center">
            Daftar Kiriman ke Komputer Robot
            <InfoTip text="Jika hasil yang kembali lebih sedikit dari jumlah keluar (misal komputer sempat mati di tengah jalan), tombol Unduh Data Hilang akan otomatis muncul." align="left" />
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-3 text-left font-semibold">Kode Kiriman</th>
                <th className="py-2.5 px-3 text-left font-semibold">Jenis</th>
                <th className="py-2.5 px-3 text-left font-semibold">Komputer</th>
                <th className="py-2.5 px-3 text-right font-semibold">Keluar</th>
                <th className="py-2.5 px-3 text-right font-semibold">Kembali</th>
                <th className="py-2.5 px-3 text-left font-semibold">Keterangan</th>
                <th className="py-2.5 px-3 text-right font-semibold">Unduh</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Belum ada file paket yang dibuat.
                  </td>
                </tr>
              ) : (
                batches.map((b) => {
                  const missing = Math.max(0, Number(b.total_keluar) - Number(b.total_kembali));
                  return (
                    <tr key={b.batch_id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-800">{b.batch_id}</td>
                      <td className="py-2.5 px-3 text-slate-600">{JENIS_PAKET_LABEL[b.jenis_batch] || b.jenis_batch}</td>
                      <td className="py-2.5 px-3 text-slate-700">{b.label_pc}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{Number(b.total_keluar).toLocaleString('id-ID')}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{Number(b.total_kembali).toLocaleString('id-ID')}</td>
                      <td className="py-2.5 px-3">
                        {b.status_batch === 'CLOSED' ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                            Lengkap
                          </span>
                        ) : b.status_batch === 'PARTIAL' ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 font-semibold">
                            Kurang {missing} data
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                            Menunggu Hasil
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-3">
                        <button
                          onClick={() => handleDownloadBatch(b.batch_id, false)}
                          className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 font-medium"
                        >
                          <Download className="w-3.5 h-3.5" /> File Awal
                        </button>
                        {missing > 0 && b.total_kembali > 0 && (
                          <button
                            onClick={() => handleDownloadBatch(b.batch_id, true)}
                            className="text-rose-600 hover:underline font-semibold"
                          >
                            Unduh {missing} Kurang
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
