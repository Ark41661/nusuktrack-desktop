import React, { useEffect, useState, useCallback } from 'react';
import {
  LayoutDashboard,
  FileSpreadsheet,
  UploadCloud,
  Wrench,
  Archive,
  Settings,
  RefreshCw,
  Wifi,
  WifiOff,
  Download,
  CheckCircle2,
  AlertTriangle,
  X
} from 'lucide-react';
import { apiGet, setApiBaseUrl } from './api';
import DashboardPage from './pages/DashboardPage';
import PraRobotPage from './pages/PraRobotPage';
import PascaRobotPage from './pages/PascaRobotPage';
import PerbaikanPage from './pages/PerbaikanPage';
import ArsipAuditPage from './pages/ArsipAuditPage';
import SettingsPage from './pages/SettingsPage';

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [role, setRole] = useState('admin'); // 'admin' | 'koordinator'
  const [appInfo, setAppInfo] = useState({
    version: '1.0.0',
    isPackaged: false,
    lanIps: [],
    config: { mode: 'host', hostUrl: 'http://127.0.0.1:8484', autoUpdateInternet: true, autoBackupOnClose: true }
  });
  const [health, setHealth] = useState({ connected: false, version: '', lanIps: [] });
  const [provinces, setProvinces] = useState([]);
  const [toast, setToast] = useState(null);
  const [updateBanner, setUpdateBanner] = useState(null);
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
        });
      }
      await checkServerConnection();
    }
    boot();
    return () => {
      if (cleanupUpdate) cleanupUpdate();
    };
  }, [checkServerConnection]);

  const handleSwitchRole = async (nextRole) => {
    setRole(nextRole);
    if (window.nusukDesktop) {
      await window.nusukDesktop.saveLocalConfig({ role: nextRole });
    }
    if (nextRole === 'koordinator' && (activeTab === 'prarobot' || activeTab === 'pascarobot')) {
      setActiveTab('perbaikan');
    }
    showToast(
      nextRole === 'admin'
        ? 'Mode Admin Laporan (Host) aktif: seluruh modul tersedia.'
        : 'Mode Koordinator Tim Perbaikan aktif: fokus pada Antrean Tolak Nusuk & Laporan Harian.'
    );
  };

  const triggerRefresh = () => setRefreshTick((t) => t + 1);

  const navItems = [
    { id: 'dashboard', label: '1. Rekap Provinsi', icon: LayoutDashboard, roles: ['admin', 'koordinator'] },
    { id: 'prarobot', label: '2. Pra-Robot & Batch', icon: FileSpreadsheet, roles: ['admin'] },
    { id: 'pascarobot', label: '3. Pasca-Robot', icon: UploadCloud, roles: ['admin'] },
    { id: 'perbaikan', label: '4. Tim Perbaikan', icon: Wrench, roles: ['admin', 'koordinator'] },
    { id: 'arsip', label: '5. Brankas & Audit', icon: Archive, roles: ['admin', 'koordinator'] },
    { id: 'settings', label: '6. Koneksi & Update', icon: Settings, roles: ['admin', 'koordinator'] }
  ].filter((item) => item.roles.includes(role));

  const primaryLanIp = health.lanIps?.[0] || appInfo.lanIps?.[0] || '127.0.0.1';
  const isClientMode = appInfo.config?.mode === 'client';

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Topbar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-sm shadow-sm">
            NT
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-slate-900">NusukTrack Desktop</span>
              <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono">
                v{appInfo.version}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Pos Komando Pra-Robot, Pasca-Robot &amp; Laporan Harian Tim Perbaikan
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Role Switcher */}
          <div className="flex items-center bg-slate-100 border border-slate-200 rounded-lg p-0.5 text-xs">
            <button
              onClick={() => handleSwitchRole('admin')}
              className={`px-3 py-1.5 rounded-md font-medium transition ${
                role === 'admin' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Admin Laporan (Host)
            </button>
            <button
              onClick={() => handleSwitchRole('koordinator')}
              className={`px-3 py-1.5 rounded-md font-medium transition ${
                role === 'koordinator' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Koordinator Perbaikan
            </button>
          </div>

          {/* Connection Status */}
          <button
            onClick={checkServerConnection}
            title="Klik untuk cek ulang koneksi server"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
              health.connected
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            {health.connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            {health.connected
              ? isClientMode
                ? `Client Terhubung`
                : `Host LAN: ${primaryLanIp}:${appInfo.config?.lanPort || 8484}`
              : 'Server Belum Terhubung'}
          </button>
        </div>
      </header>

      {/* Auto-Update Notification Bar */}
      {updateBanner && updateBanner.state !== 'not-available' && (
        <div className="bg-indigo-600 text-white px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-medium">
            <Download className="w-4 h-4" />
            <span>{updateBanner.message}</span>
          </div>
          <div className="flex items-center gap-2">
            {updateBanner.state === 'available' && (
              <button
                onClick={() => window.nusukDesktop?.downloadUpdate()}
                className="px-3 py-1 rounded bg-white text-indigo-700 font-semibold hover:bg-indigo-50"
              >
                Unduh Update Sekarang
              </button>
            )}
            {updateBanner.state === 'downloaded' && (
              <button
                onClick={() => window.nusukDesktop?.installUpdate()}
                className="px-3 py-1 rounded bg-emerald-400 text-slate-900 font-bold hover:bg-emerald-300"
              >
                Restart &amp; Pasang Update
              </button>
            )}
            <button onClick={() => setUpdateBanner(null)} className="opacity-80 hover:opacity-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Body Layout */}
      <div className="flex-1 flex flex-col lg:flex-row min-w-0">
        {/* Sidebar */}
        <aside className="lg:w-60 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 p-3 flex flex-col justify-between gap-4">
          <nav className="flex lg:flex-col gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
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

          <div className="hidden lg:block bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-xs">
            <div className="font-semibold text-slate-700">Info Sinkronisasi</div>
            <div className="flex justify-between text-slate-500">
              <span>Mode</span>
              <span className="font-mono font-semibold text-slate-800 uppercase">
                {appInfo.config?.mode || 'HOST'}
              </span>
            </div>
            <div className="flex justify-between text-slate-500">
              <span>Update GitHub</span>
              <span className="font-semibold text-emerald-700">
                {appInfo.config?.autoUpdateInternet ? 'Aktif' : 'Manual'}
              </span>
            </div>
            <button
              onClick={triggerRefresh}
              className="w-full mt-1 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-medium inline-flex items-center justify-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Muat Ulang Data
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 p-4 md:p-6 space-y-4 min-w-0">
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
          {activeTab === 'prarobot' && (
            <PraRobotPage
              provinces={provinces}
              refreshTick={refreshTick}
              showToast={showToast}
              onDataChanged={triggerRefresh}
            />
          )}
          {activeTab === 'pascarobot' && (
            <PascaRobotPage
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
