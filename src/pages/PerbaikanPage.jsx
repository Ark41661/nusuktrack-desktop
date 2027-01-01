import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Download, Upload, Users, FileWarning, Scale, CheckSquare, Square, ShieldAlert } from 'lucide-react';
import { apiGet, apiPostForm, apiPostJson, downloadFileFromApi } from '../api';

export default function PerbaikanPage({ provinces, refreshTick, showToast, onDataChanged }) {
  const [tanggal, setTanggal] = useState(new Date().toISOString().slice(0, 10));
  const [filterProv, setFilterProv] = useState('0');
  const [data, setData] = useState({
    queue: { belum_dibagi: 0, sedang_diproses: 0, siap_cek_ulang: 0, tolak_paspor_kanwil: 0 },
    dailyTotals: { all_data: 0, edit_paspor: 0, tolak_paspor: 0, tolak_verifikasi: 0 },
    rekapPetugas: [],
    rekapPerProvinsi: [],
    bebanHarianPetugas: [],
    detailRows: [],
    petugasList: []
  });

  // State Kalkulator Bagi Rata (Fair Split per 1 Provinsi, Multi-Kabupaten)
  const [provQueue, setProvQueue] = useState({ provincesWithQueue: [], selectedProvCode: 0, kabupatens: [] });
  const [fairProvCode, setFairProvCode] = useState(0);
  const [selectedKabs, setSelectedKabs] = useState([]);
  const [selectedPetugas, setSelectedPetugas] = useState([]);
  const [maxTotal, setMaxTotal] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [wrongFileAlert, setWrongFileAlert] = useState('');

  const loadOverview = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (tanggal) qs.set('tanggal', tanggal);
      if (Number(filterProv) > 0) qs.set('provinsi_code', filterProv);
      const res = await apiGet(`/api/perbaikan/overview?${qs.toString()}`);
      setData(res);
      if (selectedPetugas.length === 0 && res.petugasList?.length) {
        setSelectedPetugas(res.petugasList);
      }
    } catch (err) {
      showToast(`Gagal memuat antrean perbaikan: ${err.message}`, 'error');
    }
  }, [tanggal, filterProv, selectedPetugas.length, showToast]);

  const loadProvinceQueue = useCallback(async (targetCode = 0) => {
    try {
      const q = targetCode > 0 ? `?provinsi_code=${targetCode}` : '';
      const res = await apiGet(`/api/perbaikan/province-queue${q}`);
      setProvQueue(res);
      const code = targetCode > 0 ? targetCode : res.selectedProvCode || 0;
      setFairProvCode(code);
      setSelectedKabs((res.kabupatens || []).map((k) => k.kabupaten));
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    loadOverview();
    loadProvinceQueue(fairProvCode);
  }, [loadOverview, loadProvinceQueue, refreshTick]);

  const handleSelectFairProvince = (code) => {
    const num = Number(code);
    setFairProvCode(num);
    setMaxTotal('');
    loadProvinceQueue(num);
  };

  const toggleKab = (kabName) => {
    setSelectedKabs((prev) =>
      prev.includes(kabName) ? prev.filter((k) => k !== kabName) : [...prev, kabName]
    );
  };

  const togglePetugas = (name) => {
    setSelectedPetugas((prev) =>
      prev.includes(name) ? prev.filter((p) => p !== name) : [...prev, name]
    );
  };

  // Hitung live preview pembagian rata (Fair Split)
  const fairPreview = useMemo(() => {
    const availableTotal = (provQueue.kabupatens || [])
      .filter((k) => selectedKabs.includes(k.kabupaten))
      .reduce((acc, k) => acc + Number(k.total || 0), 0);

    const cappedTotal =
      maxTotal && Number(maxTotal) > 0 ? Math.min(availableTotal, Number(maxTotal)) : availableTotal;

    if (cappedTotal === 0 || selectedPetugas.length === 0) {
      return { availableTotal, cappedTotal, plan: [] };
    }

    // Urutkan petugas berdasarkan beban harian terkecil agar sisa (+1) masuk ke yang beban hariannya paling sedikit
    const loadMap = new Map();
    for (const b of data.bebanHarianPetugas || []) loadMap.set(b.petugas, Number(b.total || 0));
    const ordered = [...selectedPetugas].sort((a, b) => (loadMap.get(a) || 0) - (loadMap.get(b) || 0));

    const base = Math.floor(cappedTotal / ordered.length);
    const rem = cappedTotal % ordered.length;
    const plan = ordered.map((petugas, idx) => ({
      petugas,
      currentLoad: loadMap.get(petugas) || 0,
      addQty: base + (idx < rem ? 1 : 0)
    }));

    return { availableTotal, cappedTotal, plan };
  }, [provQueue.kabupatens, selectedKabs, maxTotal, selectedPetugas, data.bebanHarianPetugas]);

  const handleFairAssignAndExport = async () => {
    if (!fairProvCode || fairProvCode <= 0) {
      return showToast('Pilih tepat 1 Provinsi terlebih dahulu (1 laporan tidak boleh campur provinsi).', 'warning');
    }
    if (selectedKabs.length === 0) {
      return showToast('Centang minimal 1 Kabupaten/Kota.', 'warning');
    }
    if (selectedPetugas.length === 0) {
      return showToast('Centang minimal 1 Petugas perbaikan.', 'warning');
    }

    setAssigning(true);
    try {
      const fname = await downloadFileFromApi(
        '/api/perbaikan/assign-fair',
        `TUGAS_PERBAIKAN_${tanggal}.xlsx`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provinsi_code: fairProvCode,
            kabupaten_list: selectedKabs,
            petugas_list: selectedPetugas,
            max_total: maxTotal ? Number(maxTotal) : 0,
            tanggal
          })
        }
      );
      showToast(
        `Berhasil bagi rata ${fairPreview.cappedTotal} data ke ${selectedPetugas.length} petugas (khusus 1 Provinsi)! File diunduh: ${fname}`
      );
      onDataChanged();
      await loadOverview();
      await loadProvinceQueue(0);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setAssigning(false);
    }
  };

  const handleImportHasilPetugas = async (file) => {
    if (!file) return;
    setImporting(true);
    setWrongFileAlert('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('tanggal', tanggal);
      const res = await apiPostForm('/api/perbaikan/import-hasil', fd);
      const s = res.stats;
      showToast(
        `Import hasil perbaikan selesai! Edit Paspor: ${s.editPaspor}, Tolak Paspor (Kanwil): ${s.tolakPaspor}, Tolak Verifikasi: ${s.tolakVerifikasi}.`
      );
      onDataChanged();
      loadOverview();
    } catch (err) {
      if (err.payload?.wrongFileType) {
        setWrongFileAlert(err.message);
      }
      showToast(err.message, 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleQuickUpdate = async (nomorPorsi, statusHasil) => {
    try {
      await apiPostJson('/api/perbaikan/update-single', {
        nomor_porsi: nomorPorsi,
        status_hasil: statusHasil,
        petugas: selectedPetugas[0] || 'Tim Perbaikan'
      });
      showToast(`Status ${nomorPorsi} diubah menjadi ${statusHasil}.`);
      onDataChanged();
      loadOverview();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleExportLaporanProvinsi = async (provCode, provLabel) => {
    try {
      const qs = new URLSearchParams();
      if (tanggal) qs.set('tanggal', tanggal);
      if (provCode > 0) qs.set('provinsi_code', String(provCode));
      const fname = await downloadFileFromApi(
        `/api/perbaikan/export-harian?${qs.toString()}`,
        `LAPORAN_HARIAN_${provLabel || 'PROVINSI'}_${tanggal}.xlsx`
      );
      showToast(`Laporan Harian khusus ${provLabel || 'terpilih'} berhasil diunduh: ${fname}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleExportKanwil = async () => {
    try {
      const fname = await downloadFileFromApi('/api/perbaikan/export-kanwil', 'DAFTAR_TOLAK_PASPOR_KANWIL.xlsx');
      showToast(`Daftar Tolak Paspor (Upload Ulang Kanwil) berhasil di-export: ${fname}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const activeFairProvObj = (provQueue.provincesWithQueue || []).find(
    (p) => Number(p.provinsi_code) === Number(fairProvCode)
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Tim Perbaikan Paspor &amp; Laporan Harian (1 Provinsi / Laporan)</h1>
          <p className="text-xs text-slate-500">
            Boleh gabung banyak Kabupaten/Kota dalam <strong>1 Provinsi yang sama</strong>, bagi rata otomatis ke tim, dan pantau beban harian lintas provinsi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="date"
            value={tanggal}
            onChange={(e) => setTanggal(e.target.value)}
            className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white font-mono"
          />
          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer shadow-sm">
            <Upload className="w-3.5 h-3.5" />
            {importing ? 'Mengimport...' : 'Import Hasil Petugas'}
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={importing}
              onChange={(e) => {
                handleImportHasilPetugas(e.target.files?.[0]);
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>
          <button
            onClick={handleExportKanwil}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 hover:bg-rose-100 font-semibold text-rose-700"
          >
            <FileWarning className="w-3.5 h-3.5" /> Export Kanwil ({data.queue.tolak_paspor_kanwil})
          </button>
        </div>
      </div>

      {wrongFileAlert && (
        <div className="bg-amber-50 border-2 border-amber-400 rounded-xl p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">Upload Ditolak Otomatis (Perlindungan Anti Salah File)</div>
            <p className="mt-0.5">{wrongFileAlert}</p>
          </div>
        </div>
      )}

      {/* KPI Harian & Antrean */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm">
          <div className="text-slate-500">All Data Kerja ({tanggal || 'Semua'})</div>
          <div className="text-2xl font-bold font-mono text-slate-900 mt-1">{data.dailyTotals.all_data}</div>
          <div className="text-slate-400 mt-1">Antrean belum dibagi: {data.queue.belum_dibagi}</div>
        </div>
        <div className="bg-white border border-emerald-200 rounded-xl p-3.5 shadow-sm">
          <div className="text-slate-500">Edit Paspor / Perbaikan</div>
          <div className="text-2xl font-bold font-mono text-emerald-600 mt-1">{data.dailyTotals.edit_paspor}</div>
          <div className="text-emerald-700 font-medium mt-1">Total siap cek ulang: {data.queue.siap_cek_ulang}</div>
        </div>
        <div className="bg-white border border-amber-200 rounded-xl p-3.5 shadow-sm">
          <div className="text-slate-500">Tolak Paspor (Kanwil)</div>
          <div className="text-2xl font-bold font-mono text-amber-600 mt-1">{data.dailyTotals.tolak_paspor}</div>
          <div className="text-slate-500 mt-1">Tidak bisa diedit → Upload ulang</div>
        </div>
        <div className="bg-white border border-indigo-200 rounded-xl p-3.5 shadow-sm">
          <div className="text-slate-500">Tolak Verifikasi</div>
          <div className="text-2xl font-bold font-mono text-indigo-600 mt-1">{data.dailyTotals.tolak_verifikasi}</div>
          <div className="text-slate-500 mt-1">Pasfoto / 1 Suku Kata / Biovisa</div>
        </div>
      </div>

      {/* PANEL KALKULATOR BAGI RATA OTOMATIS (1 PROVINSI, MULTI-KABUPATEN) + BEBAN HARIAN */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 text-xs">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2 font-bold text-sm text-slate-800">
              <Scale className="w-4 h-4 text-emerald-600" />
              Pembagian Tugas Otomatis Bagi Rata (Terkunci 1 Provinsi)
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
              Multi-Kabupaten • 1 File = 1 Provinsi
            </span>
          </div>

          {provQueue.provincesWithQueue.length === 0 ? (
            <div className="p-6 text-center text-slate-400 border border-dashed border-slate-200 rounded-xl">
              Semua data TOLAK NUSUK sudah habis dibagikan! Import hasil Pasca-Robot baru untuk melihat antrean berikutnya.
            </div>
          ) : (
            <>
              {/* Step 1: Pilih 1 Provinsi & Centang Kabupaten */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700 block">1. Pilih 1 Provinsi (Tidak Boleh Campur)</span>
                  <select
                    value={fairProvCode}
                    onChange={(e) => handleSelectFairProvince(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 font-semibold"
                  >
                    {provQueue.provincesWithQueue.map((p) => (
                      <option key={p.provinsi_code} value={p.provinsi_code}>
                        {p.provinsi_label} ({p.total_belum_dibagi} data belum dibagi)
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-slate-700 block">Batas Total Diambil (kosongkan = ambil semua terpilih)</span>
                  <input
                    type="number"
                    min="1"
                    placeholder={`Semua (${fairPreview.availableTotal} data)`}
                    value={maxTotal}
                    onChange={(e) => setMaxTotal(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-mono"
                  />
                </label>
              </div>

              {/* Checkbox Kabupaten dalam Provinsi Terpilih */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700">
                    2. Pilih Kabupaten/Kota di {activeFairProvObj?.provinsi_label || 'Provinsi Ini'}:
                  </span>
                  <button
                    onClick={() =>
                      setSelectedKabs(
                        selectedKabs.length === provQueue.kabupatens.length
                          ? []
                          : provQueue.kabupatens.map((k) => k.kabupaten)
                      )
                    }
                    className="text-emerald-700 font-semibold hover:underline"
                  >
                    {selectedKabs.length === provQueue.kabupatens.length ? 'Kosongkan Semua' : 'Pilih Semua'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {provQueue.kabupatens.map((k) => {
                    const checked = selectedKabs.includes(k.kabupaten);
                    return (
                      <button
                        key={k.kabupaten}
                        onClick={() => toggleKab(k.kabupaten)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium transition ${
                          checked
                            ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                            : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                      >
                        {checked ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                        <span>{k.kabupaten}</span>
                        <span className="font-mono font-bold">({k.total})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Checkbox Petugas */}
              <div className="space-y-1.5">
                <span className="font-semibold text-slate-700 block">
                  3. Pilih Petugas yang Masuk Hari Ini ({selectedPetugas.length} orang terpilih):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(data.petugasList || []).map((p) => {
                    const checked = selectedPetugas.includes(p);
                    return (
                      <button
                        key={p}
                        onClick={() => togglePetugas(p)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium transition ${
                          checked
                            ? 'bg-indigo-50 border-indigo-500 text-indigo-800'
                            : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                      >
                        {checked ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                        <span>{p}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live Preview Bagi Rata */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">
                    Preview Bagi Rata Otomatis ({fairPreview.cappedTotal} data ÷ {selectedPetugas.length} petugas):
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Sisa tidak rata (+1) otomatis diberikan ke petugas dengan beban harian paling sedikit
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {fairPreview.plan.map((item) => (
                    <div key={item.petugas} className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-mono">
                      <span className="font-sans font-semibold text-slate-800">{item.petugas}:</span>{' '}
                      <strong className="text-emerald-700">+{item.addQty}</strong>{' '}
                      <span className="text-slate-400 text-[11px]">(total hari ini → {item.currentLoad + item.addQty})</span>
                    </div>
                  ))}
                </div>
              </div>

              <button
                disabled={assigning || fairPreview.cappedTotal === 0 || selectedPetugas.length === 0}
                onClick={handleFairAssignAndExport}
                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Users className="w-4 h-4" />
                {assigning
                  ? 'Membagi & Membuat Excel Multi-Sheet...'
                  : `Bagi Rata & Export File Tugas ${activeFairProvObj?.provinsi_label || ''} (${fairPreview.cappedTotal} data)`}
              </button>
            </>
          )}
        </div>

        {/* Panel Kanan: Pantauan Beban Harian Petugas Lintas Provinsi + Export Laporan per 1 Provinsi */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="pb-2 border-b border-slate-100">
              <div className="font-bold text-sm text-slate-800">Pantauan Beban Hari Ini ({tanggal})</div>
              <p className="text-[11px] text-slate-500">
                Jika 1 provinsi dirasa masih kurang per anak, cukup pilih provinsi lain di kiri — file laporan tetap terpisah per 1 provinsi!
              </p>
            </div>
            {data.bebanHarianPetugas.length === 0 ? (
              <div className="p-4 text-center text-slate-400 border border-dashed border-slate-200 rounded-lg">
                Belum ada pembagian/pekerjaan tercatat pada tanggal {tanggal}.
              </div>
            ) : (
              <div className="space-y-2 max-h-52 overflow-y-auto">
                {data.bebanHarianPetugas.map((b) => (
                  <div key={b.petugas} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="flex justify-between font-semibold text-slate-800">
                      <span>{b.petugas}</span>
                      <span className="font-mono text-emerald-700">{b.total} data</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {b.breakdown.map((x) => `${x.provinsi}: ${x.count}`).join(' • ')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Export Laporan Harian Terpisah per 1 Provinsi */}
          <div className="pt-3 border-t border-slate-200 space-y-2">
            <div className="font-bold text-slate-800">Export Laporan Harian (Wajib 1 Provinsi / File)</div>
            {(data.rekapPerProvinsi || []).length === 0 ? (
              <div className="text-slate-400 text-[11px]">Import hasil kerja petugas untuk meng-export laporan per provinsi.</div>
            ) : (
              <div className="space-y-1.5">
                {data.rekapPerProvinsi.map((rp) => (
                  <button
                    key={rp.provinsi_code}
                    onClick={() => handleExportLaporanProvinsi(rp.provinsi_code, rp.provinsi_label)}
                    className="w-full py-2 px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-semibold flex items-center justify-between gap-2"
                  >
                    <span className="truncate">Laporan {rp.provinsi_label}</span>
                    <span className="inline-flex items-center gap-1 font-mono shrink-0">
                      {rp.all_data} <Download className="w-3.5 h-3.5" />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Rekap Kinerja Per Petugas */}
      {data.rekapPetugas.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          <div className="p-3.5 border-b border-slate-200 font-bold text-sm text-slate-800">
            Rekap Kinerja Harian per Petugas ({tanggal})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 border-b border-slate-200 text-slate-700">
                <tr>
                  <th className="py-2 px-3 text-left">Petugas</th>
                  <th className="py-2 px-3 text-right">All Data</th>
                  <th className="py-2 px-3 text-right">Edit Paspor / Perbaikan</th>
                  <th className="py-2 px-3 text-right">Tolak Paspor (Kanwil)</th>
                  <th className="py-2 px-3 text-right">Tolak Verifikasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rekapPetugas.map((rp) => (
                  <tr key={rp.petugas}>
                    <td className="py-2 px-3 font-semibold text-slate-800">{rp.petugas}</td>
                    <td className="py-2 px-3 text-right font-mono font-bold">{rp.all_data}</td>
                    <td className="py-2 px-3 text-right font-mono text-emerald-700">{rp.edit_paspor}</td>
                    <td className="py-2 px-3 text-right font-mono text-amber-600">{rp.tolak_paspor}</td>
                    <td className="py-2 px-3 text-right font-mono text-indigo-600">{rp.tolak_verifikasi}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tabel Detail Kerja Harian */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-800">Daftar Data Tim Perbaikan (Provinsi + Kabupaten)</h2>
          <select
            value={filterProv}
            onChange={(e) => setFilterProv(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs"
          >
            <option value="0">Tampilkan Semua Provinsi</option>
            {provinces.map((p) => (
              <option key={p.code} value={p.code}>
                {p.code}. {p.label}
              </option>
            ))}
          </select>
        </div>
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-slate-700">
              <tr>
                <th className="py-2 px-2.5 text-left">Nomor Porsi</th>
                <th className="py-2 px-2.5 text-left">Nama &amp; Paspor</th>
                <th className="py-2 px-2.5 text-left">Provinsi</th>
                <th className="py-2 px-2.5 text-left">Kabupaten</th>
                <th className="py-2 px-2.5 text-left">Petugas</th>
                <th className="py-2 px-2.5 text-left">Status Perbaikan</th>
                <th className="py-2 px-2.5 text-right">Aksi Cepat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.detailRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Belum ada antrean TOLAK NUSUK.
                  </td>
                </tr>
              ) : (
                data.detailRows.map((r) => (
                  <tr key={r.nomor_porsi} className="hover:bg-slate-50">
                    <td className="py-2.5 px-2.5 font-mono font-semibold">{r.nomor_porsi}</td>
                    <td className="py-2.5 px-2.5">
                      <div className="font-medium text-slate-900">{r.nama}</div>
                      <div className="font-mono text-slate-500">
                        {r.nomor_paspor} {r.last_error_code ? `• Err ${r.last_error_code}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-2.5">{r.provinsi_label || '-'}</td>
                    <td className="py-2.5 px-2.5 font-medium">{r.kabupaten || '-'}</td>
                    <td className="py-2.5 px-2.5">{r.assigned_petugas || '-'}</td>
                    <td className="py-2.5 px-2.5">
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                        {r.status_perbaikan}
                      </span>
                    </td>
                    <td className="py-2.5 px-2.5 text-right whitespace-nowrap space-x-1">
                      <button
                        onClick={() => handleQuickUpdate(r.nomor_porsi, 'EDIT_PASPOR')}
                        className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-semibold"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleQuickUpdate(r.nomor_porsi, 'TOLAK_PASPOR')}
                        className="px-2 py-1 rounded bg-amber-50 text-amber-700 hover:bg-amber-100 font-semibold"
                      >
                        Tolak Paspor
                      </button>
                      <button
                        onClick={() => handleQuickUpdate(r.nomor_porsi, 'TOLAK_VERIFIKASI')}
                        className="px-2 py-1 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-semibold"
                      >
                        Tolak Verif
                      </button>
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
