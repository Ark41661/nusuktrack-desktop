import React, { useEffect, useState, useCallback } from 'react';
import { Wifi, RefreshCw, HardDrive, FolderOpen, Plus, Trash2, Globe } from 'lucide-react';
import { apiGet, apiPostJson, setApiBaseUrl } from '../api';

export default function SettingsPage({ appInfo, setAppInfo, onConnectionChanged, showToast }) {
  const [mode, setMode] = useState(appInfo.config?.mode || 'host');
  const [hostUrl, setHostUrl] = useState(appInfo.config?.hostUrl || 'http://192.168.1.10:8484');
  const [autoUpdateInternet, setAutoUpdateInternet] = useState(appInfo.config?.autoUpdateInternet ?? true);
  const [autoBackupOnClose, setAutoBackupOnClose] = useState(appInfo.config?.autoBackupOnClose ?? true);

  const [serverSettings, setServerSettings] = useState({});
  const [petugasList, setPetugasList] = useState([]);
  const [newPetugas, setNewPetugas] = useState('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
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
    showToast(
      mode === 'host'
        ? 'Mode Host Utama (PC Pusat) aktif! PC Koordinator dapat terhubung lewat IP LAN di bawah.'
        : `Mode Client terhubung ke PC Host: ${cleanUrl}`
    );
  };

  const handleCheckUpdate = async (source) => {
    if (!window.nusukDesktop) {
      return showToast('Fitur pembaruan otomatis aktif pada aplikasi Desktop (.exe).', 'warning');
    }
    setCheckingUpdate(true);
    showToast(`Memeriksa pembaruan (${source === 'github' ? 'Internet / GitHub' : 'Host LAN'})...`);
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
      showToast('Daftar petugas perbaikan berhasil diperbarui.');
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
      showToast(`Folder backup diatur ke: ${folder}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleRunBackupNow = async () => {
    try {
      const res = await apiPostJson('/api/backup', { folder: serverSettings.backup_folder });
      showToast(`Backup berhasil disimpan: ${res.backup.filename}`);
      loadSettings();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleResetDatabase = async () => {
    try {
      const res = await apiPostJson('/api/database/reset', {});
      setConfirmReset(false);
      showToast(`Database berhasil dibersihkan! Backup otomatis tersimpan di: ${res.backup.filename}`);
      loadSettings();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Koneksi 2 PC (Host–Client LAN), Auto-Update &amp; Backup</h1>
        <p className="text-xs text-slate-500">
          Satu installer <code>.exe</code> untuk PC Pusat (Host) &amp; PC Koordinator (Client), dilengkapi Auto-Update GitHub (opsional) dan Auto-Update LAN.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        {/* Mode Host / Client LAN */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-4">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-800">
            <Wifi className="w-4 h-4 text-emerald-600" />
            1. Mode Koneksi PC (Host vs Client LAN)
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setMode('host')}
              className={`p-3 rounded-xl border text-left transition ${
                mode === 'host'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 bg-slate-50 text-slate-600'
              }`}
            >
              <div className="font-bold">Host Utama (PC Pusat)</div>
              <div className="text-[11px] mt-0.5 opacity-80">Menyimpan database SQLite &amp; melayani PC Koordinator di LAN.</div>
            </button>
            <button
              onClick={() => setMode('client')}
              className={`p-3 rounded-xl border text-left transition ${
                mode === 'client'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 bg-slate-50 text-slate-600'
              }`}
            >
              <div className="font-bold">Client LAN (Koordinator)</div>
              <div className="text-[11px] mt-0.5 opacity-80">Terhubung langsung ke IP lokal PC Admin Laporan.</div>
            </button>
          </div>

          {mode === 'host' ? (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
              <div className="text-slate-500">Masukkan salah satu alamat ini di PC Koordinator (Client):</div>
              <div className="font-mono font-bold text-emerald-700">
                {(appInfo.lanIps?.length ? appInfo.lanIps : ['127.0.0.1'])
                  .map((ip) => `http://${ip}:${appInfo.config?.lanPort || 8484}`)
                  .join('  |  ')}
              </div>
            </div>
          ) : (
            <label className="block space-y-1">
              <span className="text-slate-600 font-medium">Alamat IP PC Host (Admin Laporan)</span>
              <input
                type="text"
                value={hostUrl}
                onChange={(e) => setHostUrl(e.target.value)}
                placeholder="http://192.168.1.10:8484"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-mono"
              />
            </label>
          )}

          <button
            onClick={handleSaveNetworkConfig}
            className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
          >
            Simpan &amp; Terapkan Koneksi
          </button>
        </div>

        {/* Auto-Update GitHub & LAN */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-4">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-800">
            <Globe className="w-4 h-4 text-indigo-600" />
            2. Auto-Update Aplikasi (GitHub Internet &amp; LAN)
          </div>

          <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 space-y-1 text-indigo-900">
            <div className="font-semibold">Repository Rilis GitHub Terhubung:</div>
            <div className="font-mono">https://github.com/Ark41661/nusuktrack-desktop/releases</div>
            <div className="text-[11px] opacity-80">Versi terpasang saat ini: <strong>v{appInfo.version}</strong></div>
          </div>

          <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
            <div>
              <div className="font-semibold text-slate-800">Pembaruan Otomatis (Tanpa Install Ulang)</div>
              <div className="text-[11px] text-slate-500">Cek otomatis saat pertama buka &amp; setiap 30 menit (unduh di latar belakang)</div>
            </div>
            <input
              type="checkbox"
              checked={autoUpdateInternet}
              onChange={(e) => setAutoUpdateInternet(e.target.checked)}
              className="w-4 h-4 accent-indigo-600"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              disabled={checkingUpdate}
              onClick={() => handleCheckUpdate('github')}
              className="py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Cek Update GitHub
            </button>
            <button
              disabled={checkingUpdate}
              onClick={() => handleCheckUpdate('lan')}
              className="py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Wifi className="w-3.5 h-3.5" /> Cek Update dari Host LAN
            </button>
          </div>
        </div>

        {/* Backup & Aturan Sinkronisasi */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-4">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-800">
            <HardDrive className="w-4 h-4 text-emerald-600" />
            3. Auto-Backup Database &amp; Aturan Status
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Folder Backup:</span>
              <span className="font-mono text-slate-800 truncate max-w-[260px]">
                {serverSettings.backup_folder || '(Default AppData)'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Backup Terakhir:</span>
              <span className="font-mono text-emerald-700">
                {serverSettings.last_backup_at ? serverSettings.last_backup_at.replace('T', ' ').slice(0, 19) : 'Belum pernah'}
              </span>
            </div>
          </div>

          <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
            <div>
              <div className="font-semibold text-slate-800">Auto-Sync Tolak Verifikasi ke Rekap Provinsi</div>
              <div className="text-[11px] text-slate-500">Jika Tim Perbaikan menandai Tolak Verifikasi, kolom Rekap Provinsi ikut ter-update</div>
            </div>
            <input
              type="checkbox"
              checked={serverSettings.auto_sync_tolak_verifikasi !== 'false'}
              onChange={(e) => handleToggleAutoSyncVerif(e.target.checked)}
              className="w-4 h-4 accent-emerald-600"
            />
          </label>

          <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
            <div>
              <div className="font-semibold text-slate-800">Auto-Backup Setiap Tutup Aplikasi</div>
              <div className="text-[11px] text-slate-500">Arahkan folder backup ke Google Drive / OneDrive agar aman jika PC rusak</div>
            </div>
            <input
              type="checkbox"
              checked={autoBackupOnClose}
              onChange={(e) => setAutoBackupOnClose(e.target.checked)}
              className="w-4 h-4 accent-emerald-600"
            />
          </label>

          <div className="flex gap-2">
            <button
              onClick={handleSelectBackupFolder}
              className="flex-1 py-2 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <FolderOpen className="w-3.5 h-3.5" /> Pilih Folder Backup
            </button>
            <button
              onClick={handleRunBackupNow}
              className="flex-1 py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold"
            >
              Backup Sekarang (1-Klik)
            </button>
          </div>

          <div className="pt-2 border-t border-slate-200">
            {!confirmReset ? (
              <button
                onClick={() => setConfirmReset(true)}
                className="w-full py-2 px-3 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-semibold"
              >
                Reset Bersih Database (Backup Otomatis Dulu)
              </button>
            ) : (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-300 space-y-2">
                <div className="font-bold text-rose-800">
                  Yakin bersihkan semua data uji coba? Database lama otomatis di-backup dulu.
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={handleResetDatabase}
                    className="flex-1 py-1.5 rounded bg-rose-600 text-white font-bold"
                  >
                    Ya, Backup &amp; Reset Bersih
                  </button>
                  <button
                    onClick={() => setConfirmReset(false)}
                    className="px-3 py-1.5 rounded bg-white border border-slate-300 text-slate-700 font-semibold"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Manajemen Daftar Petugas Perbaikan */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
          <div className="font-bold text-sm text-slate-800">4. Daftar Petugas Tim Perbaikan Paspor</div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newPetugas}
              onChange={(e) => setNewPetugas(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddPetugas()}
              placeholder="Tambah nama petugas baru..."
              className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 outline-none"
            />
            <button
              onClick={handleAddPetugas}
              className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Tambah
            </button>
          </div>
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {petugasList.map((p) => (
              <div
                key={p}
                className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              >
                <span className="font-medium text-slate-800">{p}</span>
                <button
                  onClick={() => handleSavePetugasList(petugasList.filter((x) => x !== p))}
                  className="text-rose-500 hover:text-rose-700"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
