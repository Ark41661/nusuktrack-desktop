import React, { useEffect, useState, useCallback } from 'react';
import { Upload, Download, AlertTriangle, Layers } from 'lucide-react';
import { apiGet, apiPostForm, apiPostJson, downloadFileFromApi } from '../api';

export default function PraRobotPage({ provinces, refreshTick, showToast, onDataChanged }) {
  const [fallbackProv, setFallbackProv] = useState('');
  const [uploading, setUploading] = useState(false);
  const [importRes, setImportRes] = useState(null);
  const [wrongFileAlert, setWrongFileAlert] = useState('');

  // Batch splitter state
  const [jenisBatch, setJenisBatch] = useState('BARU');
  const [filterProv, setFilterProv] = useState('0');
  const [filterKab, setFilterKab] = useState('');
  const [batchLimit, setBatchLimit] = useState(3000);
  const [labelPc, setLabelPc] = useState('PC-ROBOT-01');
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
      // ignore initial offline
    }
  }, [filterProv, filterKab]);

  useEffect(() => {
    loadQueueAndBatches();
  }, [loadQueueAndBatches, refreshTick]);

  const handleImportSiskohat = async (file, allowDuplicate = false) => {
    if (!file) return;
    setUploading(true);
    setWrongFileAlert('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (fallbackProv) fd.append('provinsi_code', fallbackProv);
      if (allowDuplicate) fd.append('allow_duplicate_file', 'true');
      const res = await apiPostForm('/api/pra-robot/import-siskohat', fd);
      setImportRes(res);
      showToast(
        `Import SISKOHAT selesai: ${res.inserted} siap robot (${res.autoFixed9Digit || 0} auto-fix 9→10 digit), ${res.duplicateSkipped} duplikat dilewati, ${res.formatErrors} error.`
      );
      onDataChanged();
      loadQueueAndBatches();
    } catch (err) {
      if (err.payload?.wrongFileType) {
        setWrongFileAlert(err.message);
        showToast(err.message, 'warning');
      } else if (err.payload?.duplicateFile) {
        showToast(err.message, 'warning');
      } else {
        showToast(err.message, 'error');
      }
    } finally {
      setUploading(false);
    }
  };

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
      showToast(`Berhasil membuat & mengunduh ${res.batch_id} (${res.total_keluar} data) untuk ${labelPc}.`);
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

  const handleDownloadErrors = async () => {
    try {
      const q = importRes?.vaultId ? `?vault_id=${importRes.vaultId}` : '';
      await downloadFileFromApi(`/api/pra-robot/precheck-errors/export${q}`, 'ERROR_FORMAT_PRECHECK.xlsx');
      showToast('Daftar error format berhasil di-export.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDownloadConvertedPraRobot = async () => {
    if (!importRes?.vaultId) return;
    try {
      const fname = await downloadFileFromApi(
        `/api/pra-robot/import-vault/${importRes.vaultId}/export-pra-robot`,
        `PRA_ROBOT_${importRes.filename}`
      );
      showToast(`File hasil konversi Pra-Robot siap pakai berhasil diunduh: ${fname}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Entry Data Master &amp; Pra-Robot (Multi-PC Batch)</h1>
        <p className="text-xs text-slate-500">
          Simpan dulu data mentah SISKOHAT sebagai Data Master (tidak wajib langsung export Pra-Robot), atau pecah menjadi paket Batch Excel per PC saat siap dijalankan.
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Card 1: Import SISKOHAT */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-800">1. Import Excel Mentah SISKOHAT (25 Kolom / Standar)</h2>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold">
              Auto-Fix 9→10 Digit ("0"&amp;Porsi)
            </span>
          </div>

          <label className="block text-xs space-y-1">
            <span className="text-slate-600 font-medium">Provinsi Fallback (opsional — otomatis terbaca dari kolom Propinsi / Kabupaten)</span>
            <select
              value={fallbackProv}
              onChange={(e) => setFallbackProv(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 outline-none"
            >
              <option value="">-- Deteksi Otomatis dari Kolom Propinsi / Kabupaten --</option>
              {provinces.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.code}. {p.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-xl p-6 text-center cursor-pointer transition bg-slate-50/50">
            <Upload className="w-7 h-7 text-emerald-600 mx-auto mb-2" />
            <div className="text-sm font-semibold text-slate-800">
              {uploading ? 'Sedang konversi, auto-fix 9 digit & menyimpan...' : 'Pilih File Excel Mentah SISKOHAT (.xlsx / .xls 97-2003 / .csv)'}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Otomatis membaca format 25 kolom SISKOHAT (Kode Porsi, Nama, Nomor Paspor, Propinsi, Kabupaten) &amp; menambah &quot;0&quot; jika 9 digit
            </div>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={uploading}
              onChange={(e) => {
                handleImportSiskohat(e.target.files?.[0]);
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>

          {importRes && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3 text-xs">
              <div className="flex justify-between font-semibold text-slate-800">
                <span className="truncate">Hasil: {importRes.filename}</span>
                <span className="text-emerald-700 shrink-0">Arsip Vault Tersimpan</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                  <div className="text-slate-500">Siap Robot</div>
                  <div className="text-lg font-bold font-mono text-emerald-600">{importRes.inserted}</div>
                </div>
                <div className="bg-white border border-indigo-200 rounded-lg p-2.5">
                  <div className="text-slate-500">Auto-Fix 9→10</div>
                  <div className="text-lg font-bold font-mono text-indigo-600">{importRes.autoFixed9Digit || 0}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                  <div className="text-slate-500">Duplikat</div>
                  <div className="text-lg font-bold font-mono text-amber-600">{importRes.duplicateSkipped}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                  <div className="text-slate-500">Error Format</div>
                  <div className="text-lg font-bold font-mono text-rose-600">{importRes.formatErrors}</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {importRes.inserted > 0 && (
                  <button
                    onClick={handleDownloadConvertedPraRobot}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" /> Download Langsung Excel Pra-Robot ({importRes.inserted} data)
                  </button>
                )}
                {importRes.formatErrors > 0 && (
                  <button
                    onClick={handleDownloadErrors}
                    className="inline-flex items-center gap-1.5 text-rose-600 font-semibold hover:underline"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Export {importRes.formatErrors} Error Format
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Card 2: Batch Splitter */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-800">2. Pembuat Paket Excel Multi-PC (Batch Splitter)</h2>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
              Anti-Bentrok PC
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-600 font-medium">Sumber Antrean</span>
              <select
                value={jenisBatch}
                onChange={(e) => setJenisBatch(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50"
              >
                <option value="BARU">Data Baru Belum Proses ({queueStats.baru} data)</option>
                <option value="RETRY">Retry GAGAL CEK ({queueStats.retry} data)</option>
                <option value="EDIT_ULANG">Cek Ulang Hasil EDIT PASPOR ({queueStats.edit_ulang} data)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-600 font-medium">Label PC Robot Tujuan</span>
              <input
                type="text"
                value={labelPc}
                onChange={(e) => setLabelPc(e.target.value)}
                placeholder="PC-ROBOT-01"
                className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-600 font-medium">Filter Provinsi</span>
              <select
                value={filterProv}
                onChange={(e) => {
                  setFilterProv(e.target.value);
                  setFilterKab('');
                }}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50"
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
              <span className="text-slate-600 font-medium">Filter Kabupaten</span>
              <select
                value={filterKab}
                onChange={(e) => setFilterKab(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50"
              >
                <option value="">Semua Kabupaten</option>
                {(queueStats.kabupatenList || []).map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-600 font-medium">Jumlah Baris per Paket Excel</span>
              <span className="font-mono font-bold text-slate-900">{Number(batchLimit).toLocaleString('id-ID')} baris</span>
            </div>
            <input
              type="range"
              min="100"
              max="5000"
              step="100"
              value={batchLimit}
              onChange={(e) => setBatchLimit(Number(e.target.value))}
              className="w-full accent-emerald-600"
            />
          </div>

          <button
            disabled={creatingBatch}
            onClick={handleCreateAndDownloadBatch}
            className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-50"
          >
            <Layers className="w-4 h-4" />
            {creatingBatch ? 'Membuat Batch...' : 'Kunci Batch & Export Excel Pra-Robot'}
          </button>
        </div>
      </div>

      {/* Active Batches Monitoring Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div className="p-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-800">Pemantauan Batch Keluar ke PC Robot</h2>
          <span className="text-xs text-slate-500">Deteksi otomatis jika file hasil PC robot terpotong/belum kembali</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-100 border-b border-slate-200 text-slate-700">
              <tr>
                <th className="py-2 px-3 text-left">Batch ID</th>
                <th className="py-2 px-3 text-left">Jenis</th>
                <th className="py-2 px-3 text-left">PC Tujuan</th>
                <th className="py-2 px-3 text-right">Keluar</th>
                <th className="py-2 px-3 text-right">Kembali</th>
                <th className="py-2 px-3 text-left">Status</th>
                <th className="py-2 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Belum ada batch Pra-Robot yang dibuat.
                  </td>
                </tr>
              ) : (
                batches.map((b) => {
                  const missing = Math.max(0, Number(b.total_keluar) - Number(b.total_kembali));
                  return (
                    <tr key={b.batch_id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-800">{b.batch_id}</td>
                      <td className="py-2.5 px-3">{b.jenis_batch}</td>
                      <td className="py-2.5 px-3 font-mono">{b.label_pc}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{b.total_keluar}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{b.total_kembali}</td>
                      <td className="py-2.5 px-3">
                        {b.status_batch === 'CLOSED' ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                            Selesai 100%
                          </span>
                        ) : b.status_batch === 'PARTIAL' ? (
                          <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-semibold">
                            Kurang {missing} baris!
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
                            Menunggu Hasil
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-2">
                        <button
                          onClick={() => handleDownloadBatch(b.batch_id, false)}
                          className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 font-medium"
                        >
                          <Download className="w-3.5 h-3.5" /> File
                        </button>
                        {missing > 0 && b.total_kembali > 0 && (
                          <button
                            onClick={() => handleDownloadBatch(b.batch_id, true)}
                            className="inline-flex items-center gap-1 text-rose-600 hover:underline font-semibold"
                          >
                            Export {missing} Hilang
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
