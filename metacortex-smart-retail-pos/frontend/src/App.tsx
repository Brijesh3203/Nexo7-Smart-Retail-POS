import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuthStore } from './store/authStore';
import { useNetworkStore } from './store/networkStore';
import { useSettingsStore } from './store/settingsStore';
import { refreshSyncCounts, syncPendingTransactions } from './services/syncService';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { PosBillingPage } from './pages/PosBillingPage';
import { ProductsInventoryPage } from './pages/ProductsInventoryPage';
import { CustomersPage } from './pages/CustomersPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { Role } from './types';

const RoleGuard: React.FC<{ roles: Role[]; children: React.ReactElement }> = ({
  roles,
  children,
}) => {
  const { user, token } = useAuthStore();
  if (!token || !user) {
    return <Navigate to="/login" replace />;
  }
  if (!roles.includes(user.role)) {
    return <Navigate to="/pos" replace />;
  }
  return children;
};

export function App() {
  const { token, user } = useAuthStore();
  const { setOnline } = useNetworkStore();
  const { fetchSettings } = useSettingsStore();

  useEffect(() => {
    const handleOnline = () => {
      setOnline(true);
      syncPendingTransactions();
    };
    const handleOffline = () => {
      setOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setOnline(navigator.onLine);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [setOnline]);

  useEffect(() => {
    if (token) {
      fetchSettings();
      refreshSyncCounts();
      if (navigator.onLine) {
        syncPendingTransactions();
      }
    }
  }, [token, fetchSettings]);

  const defaultHome = user?.role === 'ADMIN' ? '/dashboard' : '/pos';

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/"
          element={
            token && user ? (
              <Layout onManualSync={() => syncPendingTransactions()} />
            ) : (
              <Navigate to="/login" replace />
            )
          }
        >
          <Route index element={<Navigate to={defaultHome} replace />} />
          <Route
            path="dashboard"
            element={
              <RoleGuard roles={['ADMIN']}>
                <DashboardPage />
              </RoleGuard>
            }
          />
          <Route
            path="pos"
            element={
              <RoleGuard roles={['ADMIN', 'MANAGER', 'CASHIER']}>
                <PosBillingPage />
              </RoleGuard>
            }
          />
          <Route
            path="inventory"
            element={
              <RoleGuard roles={['ADMIN', 'MANAGER']}>
                <ProductsInventoryPage />
              </RoleGuard>
            }
          />
          <Route
            path="customers"
            element={
              <RoleGuard roles={['ADMIN', 'MANAGER', 'CASHIER']}>
                <CustomersPage />
              </RoleGuard>
            }
          />
          <Route
            path="suppliers"
            element={
              <RoleGuard roles={['ADMIN', 'MANAGER']}>
                <SuppliersPage />
              </RoleGuard>
            }
          />
          <Route
            path="transactions"
            element={
              <RoleGuard roles={['ADMIN', 'MANAGER', 'CASHIER']}>
                <TransactionsPage />
              </RoleGuard>
            }
          />
          <Route
            path="reports"
            element={
              <RoleGuard roles={['ADMIN', 'MANAGER']}>
                <ReportsPage />
              </RoleGuard>
            }
          />
          <Route
            path="settings"
            element={
              <RoleGuard roles={['ADMIN']}>
                <SettingsPage />
              </RoleGuard>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to={token ? defaultHome : '/login'} replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
