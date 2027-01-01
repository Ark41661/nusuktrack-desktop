import React, { useEffect, useState, useCallback } from 'react';
import { Download, Search, UploadCloud } from 'lucide-react';
import { apiGet, apiPostJson, downloadFileFromApi } from '../api';
import InfoTip from '../components/InfoTip';

export default function DashboardPage({ refreshTick, showToast, onNavigate }) {
  const [summary, setSummary] = useState({
    rows: [],
    totals: {
      data_masuk: 0,
      sudah_trial: 0,
      belum_proses: 0,
      tolak_verifikasi: 0,
      terima_nusuk: 0,
      tolak_nusuk: 0,
      gagal_cek: 0
    },
    delta: { total: 0, AWAL: 0, RETRY: 0, PERBAIKAN: 0 },
    cutoffTime: '08:05'
  });
  const [cutoffTime, setCutoffTime] = useState('08:05');
  const [reportDate, setReportDate] = useState(new Date().toISOString().slice(0, 10));
  const [onlyFilled, setOnlyFilled] = useState(false);
  const [searchProv, setSearchProv] = useState('');
  const [selectedProv, setSelectedProv] = useState(null);
  const [kabRows, setKabRows] = useState([]);
  const [exportStatusFilter, setExportStatusFilter] = useState('ALL');
  const [exporting, setExporting] = useState(false);

  const loadSummary = useCallback(async () => {
    try {
      const data = await apiGet('/api/dashboard/summary');
      setSummary(data);
      setCutoffTime(data.cutoffTime || '08:05');
      const firstFilled = data.rows.find((r) => r.total_master > 0) || data.rows[9];
      if (firstFilled && !selectedProv) {
        setSelectedProv(firstFilled);
      }
    } catch {
      // ignore initial offline
    }
  }, [selectedProv]);

  useEffect(() => {
    loadSummary();
  }, [refreshTick, loadSummary]);

  useEffect(() => {
    if (!selectedProv) return;
    apiGet(`/api/dashboard/province/${selectedProv.provinsi_code}/kabupaten`)
      .then((res) => setKabRows(res.rows || []))
      .catch(() => setKabRows([]));
  }, [selectedProv, refreshTick]);

  const handleSaveCutoff = async (val) => {
    setCutoffTime(val);
    try {
      await apiPostJson('/api/settings', { siskohat_cutoff_time: val });
    } catch {
      // silent
    }
  };

  const handleExportRekap = async () => {
    setExporting(true);
    try {
      const fname = await downloadFileFromApi(
        `/api/reports/rekap-provinsi/export?cutoff=${encodeURIComponent(cutoffTime)}&date=${encodeURIComponent(reportDate)}`,
        `REKAPITULASI_TRIAL_NUSUK_${reportDate}.xlsx`
      );
      showToast(`Laporan Excel berhasil diunduh: ${fname}`);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleExportFilteredRegion = async (provCode, kabName = '') => {
    try {
      const qs = new URLSearchParams();
      if (provCode) qs.set('provinsi_code', String(provCode));
      if (kabName && kabName !== '(Belum Diisi)') qs.set('kabupaten', kabName);
      if (exportStatusFilter !== 'ALL') qs.set('status_nusuk', exportStatusFilter);
      const fname = await downloadFileFromApi(`/api/reports/export-filtered?${qs.toString()}`, 'DATA_WILAYAH.xlsx');
      showToast(`Data wilayah berhasil diunduh: ${fname}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const filteredProvinces = summary.rows.filter((p) => {
    if (onlyFilled && p.data_masuk === 0) return false;
    if (searchProv && !p.provinsi.toLowerCase().includes(searchProv.toLowerCase())) return false;
    return true;
  });

  const t = summary.totals;
  const pctTerima = t.data_masuk > 0 ? ((t.terima_nusuk / t.data_masuk) * 100).toFixed(1) : '0.0';

  return (
    <div className="space-y-5">
      {/* Header & Aksi Utama */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Rekapitulasi 34 Provinsi</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Ringkasan seluruh data jamaah Indonesia yang tersimpan saat ini
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl px-3 py-2">
            <span className="text-slate-500">Tanggal</span>
            <input
              type="date"
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
              className="font-medium text-slate-800 outline-none"
            />
          </div>
          <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl px-3 py-2">
            <span className="text-slate-500">Jam</span>
            <input
              type="time"
              value={cutoffTime}
              onChange={(e) => handleSaveCutoff(e.target.value)}
              className="font-semibold text-rose-600 outline-none"
            />
            <InfoTip text="Jam patokan penarikan data SISKOHAT yang akan tercetak di bagian atas file Excel laporan." align="right" />
          </div>
          <button
            onClick={() => onNavigate('smartimport')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold transition"
          >
            <UploadCloud className="w-4 h-4 text-emerald-600" />
            Import Excel
          </button>
          <button
            disabled={exporting}
            onClick={handleExportRekap}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm transition disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            {exporting ? 'Menyiapkan...' : 'Unduh Excel Rekap'}
          </button>
        </div>
      </div>

      {/* 5 Kartu Ringkasan Bersih */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500 flex items-center">
            Total Data Masuk
            <InfoTip text="Jumlah seluruh data jamaah yang tersimpan, mencakup yang sudah dicek robot maupun yang belum diproses." align="left" />
          </div>
          <div className="text-2xl font-bold tabular-nums text-slate-900 mt-1.5">
            {t.data_masuk.toLocaleString('id-ID')}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Belum proses: <span className="font-semibold text-slate-700">{(t.belum_proses || 0).toLocaleString('id-ID')}</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500 flex items-center">
            Terima Nusuk
            <InfoTip text="Data paspor sudah valid dan diterima Nusuk. Status ini otomatis dikunci agar tidak tertimpa file lama." />
          </div>
          <div className="text-2xl font-bold tabular-nums text-emerald-600 mt-1.5">
            {t.terima_nusuk.toLocaleString('id-ID')}
          </div>
          <div className="text-xs text-emerald-700 font-medium mt-1">
            {pctTerima}%{summary.delta.total > 0 ? ` • +${summary.delta.total} hari ini` : ''}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500 flex items-center">
            Tolak Nusuk
            <InfoTip text="Paspor tidak terbaca/tidak valid oleh Nusuk. Otomatis masuk ke antrean Tim Perbaikan." />
          </div>
          <div className="text-2xl font-bold tabular-nums text-amber-600 mt-1.5">
            {t.tolak_nusuk.toLocaleString('id-ID')}
          </div>
          <div className="text-xs text-slate-500 mt-1">Menunggu perbaikan</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500 flex items-center">
            Gagal Cek
            <InfoTip text="Gagal karena gangguan jaringan atau halaman tidak siap. Bisa dijalankan ulang di menu Siapkan Data Robot." />
          </div>
          <div className="text-2xl font-bold tabular-nums text-rose-600 mt-1.5">
            {t.gagal_cek.toLocaleString('id-ID')}
          </div>
          <div className="text-xs text-slate-500 mt-1">Perlu cek ulang</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 col-span-2 md:col-span-1">
          <div className="text-xs text-slate-500 flex items-center">
            Tolak Verifikasi
            <InfoTip text="Kendala syarat verifikasi: pasfoto tidak ada, nama 1 suku kata tanpa endorsement, atau biovisa expired." align="right" />
          </div>
          <div className="text-2xl font-bold tabular-nums text-indigo-600 mt-1.5">
            {t.tolak_verifikasi.toLocaleString('id-ID')}
          </div>
          <div className="text-xs text-slate-500 mt-1">Kendala berkas</div>
        </div>
      </div>

      {/* Tabel 34 Provinsi + Panel Kabupaten */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-bold text-slate-800 flex items-center">
              Daftar 34 Provinsi
              <InfoTip text="Klik salah satu nama provinsi di tabel untuk melihat rincian per Kabupaten/Kota di sebelah kanan." align="left" />
            </div>
            <div className="flex items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyFilled}
                  onChange={(e) => setOnlyFilled(e.target.checked)}
                  className="accent-emerald-600 rounded"
                />
                Hanya yang berisi data
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={searchProv}
                  onChange={(e) => setSearchProv(e.target.value)}
                  placeholder="Cari provinsi..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs w-40 outline-none focus:border-emerald-500 focus:bg-white transition"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[470px] overflow-y-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-3 text-center w-10 font-semibold">No</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Provinsi</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Data Masuk</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Belum Proses</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Tolak Verif</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Terima Nusuk</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Tolak Nusuk</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Gagal Cek</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProvinces.map((p) => {
                  const active = selectedProv?.provinsi_code === p.provinsi_code;
                  return (
                    <tr
                      key={p.provinsi_code}
                      onClick={() => setSelectedProv(p)}
                      className={`cursor-pointer transition ${
                        active ? 'bg-emerald-50/80 font-semibold' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 px-3 text-center tabular-nums text-slate-400">{p.no}</td>
                      <td className="py-2.5 px-3 text-slate-800">{p.provinsi}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-medium">
                        {p.data_masuk > 0 ? p.data_masuk.toLocaleString('id-ID') : ''}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-500">
                        {p.belum_proses > 0 ? p.belum_proses.toLocaleString('id-ID') : ''}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-indigo-600">
                        {p.tolak_verifikasi > 0 ? p.tolak_verifikasi.toLocaleString('id-ID') : ''}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-emerald-700">
                        {p.terima_nusuk > 0 ? p.terima_nusuk.toLocaleString('id-ID') : ''}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-amber-600">
                        {p.tolak_nusuk > 0 ? p.tolak_nusuk.toLocaleString('id-ID') : ''}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-rose-600">
                        {p.gagal_cek > 0 ? p.gagal_cek.toLocaleString('id-ID') : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="sticky bottom-0 bg-slate-100 border-t border-slate-300 font-bold text-slate-900">
                <tr>
                  <td colSpan={2} className="py-2.5 px-3 text-center">JUMLAH TOTAL</td>
                  <td className="py-2.5 px-3 text-right tabular-nums">{t.data_masuk.toLocaleString('id-ID')}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-slate-600">{(t.belum_proses || 0).toLocaleString('id-ID')}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-indigo-700">{t.tolak_verifikasi.toLocaleString('id-ID')}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-emerald-700">{t.terima_nusuk.toLocaleString('id-ID')}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-amber-700">{t.tolak_nusuk.toLocaleString('id-ID')}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-rose-700">{t.gagal_cek.toLocaleString('id-ID')}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Panel Kanan: Rincian Kabupaten/Kota & Unduh per Wilayah */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="pb-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs text-slate-500">Rincian Kabupaten / Kota</div>
                <h3 className="text-base font-bold text-slate-900">{selectedProv ? selectedProv.provinsi : '-'}</h3>
              </div>
              {selectedProv && selectedProv.data_masuk > 0 && (
                <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                  {((selectedProv.terima_nusuk / selectedProv.data_masuk) * 100).toFixed(1)}% Terima
                </span>
              )}
            </div>

            <div className="space-y-2.5 max-h-[350px] overflow-y-auto pr-1">
              {kabRows.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                  Belum ada data untuk provinsi ini.
                </div>
              ) : (
                kabRows.map((k) => {
                  const total = Number(k.total_master || 0);
                  const pct = total > 0 ? Math.round((Number(k.terima_nusuk || 0) / total) * 100) : 0;
                  return (
                    <div key={k.kabupaten} className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-2 text-xs">
                      <div className="flex justify-between items-center gap-2">
                        <span className="font-semibold text-slate-800 truncate">{k.kabupaten}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="tabular-nums text-slate-600 font-medium">{total.toLocaleString('id-ID')}</span>
                          <button
                            onClick={() => handleExportFilteredRegion(selectedProv.provinsi_code, k.kabupaten)}
                            title={`Unduh Excel khusus ${k.kabupaten}`}
                            className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-emerald-700 hover:border-emerald-300 transition"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                        <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="flex flex-wrap justify-between gap-1 text-[11px] tabular-nums">
                        <span className="text-emerald-700">Terima: {k.terima_nusuk}</span>
                        <span className="text-amber-600">Tolak: {k.tolak_nusuk}</span>
                        <span className="text-rose-600">Gagal: {k.gagal_cek}</span>
                        <span className="text-slate-500">Belum: {k.belum_proses}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {selectedProv && (
            <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
              <div className="text-slate-500 font-medium flex items-center">
                Unduh Data Provinsi Ini
                <InfoTip text="Pilih kategori status lalu klik Unduh, atau klik ikon unduh pada salah satu Kabupaten di atas." align="right" />
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={exportStatusFilter}
                  onChange={(e) => setExportStatusFilter(e.target.value)}
                  className="px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs flex-1 outline-none"
                >
                  <option value="ALL">Semua Status</option>
                  <option value="TERIMA_NUSUK">Terima Nusuk</option>
                  <option value="TOLAK_NUSUK">Tolak Nusuk</option>
                  <option value="GAGAL_CEK">Gagal Cek</option>
                  <option value="TOLAK_VERIFIKASI">Tolak Verifikasi</option>
                  <option value="BELUM_PROSES">Belum Proses</option>
                </select>
                <button
                  onClick={() => handleExportFilteredRegion(selectedProv.provinsi_code)}
                  className="py-2 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold inline-flex items-center gap-1.5 shrink-0 transition"
                >
                  <Download className="w-3.5 h-3.5" /> Unduh
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
