import React, { useState } from 'react';
import { Sparkles, UploadCloud, CheckCircle2, AlertTriangle, Download, ArrowRight, Trash2 } from 'lucide-react';
import { apiPostForm, apiPostJson, downloadFileFromApi } from '../api';

const ROUTE_META = {
  MASTER_ENTRY: {
    label: 'Entry Data Master (SISKOHAT)',
    desc: 'Disimpan dulu sebagai Data Master dipegang sistem (tidak wajib langsung export Pra-Robot).',
    badge: 'bg-slate-100 text-slate-800 border-slate-300'
  },
  PASCA_ROBOT: {
    label: 'Hasil Pasca-Robot',
    desc: 'Status Terima/Tolak/Gagal langsung masuk Rekap Provinsi; baris kosong tetap dipegang di Data Master.',
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-300'
  },
  PERBAIKAN: {
    label: 'Laporan Tim Perbaikan Paspor',
    desc: 'Masuk ke Laporan Harian Petugas (Edit Paspor, Tolak Paspor Kanwil, Tolak Verifikasi).',
    badge: 'bg-indigo-50 text-indigo-800 border-indigo-300'
  }
};

export default function SmartImportPage({ provinces, showToast, onDataChanged, onNavigate }) {
  const [scanning, setScanning] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [scannedItems, setScannedItems] = useState([]);
  const [commitResults, setCommitResults] = useState([]);
  const [defaultTanggal, setDefaultTanggal] = useState(new Date().toISOString().slice(0, 10));

  const handleScanFiles = async (fileList) => {
    if (!fileList || fileList.length === 0) return;
    setScanning(true);
    setCommitResults([]);
    try {
      const fd = new FormData();
      Array.from(fileList).forEach((f) => fd.append('files', f));
      const res = await apiPostForm('/api/smart-import/scan', fd);
      const enriched = (res.scans || []).map((s) => ({
        ...s,
        provinsi_code: '',
        tanggal: defaultTanggal,
        allow_duplicate_file: false
      }));
      setScannedItems(enriched);
      showToast(`Selesai memindai ${enriched.length} file! Periksa hasil deteksi di bawah lalu klik Proses & Simpan.`);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setScanning(false);
    }
  };

  const updateItem = (scanId, patch) => {
    setScannedItems((prev) => prev.map((it) => (it.scanId === scanId ? { ...it, ...patch } : it)));
  };

  const removeItem = (scanId) => {
    setScannedItems((prev) => prev.filter((it) => it.scanId !== scanId));
  };

  const handleCommitAll = async () => {
    const validItems = scannedItems.filter((it) => it.scanId && !it.error);
    if (validItems.length === 0) return;
    setCommitting(true);
    try {
      const res = await apiPostJson('/api/smart-import/commit', {
        items: validItems.map((it) => ({
          scanId: it.scanId,
          targetRoute: it.targetRoute,
          provinsi_code: it.provinsi_code ? Number(it.provinsi_code) : 0,
          tanggal: it.tanggal || defaultTanggal,
          allow_duplicate_file: it.allow_duplicate_file
        }))
      });
      setCommitResults(res.results || []);
      const okCount = (res.results || []).filter((r) => r.ok).length;
      setScannedItems([]);
      showToast(`Berhasil memproses otomatis ${okCount} file ke jalur yang sesuai!`);
      onDataChanged();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setCommitting(false);
    }
  };

  const handleDownloadPraRobotFromVault = async (vaultId, filename) => {
    try {
      const fname = await downloadFileFromApi(
        `/api/pra-robot/import-vault/${vaultId}/export-pra-robot`,
        `PRA_ROBOT_${filename}`
      );
      showToast(`Berhasil download Excel Pra-Robot: ${fname}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-emerald-600" />
            Import Pintar (Scan &amp; Pilah Otomatis)
          </h1>
          <p className="text-xs text-slate-500">
            Cukup masukkan file Excel apa saja (.xlsx / .xls 97-2003 / .csv). Aplikasi otomatis mengenali apakah itu <strong>Entry Data Master</strong>, <strong>Hasil Pasca-Robot</strong>, atau <strong>Laporan Perbaikan Petugas</strong>!
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs bg-white border border-slate-200 rounded-lg px-3 py-1.5">
          <span className="text-slate-500">Tanggal Laporan Perbaikan:</span>
          <input
            type="date"
            value={defaultTanggal}
            onChange={(e) => setDefaultTanggal(e.target.value)}
            className="font-mono font-semibold text-slate-800 outline-none"
          />
        </div>
      </div>

      {/* Big Friendly Dropzone */}
      <label className="block bg-white border-2 border-dashed border-emerald-400 hover:border-emerald-600 hover:bg-emerald-50/30 rounded-2xl p-8 text-center cursor-pointer transition shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto mb-3">
          <UploadCloud className="w-6 h-6" />
        </div>
        <div className="text-base font-bold text-slate-900">
          {scanning ? 'Sedang memindai struktur kolom & isi file Excel...' : 'Pilih 1 atau Banyak File Excel Sekaligus (Semua Jenis)'}
        </div>
        <div className="text-xs text-slate-500 mt-1 max-w-xl mx-auto">
          Anda bisa melempar <strong>banyak file dari seminggu terakhir dalam urutan acak</strong> sekaligus! Sistem otomatis menggabungkan tanpa duplikat, melengkapi kolom kosong, dan selalu mempertahankan status paling valid (tidak pernah turun status).
        </div>
        <input
          type="file"
          multiple
          accept=".xlsx,.xls,.csv"
          disabled={scanning || committing}
          onChange={(e) => {
            handleScanFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
      </label>

      {/* Scanned Preview Cards */}
      {scannedItems.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-800">
              Hasil Scan Otomatis ({scannedItems.length} file siap diproses)
            </h2>
            <button
              disabled={committing}
              onClick={handleCommitAll}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm inline-flex items-center gap-2 disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              {committing ? 'Memproses & Menyimpan...' : `Proses & Simpan ${scannedItems.filter((x) => !x.error).length} File Sekarang`}
            </button>
          </div>

          <div className="space-y-3">
            {scannedItems.map((it, idx) => {
              const meta = ROUTE_META[it.targetRoute] || ROUTE_META.MASTER_ENTRY;
              return (
                <div
                  key={it.scanId || idx}
                  className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-sm text-slate-900">{it.filename}</span>
                        {!it.error && (
                          <span className={`px-2.5 py-0.5 rounded-full border font-bold ${meta.badge}`}>
                            Terdeteksi: {meta.label}
                          </span>
                        )}
                      </div>
                      {it.error ? (
                        <div className="text-rose-600 font-semibold flex items-center gap-1">
                          <AlertTriangle className="w-4 h-4" /> {it.error}
                        </div>
                      ) : (
                        <p className="text-slate-500">{it.reason} — {meta.desc}</p>
                      )}
                    </div>

                    {it.scanId && (
                      <button
                        onClick={() => removeItem(it.scanId)}
                        className="text-slate-400 hover:text-rose-600 p-1"
                        title="Batalkan file ini"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {!it.error && it.preview && (
                    <>
                      {/* Smart Diff vs Database (menjawab: mana data baru/hilang, naik status, lengkapi kolom, duplikat!) */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200">
                          <div className="text-[11px] text-emerald-700">Data Baru / Terlompati</div>
                          <div className="text-base font-bold font-mono text-emerald-800">+{it.preview.newToDb || 0}</div>
                        </div>
                        <div className="p-2 rounded-lg bg-indigo-50 border border-indigo-200">
                          <div className="text-[11px] text-indigo-700">Naik / Update Status</div>
                          <div className="text-base font-bold font-mono text-indigo-800">+{it.preview.willUpgradeStatus || 0}</div>
                        </div>
                        <div className="p-2 rounded-lg bg-sky-50 border border-sky-200">
                          <div className="text-[11px] text-sky-700">Lengkapi Kolom Kosong</div>
                          <div className="text-base font-bold font-mono text-sky-800">+{it.preview.willEnrichFields || 0}</div>
                        </div>
                        <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                          <div className="text-[11px] text-slate-500">Duplikat Aman (Skip)</div>
                          <div className="text-base font-bold font-mono text-slate-700">{it.preview.alreadySameOrBetter || 0}</div>
                        </div>
                      </div>

                      {/* Preview Numbers */}
                      <div className="flex flex-wrap gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5 font-mono">
                        <span>Total Baris: <strong>{it.preview.totalRows}</strong></span>
                        {it.targetRoute === 'MASTER_ENTRY' && (
                          <>
                            <span className="text-emerald-700">&bull; Valid: <strong>{it.preview.validMaster}</strong></span>
                            <span className="text-indigo-700">&bull; Auto-Fix 9→10 Digit: <strong>{it.preview.autoFix9Digit}</strong></span>
                            {it.preview.formatErrors > 0 && (
                              <span className="text-rose-600">&bull; Error Format: <strong>{it.preview.formatErrors}</strong></span>
                            )}
                          </>
                        )}
                        {it.targetRoute === 'PASCA_ROBOT' && (
                          <>
                            <span className="text-emerald-700">&bull; Terima: <strong>{it.preview.terima}</strong></span>
                            <span className="text-amber-600">&bull; Tolak: <strong>{it.preview.tolak}</strong></span>
                            <span className="text-rose-600">&bull; Gagal: <strong>{it.preview.gagal}</strong></span>
                            <span className="text-indigo-600">&bull; Verif: <strong>{it.preview.tolakVerifikasi}</strong></span>
                            {it.preview.belumAdaStatus > 0 && (
                              <span className="text-slate-600">&bull; Kosong (dipegang di Master): <strong>{it.preview.belumAdaStatus}</strong></span>
                            )}
                          </>
                        )}
                        {it.targetRoute === 'PERBAIKAN' && (
                          <>
                            <span className="text-emerald-700">&bull; Edit Paspor: <strong>{it.preview.editPaspor}</strong></span>
                            <span className="text-amber-600">&bull; Tolak Paspor: <strong>{it.preview.tolakPaspor}</strong></span>
                            <span className="text-indigo-600">&bull; Tolak Verif: <strong>{it.preview.perbTolakVerif}</strong></span>
                            {it.preview.petugasFound.length > 0 && (
                              <span className="font-sans text-slate-600">&bull; Petugas: <strong>{it.preview.petugasFound.join(', ')}</strong></span>
                            )}
                          </>
                        )}
                        {it.preview.provincesFound.length > 0 && (
                          <span className="font-sans text-slate-600">&bull; Wilayah: <strong>{it.preview.provincesFound.join(', ')}</strong></span>
                        )}
                      </div>

                      {/* Override Controls */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-1">
                        <label className="space-y-1">
                          <span className="text-slate-500 font-medium block">Tujuan Import (bisa ubah manual)</span>
                          <select
                            value={it.targetRoute}
                            onChange={(e) => updateItem(it.scanId, { targetRoute: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                          >
                            <option value="MASTER_ENTRY">Entry Data Master (SISKOHAT)</option>
                            <option value="PASCA_ROBOT">Hasil Pasca-Robot</option>
                            <option value="PERBAIKAN">Laporan Tim Perbaikan</option>
                          </select>
                        </label>

                        <label className="space-y-1">
                          <span className="text-slate-500 font-medium block">Provinsi Fallback (opsional)</span>
                          <select
                            value={it.provinsi_code}
                            onChange={(e) => updateItem(it.scanId, { provinsi_code: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                          >
                            <option value="">-- Otomatis dari Isi File --</option>
                            {provinces.map((p) => (
                              <option key={p.code} value={p.code}>
                                {p.code}. {p.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <div className="flex items-end">
                          {it.alreadyInVault ? (
                            <label className="inline-flex items-center gap-2 p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 cursor-pointer w-full">
                              <input
                                type="checkbox"
                                checked={it.allow_duplicate_file}
                                onChange={(e) => updateItem(it.scanId, { allow_duplicate_file: e.target.checked })}
                                className="accent-amber-600"
                              />
                              <span>File pernah masuk — centang untuk import ulang</span>
                            </label>
                          ) : (
                            <div className="text-emerald-700 font-medium py-2">
                              File baru • siap diarsipkan ke Brankas
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Commit Results */}
      {commitResults.length > 0 && (
        <div className="bg-white border border-emerald-200 rounded-xl p-4 shadow-sm space-y-3 text-xs">
          <h2 className="text-sm font-bold text-emerald-800 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" /> Ringkasan Proses Import Pintar
          </h2>
          <div className="space-y-2">
            {commitResults.map((r, i) => (
              <div
                key={i}
                className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                  r.ok ? 'bg-emerald-50/50 border-emerald-200' : 'bg-rose-50 border-rose-200'
                }`}
              >
                <div>
                  <div className="font-mono font-bold text-slate-900">{r.filename}</div>
                  <div className={r.ok ? 'text-slate-700 mt-0.5' : 'text-rose-700 font-semibold mt-0.5'}>
                    {r.ok ? r.summaryText : r.error}
                  </div>
                </div>
                {r.ok && r.targetRoute === 'MASTER_ENTRY' && r.stats?.inserted > 0 && (
                  <button
                    onClick={() => handleDownloadPraRobotFromVault(r.vaultId, r.filename)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" /> Export Pra-Robot (Opsional)
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              onClick={() => onNavigate('dashboard')}
              className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold inline-flex items-center gap-1"
            >
              Lihat Rekap 34 Provinsi <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => onNavigate('perbaikan')}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold inline-flex items-center gap-1"
            >
              Buka Tim Perbaikan <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
