import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Download, Upload, Users, FileWarning, CheckSquare, Square, AlertTriangle } from 'lucide-react';
import { apiGet, apiPostForm, apiPostJson, downloadFileFromApi } from '../api';
import InfoTip from '../components/InfoTip';
import { labelStatusPerbaikan, badgeClassStatusPerbaikan } from '../utils/labels';

export default function PerbaikanPage({ provinces, refreshTick, showToast, onDataChanged }) {
  const [tanggal, setTanggal] = useState(new Date().toISOString().slice(0, 10));
  const [filterProv, setFilterProv] = useState('0');
  const [data, setData] = useState({
    queue: { belum_dibagi: 0, sedang_diproses: 0, siap_cek_ulang: 0, tolak_paspor_kanwil: 0 },
    dailyTotals: { all_data: 0, edit_paspor: 0, tolak_paspor: 0, tolak_verifikasi: 0 },
    rekapPetugas: [],
    rekapPerProvinsi: [],
    inProgressByProvince: [],
    bebanHarianPetugas: [],
    detailRows: [],
    petugasList: []
  });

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
    } catch {
      // ignore initial offline
    }
  }, [tanggal, filterProv, selectedPetugas.length]);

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

  const fairPreview = useMemo(() => {
    const availableTotal = (provQueue.kabupatens || [])
      .filter((k) => selectedKabs.includes(k.kabupaten))
      .reduce((acc, k) => acc + Number(k.total || 0), 0);

    const cappedTotal =
      maxTotal && Number(maxTotal) > 0 ? Math.min(availableTotal, Number(maxTotal)) : availableTotal;

    if (cappedTotal === 0 || selectedPetugas.length === 0) {
      return { availableTotal, cappedTotal, plan: [] };
    }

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
      return showToast('Pilih 1 provinsi terlebih dahulu.', 'warning');
    }
    if (selectedKabs.length === 0) {
      return showToast('Pilih minimal 1 kabupaten/kota.', 'warning');
    }
    if (selectedPetugas.length === 0) {
      return showToast('Pilih minimal 1 petugas.', 'warning');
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
      showToast(`Tugas berhasil dibagi rata dan diunduh: ${fname}`);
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
        `Hasil kerja berhasil disimpan: ${s.editPaspor} Edit Paspor, ${s.tolakPaspor} Tolak Paspor, ${s.tolakVerifikasi} Tolak Verifikasi.`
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
      showToast(`Status ${nomorPorsi} diubah menjadi ${labelStatusPerbaikan(statusHasil)}.`);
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
      showToast(`Laporan Harian ${provLabel} berhasil diunduh: ${fname}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleExportKanwil = async () => {
    try {
      const fname = await downloadFileFromApi('/api/perbaikan/export-kanwil', 'DAFTAR_TOLAK_PASPOR_KANWIL.xlsx');
      showToast(`Daftar Tolak Paspor untuk Kanwil berhasil diunduh: ${fname}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleUnassignProvince = async (provCode, provLabel) => {
    try {
      const res = await apiPostJson('/api/perbaikan/unassign-province', { provinsi_code: provCode });
      showToast(`${res.returnedCount} data ${provLabel} dikembalikan ke antrean untuk dibagi ulang.`);
      onDataChanged();
      await loadOverview();
      await loadProvinceQueue(provCode);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDownloadAssignedProvince = async (provCode, provLabel) => {
    try {
      const fname = await downloadFileFromApi(
        `/api/perbaikan/export-assigned?provinsi_code=${provCode}`,
        `TUGAS_${provLabel}.xlsx`
      );
      showToast(`File tugas ${provLabel} berhasil diunduh ulang: ${fname}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const activeFairProvObj = (provQueue.provincesWithQueue || []).find(
    (p) => Number(p.provinsi_code) === Number(fairProvCode)
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center">
            Tim Perbaikan Paspor
            <InfoTip
              text="Semua data berstatus Tolak Nusuk otomatis masuk ke sini. Anda bisa membagi rata tugas ke petugas (1 file = 1 Provinsi) dan mengunduh Laporan Harian per Provinsi."
              align="left"
            />
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Pembagian tugas harian petugas dan rekap hasil perbaikan per provinsi
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl px-3 py-2">
            <span className="text-slate-500">Tanggal</span>
            <input
              type="date"
              value={tanggal}
              onChange={(e) => setTanggal(e.target.value)}
              className="font-medium text-slate-800 outline-none"
            />
          </div>
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer shadow-sm transition">
            <Upload className="w-3.5 h-3.5" />
            {importing ? 'Menyimpan...' : 'Masukan Hasil Petugas'}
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 font-semibold text-rose-700 transition"
          >
            <FileWarning className="w-3.5 h-3.5" /> Daftar Kanwil ({data.queue.tolak_paspor_kanwil})
          </button>
        </div>
      </div>

      {wrongFileAlert && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>{wrongFileAlert}</span>
        </div>
      )}

      {/* 4 Kartu Ringkasan Harian */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 text-xs">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-slate-500">Total Dikerjakan ({tanggal})</div>
          <div className="text-2xl font-bold tabular-nums text-slate-900 mt-1">{data.dailyTotals.all_data}</div>
          <div className="text-slate-400 mt-1">Antrean belum dibagi: {data.queue.belum_dibagi}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-slate-500">Edit Paspor</div>
          <div className="text-2xl font-bold tabular-nums text-emerald-600 mt-1">{data.dailyTotals.edit_paspor}</div>
          <div className="text-emerald-700 font-medium mt-1">Siap cek ulang: {data.queue.siap_cek_ulang}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-slate-500 flex items-center">
            Tolak Paspor
            <InfoTip text="Paspor yang dinilai tidak dapat diperbaiki sehingga dikembalikan ke Kanwil untuk upload ulang." />
          </div>
          <div className="text-2xl font-bold tabular-nums text-amber-600 mt-1">{data.dailyTotals.tolak_paspor}</div>
          <div className="text-slate-500 mt-1">Upload ulang Kanwil</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-slate-500">Tolak Verifikasi</div>
          <div className="text-2xl font-bold tabular-nums text-indigo-600 mt-1">{data.dailyTotals.tolak_verifikasi}</div>
          <div className="text-slate-500 mt-1">Kendala berkas</div>
        </div>
      </div>

      {/* Bagi Rata Otomatis + Beban Harian & Unduh Laporan */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 text-xs">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h2 className="text-sm font-bold text-slate-800 flex items-center">
              Bagi Rata Tugas ke Petugas
              <InfoTip
                text="Setiap file tugas hanya berisi 1 Provinsi (boleh pilih beberapa Kabupaten di provinsi tersebut). Jika jumlah data tidak habis dibagi, sisa (+1) otomatis diberikan ke petugas yang jumlah tugas hariannya paling sedikit."
                align="left"
              />
            </h2>
          </div>

          {provQueue.provincesWithQueue.length === 0 ? (
            <div className="py-10 px-4 text-center text-slate-400 border border-dashed border-slate-200 rounded-xl">
              Tidak ada antrean Tolak Nusuk yang belum dibagikan saat ini.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 block">1. Pilih Provinsi</span>
                  <select
                    value={fairProvCode}
                    onChange={(e) => handleSelectFairProvince(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-semibold"
                  >
                    {provQueue.provincesWithQueue.map((p) => (
                      <option key={p.provinsi_code} value={p.provinsi_code}>
                        {p.provinsi_label} ({p.total_belum_dibagi} data)
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-600 block">Batasi Jumlah (opsional)</span>
                  <input
                    type="number"
                    min="1"
                    placeholder={`Ambil semua (${fairPreview.availableTotal} data)`}
                    value={maxTotal}
                    onChange={(e) => setMaxTotal(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 tabular-nums"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-600">2. Pilih Kabupaten / Kota</span>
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
                    {selectedKabs.length === provQueue.kabupatens.length ? 'Lepas Semua' : 'Pilih Semua'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {provQueue.kabupatens.map((k) => {
                    const checked = selectedKabs.includes(k.kabupaten);
                    return (
                      <button
                        key={k.kabupaten}
                        onClick={() => toggleKab(k.kabupaten)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border font-medium transition ${
                          checked
                            ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                            : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                      >
                        {checked ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                        <span>{k.kabupaten}</span>
                        <span className="tabular-nums font-bold">({k.total})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="font-medium text-slate-600 block">
                  3. Pilih Petugas ({selectedPetugas.length} orang)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(data.petugasList || []).map((p) => {
                    const checked = selectedPetugas.includes(p);
                    return (
                      <button
                        key={p}
                        onClick={() => togglePetugas(p)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border font-medium transition ${
                          checked
                            ? 'bg-slate-900 border-slate-900 text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}
                      >
                        {checked ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                        <span>{p}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {fairPreview.plan.length > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                  <div className="font-semibold text-slate-700">
                    Hasil Pembagian ({fairPreview.cappedTotal} data untuk {selectedPetugas.length} petugas):
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {fairPreview.plan.map((item) => (
                      <div key={item.petugas} className="px-3 py-1.5 rounded-lg bg-white border border-slate-200">
                        <span className="font-semibold text-slate-800">{item.petugas}:</span>{' '}
                        <span className="tabular-nums font-bold text-emerald-700">+{item.addQty}</span>
                        {item.currentLoad > 0 && (
                          <span className="text-slate-400 text-[11px]"> (total {item.currentLoad + item.addQty})</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <button
                disabled={assigning || fairPreview.cappedTotal === 0 || selectedPetugas.length === 0}
                onClick={handleFairAssignAndExport}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition disabled:opacity-50"
              >
                <Users className="w-4 h-4" />
                {assigning
                  ? 'Menyiapkan Excel...'
                  : `Bagi Rata & Unduh File Tugas ${activeFairProvObj?.provinsi_label || ''} (${fairPreview.cappedTotal} data)`}
              </button>
            </>
          )}
        </div>

        {/* Panel Kanan: Beban Harian & Unduh Laporan Harian per 1 Provinsi */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="pb-2 border-b border-slate-100">
              <div className="font-bold text-sm text-slate-800 flex items-center">
                Beban Petugas Hari Ini
                <InfoTip text="Menampilkan total tugas tiap petugas dari semua provinsi hari ini agar Anda tahu bila perlu menambah tugas dari provinsi lain." align="right" />
              </div>
            </div>
            {data.bebanHarianPetugas.length === 0 ? (
              <div className="py-6 text-center text-slate-400 border border-dashed border-slate-200 rounded-xl">
                Belum ada pembagian pada {tanggal}.
              </div>
            ) : (
              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {data.bebanHarianPetugas.map((b) => (
                  <div key={b.petugas} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <div className="flex justify-between font-semibold text-slate-800">
                      <span>{b.petugas}</span>
                      <span className="tabular-nums text-emerald-700">{b.total} data</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {b.breakdown.map((x) => `${x.provinsi}: ${x.count}`).join(' • ')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Sedang Dikerjakan (Menunggu Hasil Petugas) */}
          {(data.inProgressByProvince || []).length > 0 && (
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="font-bold text-sm text-slate-800 flex items-center">
                Sedang Dikerjakan Petugas
                <InfoTip
                  text="Provinsi yang sudah dibagikan namun kolom status di file tugasnya belum diisi Edit / Tolak Paspor. Anda bisa mengunduh ulang file tugas atau mengembalikannya ke antrean untuk dibagi ulang ke petugas lain."
                  align="right"
                />
              </div>
              <div className="space-y-2">
                {data.inProgressByProvince.map((ip) => (
                  <div key={ip.provinsi_code} className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                    <div className="flex justify-between items-center font-semibold text-slate-800">
                      <span>{ip.provinsi_label}</span>
                      <span className="tabular-nums text-amber-700">{ip.total_sedang_dikerjakan} data</span>
                    </div>
                    {ip.petugas_list && (
                      <div className="text-[11px] text-slate-500 truncate" title={ip.petugas_list}>
                        Petugas: {ip.petugas_list.split(',').join(', ')}
                      </div>
                    )}
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => handleDownloadAssignedProvince(ip.provinsi_code, ip.provinsi_label)}
                        className="flex-1 py-1.5 px-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold"
                      >
                        Unduh Tugas
                      </button>
                      <button
                        onClick={() => handleUnassignProvince(ip.provinsi_code, ip.provinsi_label)}
                        className="flex-1 py-1.5 px-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold"
                      >
                        Bagi Ulang
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="font-bold text-sm text-slate-800 flex items-center">
              Unduh Laporan Harian
              <InfoTip text="Laporan harian dipisah 1 file untuk 1 Provinsi (boleh mencakup beberapa Kabupaten di provinsi tersebut)." align="right" />
            </div>
            {(data.rekapPerProvinsi || []).length === 0 ? (
              <div className="text-slate-400 text-xs">Belum ada hasil perbaikan pada tanggal ini.</div>
            ) : (
              <div className="space-y-1.5">
                {data.rekapPerProvinsi.map((rp) => (
                  <button
                    key={rp.provinsi_code}
                    onClick={() => handleExportLaporanProvinsi(rp.provinsi_code, rp.provinsi_label)}
                    className="w-full py-2.5 px-3 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-slate-800 hover:text-emerald-800 font-semibold flex items-center justify-between gap-2 transition"
                  >
                    <span className="truncate">{rp.provinsi_label}</span>
                    <span className="inline-flex items-center gap-1.5 tabular-nums shrink-0 text-emerald-700">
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
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-100 font-bold text-sm text-slate-800">
            Ringkasan Hasil per Petugas ({tanggal})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-3 text-left font-semibold">Petugas</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Total Data</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Edit Paspor</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Tolak Paspor</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Tolak Verifikasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rekapPetugas.map((rp) => (
                  <tr key={rp.petugas} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-semibold text-slate-800">{rp.petugas}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-bold">{rp.all_data}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-emerald-700">{rp.edit_paspor}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-amber-600">{rp.tolak_paspor}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-indigo-600">{rp.tolak_verifikasi}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Daftar Jamaah Perbaikan */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-800">Daftar Data Perbaikan</h2>
          <select
            value={filterProv}
            onChange={(e) => setFilterProv(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs"
          >
            <option value="0">Semua Provinsi</option>
            {provinces.map((p) => (
              <option key={p.code} value={p.code}>
                {p.code}. {p.label}
              </option>
            ))}
          </select>
        </div>
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-3 text-left font-semibold">Nomor Porsi</th>
                <th className="py-2.5 px-3 text-left font-semibold">Nama &amp; Paspor</th>
                <th className="py-2.5 px-3 text-left font-semibold">Provinsi</th>
                <th className="py-2.5 px-3 text-left font-semibold">Kabupaten</th>
                <th className="py-2.5 px-3 text-left font-semibold">Petugas</th>
                <th className="py-2.5 px-3 text-left font-semibold">Status</th>
                <th className="py-2.5 px-3 text-right font-semibold">Ubah Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.detailRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Belum ada data perbaikan.
                  </td>
                </tr>
              ) : (
                data.detailRows.map((r) => (
                  <tr key={r.nomor_porsi} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-700">{r.nomor_porsi}</td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900">{r.nama}</div>
                      <div className="font-mono text-slate-500 text-[11px]">{r.nomor_paspor}</div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">{r.provinsi_label || '-'}</td>
                    <td className="py-2.5 px-3 text-slate-700">{r.kabupaten || '-'}</td>
                    <td className="py-2.5 px-3 text-slate-700">{r.assigned_petugas || '-'}</td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2.5 py-0.5 rounded-full border font-semibold ${badgeClassStatusPerbaikan(r.status_perbaikan)}`}>
                        {labelStatusPerbaikan(r.status_perbaikan)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                      <button
                        onClick={() => handleQuickUpdate(r.nomor_porsi, 'EDIT_PASPOR')}
                        className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-semibold"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleQuickUpdate(r.nomor_porsi, 'TOLAK_PASPOR')}
                        className="px-2 py-1 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100 font-semibold"
                      >
                        Tolak Paspor
                      </button>
                      <button
                        onClick={() => handleQuickUpdate(r.nomor_porsi, 'TOLAK_VERIFIKASI')}
                        className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-semibold"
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
