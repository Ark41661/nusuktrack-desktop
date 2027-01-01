import React, { useEffect, useState, useCallback } from 'react';
import {
  LayoutDashboard,
  UploadCloud,
  FileSpreadsheet,
  Wrench,
  Archive,
  Settings,
  RefreshCw,
  Download,
  CheckCircle2,
  AlertTriangle,
  X
} from 'lucide-react';
import { apiGet, setApiBaseUrl } from './api';
import SmartImportPage from './pages/SmartImportPage';
import DashboardPage from './pages/DashboardPage';
import PraRobotPage from './pages/PraRobotPage';
import PerbaikanPage from './pages/PerbaikanPage';
import ArsipAuditPage from './pages/ArsipAuditPage';
import SettingsPage from './pages/SettingsPage';

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [role, setRole] = useState('admin'); // 'admin' | 'koordinator'
  const [appInfo, setAppInfo] = useState({
    version: '1.1.0',
    isPackaged: false,
    lanIps: [],
    config: { mode: 'host', hostUrl: 'http://127.0.0.1:8484', autoUpdateInternet: true, autoBackupOnClose: true }
  });
  const [health, setHealth] = useState({ connected: false, version: '', lanIps: [] });
  const [provinces, setProvinces] = useState([]);
  const [toast, setToast] = useState(null);
  const [updateBanner, setUpdateBanner] = useState(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const checkServerConnection = useCallback(async () => {
    try {
      const h = await apiGet('/api/health');
      setHealth({ connected: true, version: h.version, lanIps: h.lanIps || [] });
      const p = await apiGet('/api/provinces');
      setProvinces(p.provinces || []);
    } catch {
      setHealth({ connected: false, version: '', lanIps: [] });
    }
  }, []);

  useEffect(() => {
    let cleanupUpdate = null;
    async function boot() {
      if (window.nusukDesktop) {
        const info = await window.nusukDesktop.getAppInfo();
        setAppInfo(info);
        const cfg = info.config || {};
        setRole(cfg.role || 'admin');
        if (cfg.mode === 'client' && cfg.hostUrl) {
          setApiBaseUrl(cfg.hostUrl);
        } else {
          setApiBaseUrl(`http://127.0.0.1:${cfg.lanPort || 8484}`);
        }
        if (cfg.role === 'koordinator') {
          setActiveTab('perbaikan');
        }
        cleanupUpdate = window.nusukDesktop.onUpdateStatus((payload) => {
          setUpdateBanner(payload);
          if (payload.state === 'downloaded') {
            setUpdateDismissed(false);
          } else if (payload.state === 'not-available' && payload.manual) {
            showToast(payload.message, 'info');
          } else if (payload.state === 'error' && payload.manual) {
            showToast(payload.message, 'warning');
          }
        });
      }
      await checkServerConnection();
    }
    boot();
    return () => {
      if (cleanupUpdate) cleanupUpdate();
    };
  }, [checkServerConnection, showToast]);

  const handleSwitchRole = async (nextRole) => {
    setRole(nextRole);
    if (window.nusukDesktop) {
      await window.nusukDesktop.saveLocalConfig({ role: nextRole });
    }
    if (nextRole === 'koordinator' && activeTab === 'prarobot') {
      setActiveTab('perbaikan');
    }
    showToast(
      nextRole === 'admin'
        ? 'Beralih ke tampilan Admin Laporan.'
        : 'Beralih ke tampilan Tim Perbaikan.'
    );
  };

  const triggerRefresh = () => setRefreshTick((t) => t + 1);

  const navItems = [
    { id: 'dashboard', label: 'Rekap Provinsi', icon: LayoutDashboard, roles: ['admin', 'koordinator'] },
    { id: 'smartimport', label: 'Import Excel', icon: UploadCloud, roles: ['admin', 'koordinator'] },
    { id: 'prarobot', label: 'Siapkan Data Robot', icon: FileSpreadsheet, roles: ['admin'] },
    { id: 'perbaikan', label: 'Tim Perbaikan', icon: Wrench, roles: ['admin', 'koordinator'] },
    { id: 'arsip', label: 'Arsip & Lacak', icon: Archive, roles: ['admin', 'koordinator'] },
    { id: 'settings', label: 'Pengaturan', icon: Settings, roles: ['admin', 'koordinator'] }
  ].filter((item) => item.roles.includes(role));

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-800">
      {/* Topbar Bersih & Profesional */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-sm shadow-sm">
            NT
          </div>
          <div>
            <div className="font-bold text-sm text-slate-900 leading-tight">NusukTrack</div>
            <div className="text-xs text-slate-500">Rekap Data Paspor &amp; Perbaikan Jamaah</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Pilihan Peran */}
          <div className="flex items-center bg-slate-100 rounded-lg p-0.5 text-xs">
            <button
              onClick={() => handleSwitchRole('admin')}
              className={`px-3 py-1.5 rounded-md font-medium transition ${
                role === 'admin' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Admin Laporan
            </button>
            <button
              onClick={() => handleSwitchRole('koordinator')}
              className={`px-3 py-1.5 rounded-md font-medium transition ${
                role === 'koordinator' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Tim Perbaikan
            </button>
          </div>

          {/* Tombol pengingat update jika ditunda */}
          {updateBanner?.state === 'downloaded' && updateDismissed && (
            <button
              onClick={() => setUpdateDismissed(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              Pembaruan Siap
            </button>
          )}

          {/* Indikator Koneksi Sederhana */}
          <button
            onClick={checkServerConnection}
            title="Klik untuk memeriksa koneksi data"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium border transition ${
              health.connected
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${health.connected ? 'bg-emerald-500' : 'bg-rose-500'}`}
            />
            {health.connected ? 'Siap Dipakai' : 'Belum Terhubung'}
          </button>
        </div>
      </header>

      {/* Kartu Pembaruan Ramah (Pojok Kanan Bawah) */}
      {updateBanner && !updateDismissed && (updateBanner.state === 'available' || updateBanner.state === 'downloading') && (
        <div className="fixed bottom-5 right-5 z-50 w-80 sm:w-96 bg-white border border-slate-200 rounded-2xl shadow-xl p-4 space-y-2.5 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <Download className="w-4 h-4 animate-bounce" />
              </div>
              <div>
                <div className="font-bold text-slate-900 text-sm">
                  Menyiapkan Versi Baru {updateBanner.version ? `(v${updateBanner.version})` : ''}
                </div>
                <div className="text-slate-500">Anda tetap bisa bekerja seperti biasa.</div>
              </div>
            </div>
            <button onClick={() => setUpdateDismissed(true)} className="text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>Mengunduh...</span>
              <span className="font-mono font-semibold text-emerald-700">{updateBanner.percent || 0}%</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                style={{ width: `${Math.max(8, updateBanner.percent || 0)}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {updateBanner && !updateDismissed && updateBanner.state === 'downloaded' && (
        <div className="fixed bottom-5 right-5 z-50 w-80 sm:w-96 bg-white border border-emerald-300 rounded-2xl shadow-2xl p-4 space-y-3 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <div className="font-bold text-slate-900 text-sm">
                  Pembaruan v{updateBanner.version} Siap
                </div>
                <div className="text-emerald-700 font-medium">Data Anda 100% aman</div>
              </div>
            </div>
            <button onClick={() => setUpdateDismissed(true)} className="text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-slate-600 leading-relaxed">
            Aplikasi akan menutup sebentar (±5 detik) lalu terbuka kembali otomatis dengan versi terbaru.
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => window.nusukDesktop?.installUpdate()}
              className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm transition"
            >
              Perbarui Sekarang
            </button>
            <button
              onClick={() => setUpdateDismissed(true)}
              className="py-2.5 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition"
            >
              Nanti Saja
            </button>
          </div>
        </div>
      )}

      {/* Body Layout */}
      <div className="flex-1 flex flex-col lg:flex-row min-w-0">
        {/* Sidebar Minimalis */}
        <aside className="lg:w-56 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 p-3 flex flex-col justify-between gap-4">
          <nav className="flex lg:flex-col gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                    active
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="hidden lg:flex flex-col gap-2 pt-3 border-t border-slate-100">
            <button
              onClick={triggerRefresh}
              className="w-full py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Segarkan Data
            </button>
            <div className="text-[11px] text-slate-400 text-center">Versi {appInfo.version}</div>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 p-5 md:p-6 space-y-5 min-w-0 max-w-[1440px] w-full mx-auto">
          {toast && (
            <div
              className={`rounded-xl px-4 py-3 text-xs font-medium border flex items-center justify-between gap-3 shadow-sm ${
                toast.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : toast.type === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              <div className="flex items-center gap-2">
                {toast.type === 'error' || toast.type === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{toast.message}</span>
              </div>
              <button onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardPage
              refreshTick={refreshTick}
              showToast={showToast}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'smartimport' && (
            <SmartImportPage
              provinces={provinces}
              showToast={showToast}
              onDataChanged={triggerRefresh}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'prarobot' && (
            <PraRobotPage
              provinces={provinces}
              refreshTick={refreshTick}
              showToast={showToast}
              onDataChanged={triggerRefresh}
            />
          )}
          {activeTab === 'perbaikan' && (
            <PerbaikanPage
              provinces={provinces}
              refreshTick={refreshTick}
              showToast={showToast}
              onDataChanged={triggerRefresh}
            />
          )}
          {activeTab === 'arsip' && (
            <ArsipAuditPage refreshTick={refreshTick} showToast={showToast} />
          )}
          {activeTab === 'settings' && (
            <SettingsPage
              appInfo={appInfo}
              setAppInfo={setAppInfo}
              onConnectionChanged={checkServerConnection}
              showToast={showToast}
            />
          )}
        </main>
      </div>
    </div>
  );
}
