import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Users,
  Truck,
  Receipt,
  BarChart3,
  Settings,
  LogOut,
  Wifi,
  WifiOff,
  RefreshCw,
  AlertTriangle,
  Menu,
  X,
  Globe,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { useNetworkStore } from '../store/networkStore';
import { useSettingsStore } from '../store/settingsStore';
import { LANGUAGE_LABELS, t, TranslationKey } from '../i18n/translations';
import { LanguageCode, Role } from '../types';

interface NavItem {
  to: string;
  labelKey: TranslationKey;
  icon: React.ComponentType<{ className?: string }>;
  roles: Role[];
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', labelKey: 'navDashboard', icon: LayoutDashboard, roles: ['ADMIN'] },
  { to: '/pos', labelKey: 'navPos', icon: ShoppingCart, roles: ['ADMIN', 'MANAGER', 'CASHIER'] },
  { to: '/inventory', labelKey: 'navInventory', icon: Package, roles: ['ADMIN', 'MANAGER'] },
  { to: '/customers', labelKey: 'navCustomers', icon: Users, roles: ['ADMIN', 'MANAGER', 'CASHIER'] },
  { to: '/suppliers', labelKey: 'navSuppliers', icon: Truck, roles: ['ADMIN', 'MANAGER'] },
  { to: '/transactions', labelKey: 'navTransactions', icon: Receipt, roles: ['ADMIN', 'MANAGER', 'CASHIER'] },
  { to: '/reports', labelKey: 'navReports', icon: BarChart3, roles: ['ADMIN', 'MANAGER'] },
  { to: '/settings', labelKey: 'navSettings', icon: Settings, roles: ['ADMIN'] },
];

export const Layout: React.FC<{ onManualSync: () => void }> = ({ onManualSync }) => {
  const { user, logout } = useAuthStore();
  const { isOnline, isSyncing, pendingCount, failedCount, conflictCount } = useNetworkStore();
  const { settings, language, setLanguage } = useSettingsStore();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => user && item.roles.includes(user.role));

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Demo + Status Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 lg:px-6 h-16 flex items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100"
            aria-label="Toggle navigation"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <img src="/logo.svg" alt="Nexo7 Logo" className="h-9 w-9 shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900 truncate text-sm sm:text-base">
                {settings.brandName}
              </span>
            </div>
            <p className="text-xs text-slate-500 truncate">{settings.storeName}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {/* Language Quick Switcher */}
          <div className="hidden md:flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
            <Globe className="h-3.5 w-3.5 text-slate-500" />
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              className="bg-transparent text-xs font-medium text-slate-700 focus:outline-none cursor-pointer"
              aria-label="Language"
            >
              {(Object.keys(LANGUAGE_LABELS) as LanguageCode[]).map((code) => (
                <option key={code} value={code}>
                  {LANGUAGE_LABELS[code]}
                </option>
              ))}
            </select>
          </div>

          {/* Conflict Alert Pill */}
          {conflictCount > 0 && (user?.role === 'ADMIN' || user?.role === 'MANAGER') && (
            <button
              type="button"
              onClick={() => navigate('/inventory?tab=conflicts')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>{conflictCount} Conflict{conflictCount > 1 ? 's' : ''}</span>
            </button>
          )}

          {/* Pending Sync Pill */}
          {(pendingCount > 0 || failedCount > 0) && (
            <button
              type="button"
              onClick={onManualSync}
              disabled={!isOnline || isSyncing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-60"
              title="Synchronize queued offline transactions"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>
                {pendingCount + failedCount} {t(language, 'pendingSync')}
              </span>
            </button>
          )}

          {/* Online / Offline Badge */}
          <div
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold border ${
              isOnline
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">
              {isOnline ? t(language, 'online') : t(language, 'offline')}
            </span>
          </div>

          {/* User Info */}
          <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-slate-200">
            <div className="text-right">
              <div className="text-xs font-semibold text-slate-900">{user?.name}</div>
              <div className="text-[11px] font-medium text-blue-600">{user?.role}</div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-red-600 transition-colors"
              title={t(language, 'logout')}
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex w-60 shrink-0 flex-col bg-white border-r border-slate-200 py-4 px-3 no-print">
          <nav className="space-y-1 flex-1">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{t(language, item.labelKey)}</span>
                </NavLink>
              );
            })}
          </nav>

          <div className="mt-4 pt-4 border-t border-slate-200 px-2">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">
              <div className="font-semibold text-slate-800">Offline-First Ready</div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                IndexedDB + Service Worker active. Sales queue automatically on disconnect.
              </div>
            </div>
          </div>
        </aside>

        {/* Mobile/Tablet Drawer */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden no-print"
            onClick={() => setMobileMenuOpen(false)}
          >
            <aside
              className="w-64 h-full bg-white border-r border-slate-200 p-4 flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-200">
                <span className="font-bold text-slate-900 text-sm">{settings.brandName}</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1 text-slate-500"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="space-y-1 flex-1">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileMenuOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium ${
                          isActive ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
                        }`
                      }
                    >
                      <Icon className="h-4 w-4" />
                      <span>{t(language, item.labelKey)}</span>
                    </NavLink>
                  );
                })}
              </nav>
              <button
                type="button"
                onClick={handleLogout}
                className="mt-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-700"
              >
                <LogOut className="h-4 w-4" />
                <span>{t(language, 'logout')}</span>
              </button>
            </aside>
          </div>
        )}

        {/* Main Content */}
        <main className="flex-1 min-w-0 overflow-y-auto p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
