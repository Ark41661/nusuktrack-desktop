import React, { useEffect, useState, useCallback } from 'react';
import { RefreshCw, HardDrive, FolderOpen, Plus, Trash2, Users, ChevronDown, ChevronUp, Wifi } from 'lucide-react';
import { apiGet, apiPostJson, setApiBaseUrl } from '../api';
import InfoTip from '../components/InfoTip';
import { formatDateTimeShort } from '../utils/labels';

export default function SettingsPage({ appInfo, setAppInfo, onConnectionChanged, showToast }) {
  const [mode, setMode] = useState(appInfo.config?.mode || 'host');
  const [hostUrl, setHostUrl] = useState(appInfo.config?.hostUrl || 'http://192.168.1.10:8484');
  const [autoUpdateInternet, setAutoUpdateInternet] = useState(appInfo.config?.autoUpdateInternet ?? true);
  const [autoBackupOnClose, setAutoBackupOnClose] = useState(appInfo.config?.autoBackupOnClose ?? true);

  const [serverSettings, setServerSettings] = useState({});
  const [petugasList, setPetugasList] = useState([]);
  const [newPetugas, setNewPetugas] = useState('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const res = await apiGet('/api/settings');
      setServerSettings(res.settings || {});
      setPetugasList(JSON.parse(res.settings?.petugas_list || '[]'));
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSaveNetworkConfig = async () => {
    const cleanUrl = mode === 'host' ? `http://127.0.0.1:${appInfo.config?.lanPort || 8484}` : hostUrl.trim();
    setApiBaseUrl(cleanUrl);
    if (window.nusukDesktop) {
      const nextCfg = await window.nusukDesktop.saveLocalConfig({
        mode,
        hostUrl: cleanUrl,
        autoUpdateInternet,
        autoBackupOnClose
      });
      setAppInfo((prev) => ({ ...prev, config: nextCfg }));
    }
    await onConnectionChanged();
    await loadSettings();
    showToast('Pengaturan berhasil disimpan.');
  };

  const handleToggleAutoUpdate = async (checked) => {
    setAutoUpdateInternet(checked);
    if (window.nusukDesktop) {
      const nextCfg = await window.nusukDesktop.saveLocalConfig({ autoUpdateInternet: checked });
      setAppInfo((prev) => ({ ...prev, config: nextCfg }));
    }
    showToast(checked ? 'Pembaruan otomatis diaktifkan.' : 'Pembaruan otomatis dimatikan.');
  };

  const handleToggleAutoBackup = async (checked) => {
    setAutoBackupOnClose(checked);
    if (window.nusukDesktop) {
      const nextCfg = await window.nusukDesktop.saveLocalConfig({ autoBackupOnClose: checked });
      setAppInfo((prev) => ({ ...prev, config: nextCfg }));
    }
  };

  const handleCheckUpdate = async (source = 'github') => {
    if (!window.nusukDesktop) {
      return showToast('Pembaruan otomatis aktif pada aplikasi Desktop.', 'warning');
    }
    setCheckingUpdate(true);
    showToast('Sedang memeriksa versi terbaru...');
    try {
      await window.nusukDesktop.checkUpdate({ source, hostUrl });
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleToggleAutoSyncVerif = async (val) => {
    try {
      await apiPostJson('/api/settings', { auto_sync_tolak_verifikasi: val ? 'true' : 'false' });
      setServerSettings((prev) => ({ ...prev, auto_sync_tolak_verifikasi: val ? 'true' : 'false' }));
      showToast('Pengaturan sinkronisasi Tolak Verifikasi disimpan.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSavePetugasList = async (nextList) => {
    setPetugasList(nextList);
    try {
      await apiPostJson('/api/settings', { petugas_list: nextList });
      showToast('Daftar petugas berhasil diperbarui.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleAddPetugas = () => {
    const trimmed = newPetugas.trim();
    if (!trimmed || petugasList.includes(trimmed)) return;
    setNewPetugas('');
    handleSavePetugasList([...petugasList, trimmed]);
  };

  const handleSelectBackupFolder = async () => {
    if (!window.nusukDesktop) return;
    const folder = await window.nusukDesktop.selectFolder();
    if (!folder) return;
    try {
      await apiPostJson('/api/settings', { backup_folder: folder });
      setServerSettings((prev) => ({ ...prev, backup_folder: folder }));
      showToast(`Folder penyimpanan cadangan diubah ke: ${folder}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleRunBackupNow = async () => {
    try {
      const res = await apiPostJson('/api/backup', { folder: serverSettings.backup_folder });
      showToast(`Cadangan data berhasil disimpan: ${res.backup.filename}`);
      loadSettings();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleResetDatabase = async () => {
    try {
      const res = await apiPostJson('/api/database/reset', {});
      setConfirmReset(false);
      showToast(`Semua data berhasil dibersihkan. Cadangan lama tersimpan di: ${res.backup.filename}`);
      loadSettings();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Pengaturan</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Kelola nama petugas, cadangan data, dan pembaruan aplikasi
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
        {/* 1. Daftar Nama Petugas */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5">
          <div className="font-bold text-sm text-slate-800 flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-600" />
            Daftar Petugas Perbaikan
            <InfoTip text="Nama petugas di sini akan otomatis muncul pada pilihan Bagi Rata Tugas di menu Tim Perbaikan." />
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newPetugas}
              onChange={(e) => setNewPetugas(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddPetugas()}
              placeholder="Ketik nama petugas baru..."
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 outline-none focus:border-emerald-500 focus:bg-white transition"
            />
            <button
              onClick={handleAddPetugas}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1 transition"
            >
              <Plus className="w-3.5 h-3.5" /> Tambah
            </button>
          </div>
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {petugasList.map((p) => (
              <div
                key={p}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-100"
              >
                <span className="font-medium text-slate-800">{p}</span>
                <button
                  onClick={() => handleSavePetugasList(petugasList.filter((x) => x !== p))}
                  title="Hapus petugas"
                  className="text-slate-400 hover:text-rose-600 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* 2. Cadangan Data & Pembaruan Aplikasi */}
        <div className="space-y-5">
          {/* Cadangan Data */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5">
            <div className="font-bold text-sm text-slate-800 flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-emerald-600" />
              Cadangan Data (Backup)
              <InfoTip text="Simpan salinan data ke folder pilihan Anda (misalnya folder Google Drive atau Flashdisk) agar data aman bila komputer bermasalah." />
            </div>

            <div className="space-y-1.5 text-slate-600">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Cadangan Terakhir:</span>
                <span className="font-medium text-emerald-700">
                  {serverSettings.last_backup_at ? formatDateTimeShort(serverSettings.last_backup_at) : 'Belum pernah'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Folder Simpan:</span>
                <span className="truncate max-w-[230px] text-slate-700" title={serverSettings.backup_folder || ''}>
                  {serverSettings.backup_folder || 'Folder Bawaan Aplikasi'}
                </span>
              </div>
            </div>

            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 cursor-pointer">
              <span className="font-medium text-slate-700">Cadangkan otomatis saat aplikasi ditutup</span>
              <input
                type="checkbox"
                checked={autoBackupOnClose}
                onChange={(e) => handleToggleAutoBackup(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
            </label>

            <div className="flex gap-2">
              <button
                onClick={handleSelectBackupFolder}
                className="flex-1 py-2 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 font-semibold inline-flex items-center justify-center gap-1.5 transition"
              >
                <FolderOpen className="w-3.5 h-3.5" /> Pilih Folder
              </button>
              <button
                onClick={handleRunBackupNow}
                className="flex-1 py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold transition"
              >
                Cadangkan Sekarang
              </button>
            </div>
          </div>

          {/* Pembaruan Aplikasi */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="font-bold text-sm text-slate-800 flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-emerald-600" />
                Pembaruan Aplikasi
                <InfoTip text="Aplikasi otomatis memeriksa dan mengunduh versi baru di latar belakang tanpa perlu install ulang dan tanpa menghapus data." />
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
                Versi {appInfo.version}
              </span>
            </div>

            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 cursor-pointer">
              <span className="font-medium text-slate-700">Periksa pembaruan otomatis</span>
              <input
                type="checkbox"
                checked={autoUpdateInternet}
                onChange={(e) => handleToggleAutoUpdate(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
            </label>

            <button
              disabled={checkingUpdate}
              onClick={() => handleCheckUpdate('github')}
              className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {checkingUpdate ? 'Memeriksa...' : 'Periksa Pembaruan Sekarang'}
            </button>
          </div>
        </div>
      </div>

      {/* Pengaturan Lanjutan (Terlipat secara default agar tampilan tetap simpel untuk pegawai awam) */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden text-xs">
        <button
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 transition"
        >
          <div className="font-semibold text-slate-700 flex items-center gap-2">
            <Wifi className="w-4 h-4 text-slate-400" />
            Pengaturan Lanjutan (Hubungkan 2 Komputer &amp; Reset Data)
          </div>
          {showAdvanced ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
        </button>

        {showAdvanced && (
          <div className="px-5 pb-5 pt-2 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Hubungkan 2 Komputer */}
            <div className="space-y-3">
              <div className="font-bold text-slate-800 flex items-center">
                Hubungkan Komputer Admin &amp; Komputer Tim Perbaikan
                <InfoTip text="Pilih Komputer Utama pada PC Admin Laporan. Pada PC Koordinator Tim Perbaikan, pilih Komputer Tim lalu masukkan alamat komputer utama." align="left" />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setMode('host')}
                  className={`p-3 rounded-xl border text-left transition ${
                    mode === 'host'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-semibold'
                      : 'border-slate-200 bg-slate-50 text-slate-600'
                  }`}
                >
                  Komputer Utama (Admin)
                </button>
                <button
                  onClick={() => setMode('client')}
                  className={`p-3 rounded-xl border text-left transition ${
                    mode === 'client'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-semibold'
                      : 'border-slate-200 bg-slate-50 text-slate-600'
                  }`}
                >
                  Komputer Tim (Terhubung)
                </button>
              </div>

              {mode === 'host' ? (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="text-slate-500">Alamat untuk dimasukkan di Komputer Tim (dalam WiFi/LAN yang sama):</div>
                  <div className="font-mono font-bold text-emerald-700">
                    {(appInfo.lanIps?.length ? appInfo.lanIps : ['127.0.0.1'])
                      .map((ip) => `http://${ip}:${appInfo.config?.lanPort || 8484}`)
                      .join('  |  ')}
                  </div>
                </div>
              ) : (
                <label className="block space-y-1">
                  <span className="text-slate-500 font-medium">Alamat Komputer Utama</span>
                  <input
                    type="text"
                    value={hostUrl}
                    onChange={(e) => setHostUrl(e.target.value)}
                    placeholder="http://192.168.1.10:8484"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono"
                  />
                </label>
              )}

              <div className="flex gap-2">
                <button
                  onClick={handleSaveNetworkConfig}
                  className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                >
                  Simpan Koneksi
                </button>
                {mode === 'client' && (
                  <button
                    onClick={() => handleCheckUpdate('lan')}
                    className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 font-medium text-slate-700"
                  >
                    Cek Update dari Komputer Utama
                  </button>
                )}
              </div>
            </div>

            {/* Sinkronisasi & Reset Data */}
            <div className="space-y-3">
              <div className="font-bold text-slate-800">Aturan Sinkronisasi &amp; Bersihkan Data</div>

              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 cursor-pointer">
                <span className="font-medium text-slate-700">
                  Otomatis perbarui Rekap Provinsi saat Tim menandai Tolak Verifikasi
                </span>
                <input
                  type="checkbox"
                  checked={serverSettings.auto_sync_tolak_verifikasi !== 'false'}
                  onChange={(e) => handleToggleAutoSyncVerif(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
              </label>

              {!confirmReset ? (
                <button
                  onClick={() => setConfirmReset(true)}
                  className="w-full py-2.5 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-semibold transition"
                >
                  Kosongkan Semua Data (Cadangan Dibuat Otomatis)
                </button>
              ) : (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 space-y-2">
                  <div className="font-semibold text-rose-800">
                    Yakin ingin mengosongkan semua data? Cadangan data lama akan disimpan otomatis terlebih dahulu.
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={handleResetDatabase}
                      className="flex-1 py-2 rounded-lg bg-rose-600 text-white font-semibold"
                    >
                      Ya, Kosongkan Data
                    </button>
                    <button
                      onClick={() => setConfirmReset(false)}
                      className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 font-medium"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
