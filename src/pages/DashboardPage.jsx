import React, { useEffect, useState, useCallback } from 'react';
import { Download, Search, CheckCircle2, ArrowRight, Sparkles } from 'lucide-react';
import { apiGet, apiPostJson, downloadFileFromApi } from '../api';

export default function DashboardPage({ refreshTick, showToast, onNavigate }) {
  const [summary, setSummary] = useState({
    rows: [],
    totals: { data_masuk: 0, tolak_verifikasi: 0, terima_nusuk: 0, tolak_nusuk: 0, gagal_cek: 0, belum_proses: 0 },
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
      // Pilih provinsi pertama yang punya data secara otomatis
      const firstFilled = data.rows.find((r) => r.total_master > 0) || data.rows[9];
      if (firstFilled && !selectedProv) {
        setSelectedProv(firstFilled);
      }
    } catch (err) {
      showToast(`Gagal memuat rekap: ${err.message}`, 'error');
    }
  }, [selectedProv, showToast]);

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
      // ignore silent save error
    }
  };

  const handleExportRekap = async () => {
    setExporting(true);
    try {
      const fname = await downloadFileFromApi(
        `/api/reports/rekap-provinsi/export?cutoff=${encodeURIComponent(cutoffTime)}&date=${encodeURIComponent(reportDate)}`,
        `REKAPITULASI_TRIAL_NUSUK_${reportDate}.xlsx`
      );
      showToast(`Berhasil export Excel template resmi: ${fname}`);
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
      showToast(`Berhasil download Excel wilayah terpilih: ${fname}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const filteredProvinces = summary.rows.filter((p) => {
    if (onlyFilled && p.data_masuk === 0 && p.total_master === 0) return false;
    if (searchProv && !p.provinsi.toLowerCase().includes(searchProv.toLowerCase())) return false;
    return true;
  });

  const t = summary.totals;
  const pctTerima = t.data_masuk > 0 ? ((t.terima_nusuk / t.data_masuk) * 100).toFixed(1) : '0.0';
  const sumCheck = (t.belum_proses || 0) + t.tolak_verifikasi + t.terima_nusuk + t.tolak_nusuk + t.gagal_cek;
  const isFormulaBalanced = sumCheck === t.data_masuk;

  return (
    <div className="space-y-4">
      {/* Header & Export Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Rekapitulasi Data Paspor Sudah Trial Nusuk</h1>
          <p className="text-xs text-slate-500">
            Urutan baku 34 Provinsi persis template kantor &bull; Validasi otomatis Data Masuk = 4 Kategori Status
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
            <span className="text-slate-500">Tanggal:</span>
            <input
              type="date"
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
              className="font-mono text-slate-800 outline-none"
            />
          </div>
          <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
            <span className="text-slate-500">Cut-off WIB:</span>
            <input
              type="time"
              value={cutoffTime}
              onChange={(e) => handleSaveCutoff(e.target.value)}
              className="font-mono font-bold text-rose-600 outline-none"
            />
          </div>
          <button
            onClick={() => onNavigate('smartimport')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold shadow-sm"
          >
            <Sparkles className="w-4 h-4 text-emerald-400" />
            Import Pintar
          </button>
          <button
            disabled={exporting}
            onClick={handleExportRekap}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            {exporting ? 'Menyusun Excel...' : 'Export Excel 34 Provinsi'}
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm">
          <div className="text-xs text-slate-500">Data Masuk (Total Master)</div>
          <div className="text-2xl font-bold font-mono text-slate-900 mt-1">
            {t.data_masuk.toLocaleString('id-ID')}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Sudah trial: <strong>{(t.sudah_trial || 0).toLocaleString('id-ID')}</strong> &bull; Belum:{' '}
            <strong>{(t.belum_proses || 0).toLocaleString('id-ID')}</strong>
          </div>
        </div>
        <div className="bg-white border border-emerald-200 rounded-xl p-3.5 shadow-sm">
          <div className="text-xs text-slate-500">Terima Nusuk (Final)</div>
          <div className="text-2xl font-bold font-mono text-emerald-600 mt-1">
            {t.terima_nusuk.toLocaleString('id-ID')}
          </div>
          <div className="text-xs text-emerald-700 font-medium mt-1">
            {pctTerima}% &bull; +{summary.delta.total} hari ini
          </div>
        </div>
        <div className="bg-white border border-amber-200 rounded-xl p-3.5 shadow-sm">
          <div className="text-xs text-slate-500">Tolak Nusuk</div>
          <div className="text-2xl font-bold font-mono text-amber-600 mt-1">
            {t.tolak_nusuk.toLocaleString('id-ID')}
          </div>
          <div className="text-xs text-slate-500 mt-1">Antrean Tim Perbaikan</div>
        </div>
        <div className="bg-white border border-rose-200 rounded-xl p-3.5 shadow-sm">
          <div className="text-xs text-slate-500">Gagal Cek</div>
          <div className="text-2xl font-bold font-mono text-rose-600 mt-1">
            {t.gagal_cek.toLocaleString('id-ID')}
          </div>
          <div className="text-xs text-slate-500 mt-1">Siap Retry Robot</div>
        </div>
        <div className="bg-white border border-indigo-200 rounded-xl p-3.5 shadow-sm col-span-2 md:col-span-1">
          <div className="text-xs text-slate-500">Tolak Verifikasi</div>
          <div className="text-2xl font-bold font-mono text-indigo-600 mt-1">
            {t.tolak_verifikasi.toLocaleString('id-ID')}
          </div>
          <div className="text-xs text-slate-500 mt-1">Pasfoto / 1 Kata / Biovisa</div>
        </div>
      </div>

      {/* Delta & Balance Check Strip */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-700">Penambahan Terima Hari Ini (+{summary.delta.total}):</span>
          <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium">
            +{summary.delta.AWAL || 0} Awal
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-medium">
            +{summary.delta.RETRY || 0} Retry Gagal Cek
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-medium">
            +{summary.delta.PERBAIKAN || 0} Edit Paspor
          </span>
        </div>
        <div className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
          <CheckCircle2 className="w-4 h-4" />
          <span>
            Rumus {isFormulaBalanced ? '100% COCOK' : 'PERLU CEK'}: {t.data_masuk.toLocaleString('id-ID')} ={' '}
            {(t.belum_proses || 0).toLocaleString('id-ID')} (Belum) + {t.tolak_verifikasi} +{' '}
            {t.terima_nusuk.toLocaleString('id-ID')} + {t.tolak_nusuk} + {t.gagal_cek}
          </span>
        </div>
      </div>

      {/* Main Split: 34 Provinces Table + Drilldown Kabupaten */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-800">Tabel Rekap 34 Provinsi (Klik baris untuk rincian Kab/Kota)</h2>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyFilled}
                  onChange={(e) => setOnlyFilled(e.target.checked)}
                  className="accent-emerald-600"
                />
                Hanya berisi data
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={searchProv}
                  onChange={(e) => setSearchProv(e.target.value)}
                  placeholder="Cari provinsi..."
                  className="pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs w-40 outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-slate-700">
                <tr>
                  <th className="py-2 px-2.5 text-center w-10">No</th>
                  <th className="py-2 px-2.5 text-left">Provinsi</th>
                  <th className="py-2 px-2.5 text-right">Data masuk</th>
                  <th className="py-2 px-2.5 text-right">Belum Proses</th>
                  <th className="py-2 px-2.5 text-right">Tolak Verif</th>
                  <th className="py-2 px-2.5 text-right">Terima Nusuk</th>
                  <th className="py-2 px-2.5 text-right">Tolak Nusuk</th>
                  <th className="py-2 px-2.5 text-right">Gagal Cek</th>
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
                        active ? 'bg-emerald-50 font-semibold' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2 px-2.5 text-center font-mono text-slate-500">{p.no}</td>
                      <td className="py-2 px-2.5 text-slate-800">{p.provinsi}</td>
                      <td className="py-2 px-2.5 text-right font-mono font-semibold">
                        {p.data_masuk > 0 ? p.data_masuk.toLocaleString('id-ID') : ''}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono text-slate-500">
                        {p.belum_proses > 0 ? p.belum_proses.toLocaleString('id-ID') : ''}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono text-indigo-600">
                        {p.tolak_verifikasi > 0 ? p.tolak_verifikasi.toLocaleString('id-ID') : ''}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono text-emerald-700">
                        {p.terima_nusuk > 0 ? p.terima_nusuk.toLocaleString('id-ID') : ''}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono text-amber-600">
                        {p.tolak_nusuk > 0 ? p.tolak_nusuk.toLocaleString('id-ID') : ''}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono text-rose-600">
                        {p.gagal_cek > 0 ? p.gagal_cek.toLocaleString('id-ID') : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="sticky bottom-0 bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900">
                <tr>
                  <td colSpan={2} className="py-2.5 px-3 text-center">JUMLAH TOTAL</td>
                  <td className="py-2.5 px-2.5 text-right font-mono">{t.data_masuk.toLocaleString('id-ID')}</td>
                  <td className="py-2.5 px-2.5 text-right font-mono text-slate-600">{(t.belum_proses || 0).toLocaleString('id-ID')}</td>
                  <td className="py-2.5 px-2.5 text-right font-mono text-indigo-700">{t.tolak_verifikasi.toLocaleString('id-ID')}</td>
                  <td className="py-2.5 px-2.5 text-right font-mono text-emerald-700">{t.terima_nusuk.toLocaleString('id-ID')}</td>
                  <td className="py-2.5 px-2.5 text-right font-mono text-amber-700">{t.tolak_nusuk.toLocaleString('id-ID')}</td>
                  <td className="py-2.5 px-2.5 text-right font-mono text-rose-700">{t.gagal_cek.toLocaleString('id-ID')}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Drilldown Kabupaten Panel */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="pb-2 border-b border-slate-200 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-500">Rincian Kabupaten / Kota</div>
                <h3 className="text-sm font-bold text-slate-900">{selectedProv ? selectedProv.provinsi : '-'}</h3>
              </div>
              {selectedProv && selectedProv.data_masuk > 0 && (
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                  {((selectedProv.terima_nusuk / selectedProv.data_masuk) * 100).toFixed(1)}% Terima
                </span>
              )}
            </div>

            <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
              {kabRows.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                  Belum ada data kabupaten untuk provinsi ini. Import data SISKOHAT atau hasil robot terlebih dahulu.
                </div>
              ) : (
                kabRows.map((k) => {
                  const pct = k.data_masuk > 0 ? Math.round((k.terima_nusuk / k.data_masuk) * 100) : 0;
                  return (
                    <div key={k.kabupaten} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                      <div className="flex justify-between items-center gap-2 font-semibold text-slate-800">
                        <span className="truncate">{k.kabupaten}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono">{Number(k.total_master).toLocaleString('id-ID')} data</span>
                          <button
                            onClick={() => handleExportFilteredRegion(selectedProv.provinsi_code, k.kabupaten)}
                            title={`Download Excel khusus ${k.kabupaten}`}
                            className="p-1 rounded bg-white border border-slate-200 hover:bg-emerald-50 hover:text-emerald-700"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                        <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="flex flex-wrap justify-between gap-1 font-mono text-[11px]">
                        <span className="text-emerald-700">Terima: {k.terima_nusuk}</span>
                        <span className="text-amber-600">Tolak: {k.tolak_nusuk}</span>
                        <span className="text-rose-600">Gagal: {k.gagal_cek}</span>
                        <span className="text-slate-500">Baru: {k.belum_proses}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-2 text-xs">
            {selectedProv && (
              <div className="flex items-center gap-1.5">
                <select
                  value={exportStatusFilter}
                  onChange={(e) => setExportStatusFilter(e.target.value)}
                  className="px-2 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs flex-1"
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
                  className="py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1 shrink-0"
                >
                  <Download className="w-3.5 h-3.5" /> Export Prov Ini
                </button>
              </div>
            )}
            <button
              onClick={() => onNavigate('prarobot')}
              className="w-full py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold inline-flex items-center justify-center gap-1.5"
            >
              Buka Pra-Robot &amp; Export Retry <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => onNavigate('perbaikan')}
              className="w-full py-2 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium inline-flex items-center justify-center gap-1.5"
            >
              Buka Antrean Tim Perbaikan <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
