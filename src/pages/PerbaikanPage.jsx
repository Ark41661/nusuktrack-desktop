import React, { useEffect, useState, useCallback } from 'react';
import { Download, Upload, UserCheck, FileWarning } from 'lucide-react';
import { apiGet, apiPostForm, apiPostJson, downloadFileFromApi } from '../api';

export default function PerbaikanPage({ provinces, refreshTick, showToast, onDataChanged }) {
  const [tanggal, setTanggal] = useState(new Date().toISOString().slice(0, 10));
  const [filterProv, setFilterProv] = useState('0');
  const [data, setData] = useState({
    queue: { belum_dibagi: 0, sedang_diproses: 0, siap_cek_ulang: 0, tolak_paspor_kanwil: 0 },
    dailyTotals: { all_data: 0, edit_paspor: 0, tolak_paspor: 0, tolak_verifikasi: 0 },
    rekapPetugas: [],
    detailRows: [],
    petugasList: []
  });

  const [assignPetugas, setAssignPetugas] = useState('');
  const [assignQty, setAssignQty] = useState(50);
  const [assigning, setAssigning] = useState(false);
  const [importing, setImporting] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (tanggal) qs.set('tanggal', tanggal);
      if (Number(filterProv) > 0) qs.set('provinsi_code', filterProv);
      const res = await apiGet(`/api/perbaikan/overview?${qs.toString()}`);
      setData(res);
      if (!assignPetugas && res.petugasList?.length) {
        setAssignPetugas(res.petugasList[0]);
      }
    } catch (err) {
      showToast(`Gagal memuat antrean perbaikan: ${err.message}`, 'error');
    }
  }, [tanggal, filterProv, assignPetugas, showToast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview, refreshTick]);

  const handleAssignAndExport = async () => {
    if (!assignPetugas) return showToast('Pilih nama petugas terlebih dahulu.', 'warning');
    setAssigning(true);
    try {
      const fname = await downloadFileFromApi(
        '/api/perbaikan/assign',
        `TUGAS_PERBAIKAN_${assignPetugas}.xlsx`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provinsi_code: Number(filterProv) || 0,
            petugas: assignPetugas,
            limit: Number(assignQty) || 50
          })
        }
      );
      showToast(`Berhasil mengunci tugas untuk ${assignPetugas} dan mengunduh ${fname} (lengkap Provinsi + Kabupaten).`);
      onDataChanged();
      loadOverview();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setAssigning(false);
    }
  };

  const handleImportHasilPetugas = async (file) => {
    if (!file) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('tanggal', tanggal);
      if (assignPetugas) fd.append('petugas', assignPetugas);
      const res = await apiPostForm('/api/perbaikan/import-hasil', fd);
      const s = res.stats;
      showToast(
        `Import hasil perbaikan selesai! Edit Paspor: ${s.editPaspor}, Tolak Paspor (Kanwil): ${s.tolakPaspor}, Tolak Verifikasi: ${s.tolakVerifikasi}.`
      );
      onDataChanged();
      loadOverview();
    } catch (err) {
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
        petugas: assignPetugas || 'Tim Perbaikan'
      });
      showToast(`Status ${nomorPorsi} diubah menjadi ${statusHasil}.`);
      onDataChanged();
      loadOverview();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleExportLaporanHarian = async () => {
    try {
      const q = tanggal ? `?tanggal=${encodeURIComponent(tanggal)}` : '';
      const fname = await downloadFileFromApi(`/api/perbaikan/export-harian${q}`, `LAPORAN_HARIAN_PERBAIKAN_${tanggal}.xlsx`);
      showToast(`Laporan Harian Perbaikan berhasil di-export: ${fname}`);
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Tim Perbaikan Paspor &amp; Laporan Harian</h1>
          <p className="text-xs text-slate-500">
            Antrean otomatis dari <strong>TOLAK NUSUK</strong> &bull; Format laporan sudah mencakup <strong>Provinsi &amp; Kabupaten</strong>.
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
            onClick={handleExportLaporanHarian}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 font-semibold text-slate-700"
          >
            <Download className="w-3.5 h-3.5" /> Export Laporan Harian
          </button>
          <button
            onClick={handleExportKanwil}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 hover:bg-rose-100 font-semibold text-rose-700"
          >
            <FileWarning className="w-3.5 h-3.5" /> Export Kanwil ({data.queue.tolak_paspor_kanwil})
          </button>
        </div>
      </div>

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

      {/* Bagi Tugas Anti-Dobel */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-wrap items-end justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1">
            <span className="text-slate-600 font-medium block">Filter Provinsi</span>
            <select
              value={filterProv}
              onChange={(e) => setFilterProv(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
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
            <span className="text-slate-600 font-medium block">Petugas Perbaikan</span>
            <select
              value={assignPetugas}
              onChange={(e) => setAssignPetugas(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 min-w-[160px]"
            >
              {(data.petugasList || []).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-slate-600 font-medium block">Kuota Data</span>
            <input
              type="number"
              min="1"
              max="2000"
              value={assignQty}
              onChange={(e) => setAssignQty(Number(e.target.value))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 w-24 font-mono"
            />
          </label>
        </div>
        <button
          disabled={assigning}
          onClick={handleAssignAndExport}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold disabled:opacity-50"
        >
          <UserCheck className="w-4 h-4" />
          {assigning ? 'Mengunci Tugas...' : 'Kunci Tugas & Export Excel Petugas'}
        </button>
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

      {/* Tabel Detail Kerja Harian (Provinsi + Kabupaten) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-800">Daftar Data Tim Perbaikan (Provinsi + Kabupaten)</h2>
          <span className="text-xs text-slate-500">Bisa update cepat langsung per baris atau via Import Excel Petugas</span>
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
                      <div className="font-mono text-slate-500">{r.nomor_paspor} {r.last_error_code ? `• Err ${r.last_error_code}` : ''}</div>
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
