import React, { useState } from 'react';
import { UploadCloud, CheckCircle2, AlertTriangle, Download, Trash2, ChevronDown, ChevronUp } from 'lucide-react';
import { apiPostForm, apiPostJson, downloadFileFromApi } from '../api';
import InfoTip from '../components/InfoTip';

const ROUTE_META = {
  MASTER_ENTRY: {
    label: 'Data Baru (SISKOHAT)',
    badge: 'bg-slate-100 text-slate-700 border-slate-200'
  },
  PASCA_ROBOT: {
    label: 'Hasil Proses Robot',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200'
  },
  PERBAIKAN: {
    label: 'Laporan Tim Perbaikan',
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200'
  }
};

export default function SmartImportPage({ provinces, showToast, onDataChanged, onNavigate }) {
  const [scanning, setScanning] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [scannedItems, setScannedItems] = useState([]);
  const [commitResults, setCommitResults] = useState([]);
  const [defaultTanggal, setDefaultTanggal] = useState(new Date().toISOString().slice(0, 10));
  const [expandedOptions, setExpandedOptions] = useState({});

  const handleScanFiles = async (fileList) => {
    if (!fileList || fileList.length === 0) return;
    const allFiles = Array.from(fileList);
    setScanning(true);
    setCommitResults([]);
    const collected = [];
    const CHUNK_SIZE = 10;

    try {
      for (let i = 0; i < allFiles.length; i += CHUNK_SIZE) {
        const chunk = allFiles.slice(i, i + CHUNK_SIZE);
        setProgressText(`Membaca file ${Math.min(i + chunk.length, allFiles.length)} dari ${allFiles.length}...`);
        const fd = new FormData();
        chunk.forEach((f) => fd.append('files', f));
        const res = await apiPostForm('/api/smart-import/scan', fd);
        const enriched = (res.scans || []).map((s) => ({
          ...s,
          provinsi_code: '',
          tanggal: defaultTanggal,
          allow_duplicate_file: false
        }));
        collected.push(...enriched);
        setScannedItems([...collected]);
      }
      showToast(`${collected.length} file berhasil dibaca. Silakan periksa ringkasannya lalu klik Simpan.`);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setScanning(false);
      setProgressText('');
    }
  };

  const updateItem = (scanId, patch) => {
    setScannedItems((prev) => prev.map((it) => (it.scanId === scanId ? { ...it, ...patch } : it)));
  };

  const removeItem = (scanId) => {
    setScannedItems((prev) => prev.filter((it) => it.scanId !== scanId));
  };

  const toggleOption = (scanId) => {
    setExpandedOptions((prev) => ({ ...prev, [scanId]: !prev[scanId] }));
  };

  const handleCommitAll = async () => {
    const validItems = scannedItems.filter((it) => it.scanId && !it.error);
    if (validItems.length === 0) return;
    setCommitting(true);
    const allResults = [];
    const CHUNK_SIZE = 5;

    try {
      for (let i = 0; i < validItems.length; i += CHUNK_SIZE) {
        const chunk = validItems.slice(i, i + CHUNK_SIZE);
        setProgressText(`Menyimpan file ${Math.min(i + chunk.length, validItems.length)} dari ${validItems.length}...`);
        const res = await apiPostJson('/api/smart-import/commit', {
          items: chunk.map((it) => ({
            scanId: it.scanId,
            targetRoute: it.targetRoute,
            provinsi_code: it.provinsi_code ? Number(it.provinsi_code) : 0,
            tanggal: it.tanggal || defaultTanggal,
            allow_duplicate_file: it.allow_duplicate_file
          }))
        });
        allResults.push(...(res.results || []));
      }
      setCommitResults(allResults);
      const okCount = allResults.filter((r) => r.ok).length;
      setScannedItems([]);
      showToast(`${okCount} dari ${allResults.length} file berhasil disimpan ke aplikasi.`);
      onDataChanged();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setCommitting(false);
      setProgressText('');
    }
  };

  const handleDownloadPraRobotFromVault = async (vaultId, filename) => {
    try {
      const fname = await downloadFileFromApi(
        `/api/pra-robot/import-vault/${vaultId}/export-pra-robot`,
        `SIAP_ROBOT_${filename}`
      );
      showToast(`File Excel siap robot berhasil diunduh: ${fname}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDownloadMissingBatch = async (batchId) => {
    try {
      const fname = await downloadFileFromApi(
        `/api/pra-robot/batches/${batchId}/download?missing=true`,
        `SUSULAN_${batchId}.xlsx`
      );
      showToast(`Data yang belum kembali berhasil diunduh: ${fname}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center">
            Import File Excel
            <InfoTip
              text="Anda boleh memasukkan 1 atau banyak file Excel sekaligus (SISKOHAT, hasil robot, maupun laporan tim perbaikan) dalam urutan apa pun. Aplikasi otomatis mengenali jenis file, mencegah data ganda, melengkapi kolom kosong, dan melindungi data yang sudah Terima Nusuk."
              align="left"
            />
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Cukup pilih file Excel Anda — aplikasi otomatis memilah dan menggabungkan tanpa data ganda
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs bg-white border border-slate-200 rounded-xl px-3 py-2">
          <span className="text-slate-500">Tanggal Laporan</span>
          <input
            type="date"
            value={defaultTanggal}
            onChange={(e) => setDefaultTanggal(e.target.value)}
            className="font-medium text-slate-800 outline-none"
          />
          <InfoTip text="Digunakan sebagai tanggal pencatatan bila file yang di-import adalah Laporan Tim Perbaikan." align="right" />
        </div>
      </div>

      {/* Kotak Pilih File Bersih */}
      <label className="block bg-white border-2 border-dashed border-slate-300 hover:border-emerald-500 hover:bg-emerald-50/20 rounded-2xl p-10 text-center cursor-pointer transition">
        <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-3">
          <UploadCloud className="w-6 h-6" />
        </div>
        <div className="text-sm font-bold text-slate-900">
          {scanning ? progressText || 'Sedang membaca isi file Excel...' : 'Klik untuk Memilih File Excel'}
        </div>
        <div className="text-xs text-slate-500 mt-1">
          Mendukung Excel modern (.xlsx), Excel 97–2003 (.xls), dan CSV — bisa pilih banyak file sekaligus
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

      {/* Kartu Preview File */}
      {scannedItems.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-800">
              Siap Disimpan ({scannedItems.length} file)
            </h2>
            <button
              disabled={committing}
              onClick={handleCommitAll}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm inline-flex items-center gap-2 transition disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              {committing ? progressText || 'Menyimpan...' : 'Simpan Semua File'}
            </button>
          </div>

          <div className="space-y-3">
            {scannedItems.map((it, idx) => {
              const meta = ROUTE_META[it.targetRoute] || ROUTE_META.MASTER_ENTRY;
              const isOpen = Boolean(expandedOptions[it.scanId]);
              return (
                <div key={it.scanId || idx} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="font-semibold text-sm text-slate-900 truncate">{it.filename}</span>
                      {!it.error && (
                        <span className={`px-2.5 py-0.5 rounded-full border font-semibold ${meta.badge}`}>
                          {meta.label}
                        </span>
                      )}
                      {it.preview?.sheetsRead?.length > 1 && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                          {it.preview.sheetsRead.length} sheet dibaca
                          <InfoTip text={`Sheet yang dibaca: ${it.preview.sheetsRead.join(', ')}${it.preview.skippedSheets?.length ? `. Dilewati (bukan tabel data): ${it.preview.skippedSheets.join(', ')}` : ''}`} />
                        </span>
                      )}
                      {it.preview?.provincesFound?.length > 0 && (
                        <span className="text-slate-500">
                          &bull; {it.preview.provincesFound.join(', ')}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!it.error && it.scanId && (
                        <button
                          onClick={() => toggleOption(it.scanId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-slate-500 hover:bg-slate-100 font-medium"
                        >
                          Ubah Tujuan
                          {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      {it.scanId && (
                        <button
                          onClick={() => removeItem(it.scanId)}
                          className="text-slate-400 hover:text-rose-600 p-1"
                          title="Hapus dari daftar"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {it.error ? (
                    <div className="text-rose-600 font-medium flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{it.error}</span>
                    </div>
                  ) : (
                    it.preview && (
                      <>
                        {/* Ringkasan Angka Simpel & Ramah */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div className="p-2.5 rounded-xl bg-slate-50">
                            <div className="text-[11px] text-slate-500">Total Baris</div>
                            <div className="text-base font-bold tabular-nums text-slate-900">
                              {it.preview.totalRows.toLocaleString('id-ID')}
                            </div>
                          </div>
                          <div className="p-2.5 rounded-xl bg-emerald-50/70">
                            <div className="text-[11px] text-emerald-700 flex items-center">
                              Data Baru
                              <InfoTip text="Jumlah Nomor Porsi baru yang belum pernah tersimpan sebelumnya." />
                            </div>
                            <div className="text-base font-bold tabular-nums text-emerald-700">
                              +{(it.preview.newToDb || 0).toLocaleString('id-ID')}
                            </div>
                          </div>
                          <div className="p-2.5 rounded-xl bg-indigo-50/70">
                            <div className="text-[11px] text-indigo-700 flex items-center">
                              Diperbarui
                              <InfoTip text="Data yang statusnya diperbarui menjadi lebih baik atau dilengkapi kolom kosongnya." />
                            </div>
                            <div className="text-base font-bold tabular-nums text-indigo-700">
                              +{((it.preview.willUpgradeStatus || 0) + (it.preview.willEnrichFields || 0)).toLocaleString('id-ID')}
                            </div>
                          </div>
                          <div className="p-2.5 rounded-xl bg-slate-50">
                            <div className="text-[11px] text-slate-500 flex items-center">
                              Sudah Ada (Aman)
                              <InfoTip text="Data yang sudah tercatat dan otomatis dilewati agar tidak menjadi ganda." align="right" />
                            </div>
                            <div className="text-base font-bold tabular-nums text-slate-600">
                              {(it.preview.alreadySameOrBetter || 0).toLocaleString('id-ID')}
                            </div>
                          </div>
                        </div>

                        {/* Rincian 1 baris isi file */}
                        <div className="text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
                          {it.targetRoute === 'PASCA_ROBOT' && (
                            <>
                              <span>Terima Nusuk: <strong className="text-emerald-700">{it.preview.terima}</strong></span>
                              <span>Tolak Nusuk: <strong className="text-amber-600">{it.preview.tolak}</strong></span>
                              <span>Gagal Cek: <strong className="text-rose-600">{it.preview.gagal}</strong></span>
                              {it.preview.tolakVerifikasi > 0 && (
                                <span>Tolak Verifikasi: <strong className="text-indigo-600">{it.preview.tolakVerifikasi}</strong></span>
                              )}
                              {it.preview.belumAdaStatus > 0 && (
                                <span>Belum Proses: <strong>{it.preview.belumAdaStatus}</strong></span>
                              )}
                            </>
                          )}
                          {it.targetRoute === 'PERBAIKAN' && (
                            <>
                              <span>Edit Paspor: <strong className="text-emerald-700">{it.preview.editPaspor}</strong></span>
                              <span>Tolak Paspor: <strong className="text-amber-600">{it.preview.tolakPaspor}</strong></span>
                              {it.preview.perbTolakVerif > 0 && (
                                <span>Tolak Verifikasi: <strong className="text-indigo-600">{it.preview.perbTolakVerif}</strong></span>
                              )}
                              {it.preview.petugasFound.length > 0 && (
                                <span>Petugas: <strong>{it.preview.petugasFound.join(', ')}</strong></span>
                              )}
                            </>
                          )}
                          {it.targetRoute === 'MASTER_ENTRY' && (
                            <>
                              <span>Data valid: <strong className="text-emerald-700">{it.preview.validMaster}</strong></span>
                              {it.preview.autoFix9Digit > 0 && (
                                <span>Perbaikan otomatis angka 0 di depan: <strong className="text-indigo-700">{it.preview.autoFix9Digit}</strong></span>
                              )}
                              {it.preview.formatErrors > 0 && (
                                <span>Data tidak lengkap: <strong className="text-rose-600">{it.preview.formatErrors}</strong></span>
                              )}
                            </>
                          )}
                        </div>

                        {it.alreadyInVault && (
                          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={it.allow_duplicate_file}
                              onChange={(e) => updateItem(it.scanId, { allow_duplicate_file: e.target.checked })}
                              className="accent-amber-600"
                            />
                            <span>File yang sama pernah dimasukkan sebelumnya — centang jika tetap ingin memproses ulang</span>
                          </label>
                        )}

                        {/* Opsi Ubah Manual (Terlipat Secara Default) */}
                        {isOpen && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-slate-100">
                            <label className="space-y-1">
                              <span className="text-slate-500 font-medium block">Jenis File</span>
                              <select
                                value={it.targetRoute}
                                onChange={(e) => updateItem(it.scanId, { targetRoute: e.target.value })}
                                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium"
                              >
                                <option value="MASTER_ENTRY">Data Baru (SISKOHAT)</option>
                                <option value="PASCA_ROBOT">Hasil Proses Robot</option>
                                <option value="PERBAIKAN">Laporan Tim Perbaikan</option>
                              </select>
                            </label>
                            <label className="space-y-1">
                              <span className="text-slate-500 font-medium block">Provinsi (jika belum tertulis di file)</span>
                              <select
                                value={it.provinsi_code}
                                onChange={(e) => updateItem(it.scanId, { provinsi_code: e.target.value })}
                                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
                              >
                                <option value="">Otomatis dari isi file</option>
                                {provinces.map((p) => (
                                  <option key={p.code} value={p.code}>
                                    {p.code}. {p.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>
                        )}
                      </>
                    )
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Ringkasan Hasil Setelah Disimpan */}
      {commitResults.length > 0 && (
        <div className="bg-white border border-emerald-200 rounded-2xl p-5 space-y-3 text-xs">
          <div className="text-sm font-bold text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            Data Berhasil Disimpan
          </div>
          <div className="space-y-2">
            {commitResults.map((r, i) => (
              <div
                key={i}
                className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                  r.ok ? 'bg-slate-50 border-slate-200' : 'bg-rose-50 border-rose-200'
                }`}
              >
                <div className="space-y-1">
                  <div className="font-semibold text-slate-900">{r.filename}</div>
                  <div className={r.ok ? 'text-slate-600' : 'text-rose-700 font-medium'}>
                    {r.ok ? r.summaryText : r.error}
                  </div>
                  {(r.batchReconciliation || []).map((br) =>
                    br.missing > 0 ? (
                      <div key={br.batch_id} className="flex items-center gap-2 pt-1 text-rose-700 font-medium">
                        <span>Perhatian: {br.missing} data dari kiriman {br.batch_id} belum ada hasilnya.</span>
                        <button
                          onClick={() => handleDownloadMissingBatch(br.batch_id)}
                          className="underline font-bold"
                        >
                          Unduh {br.missing} Data Susulan
                        </button>
                      </div>
                    ) : null
                  )}
                </div>
                {r.ok && r.targetRoute === 'MASTER_ENTRY' && r.stats?.inserted > 0 && (
                  <button
                    onClick={() => handleDownloadPraRobotFromVault(r.vaultId, r.filename)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" /> Unduh Format Siap Robot
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              onClick={() => onNavigate('dashboard')}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold"
            >
              Lihat Rekap Provinsi
            </button>
            <button
              onClick={() => onNavigate('perbaikan')}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold"
            >
              Buka Tim Perbaikan
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
