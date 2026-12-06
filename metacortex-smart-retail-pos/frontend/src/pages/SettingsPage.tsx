import React, { useEffect, useState } from 'react';
import {
  Save,
  UserPlus,
  RotateCcw,
  Shield,
  KeyRound,
  Store,
  FileCheck2,
  AlertTriangle,
} from 'lucide-react';
import { api, ApiError } from '../services/api';
import { Employee, LanguageCode, Role, StoreSettings } from '../types';
import { useSettingsStore } from '../store/settingsStore';
import { cacheCatalogAndCustomers } from '../services/syncService';
import { Modal } from '../components/Modal';
import { LANGUAGE_LABELS } from '../i18n/translations';

interface AuditLogRecord {
  id: string;
  action: string;
  entity: string;
  details?: string;
  createdAt: string;
  employee?: { name: string; employeeCode: string } | null;
}

export const SettingsPage: React.FC = () => {
  const { setSettings } = useSettingsStore();

  const [form, setForm] = useState<StoreSettings | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add Employee Modal
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [newEmp, setNewEmp] = useState({
    employeeCode: '',
    name: '',
    email: '',
    phone: '',
    role: 'CASHIER' as Role,
    pin: '',
  });

  // Reset PIN Modal
  const [pinEmp, setPinEmp] = useState<Employee | null>(null);
  const [pinValue, setPinValue] = useState('');

  const loadSettings = async () => {
    setLoading(true);
    try {
      const res = await api.get<{
        settings: StoreSettings;
        employees: Employee[];
        auditLogs: AuditLogRecord[];
      }>('/settings');
      setForm({
        ...res.settings,
        defaultTaxRate: Number(res.settings.defaultTaxRate),
      });
      setEmployees(res.employees);
      setAuditLogs(res.auditLogs);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to load settings.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    try {
      const updated = await api.put<StoreSettings>('/settings', {
        storeName: form.storeName,
        brandName: form.brandName,
        address: form.address,
        phone: form.phone,
        email: form.email,
        currencyCode: form.currencyCode,
        currencySymbol: form.currencySymbol,
        defaultTaxRate: Number(form.defaultTaxRate),
        taxInclusive: form.taxInclusive,
        receiptHeader: form.receiptHeader,
        receiptFooter: form.receiptFooter,
        allowNegativeStock: form.allowNegativeStock,
        language: form.language,
      });
      setSettings({ ...updated, defaultTaxRate: Number(updated.defaultTaxRate) });
      setFeedback({ type: 'success', text: 'Business settings saved.' });
      await loadSettings();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to update settings.',
      });
    }
  };

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/settings/employees', newEmp);
      setEmpModalOpen(false);
      setNewEmp({ employeeCode: '', name: '', email: '', phone: '', role: 'CASHIER', pin: '' });
      setFeedback({ type: 'success', text: 'Employee account created with hashed PIN.' });
      await loadSettings();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Could not create employee.',
      });
    }
  };

  const handleToggleEmployee = async (emp: Employee) => {
    try {
      await api.put(`/settings/employees/${emp.id}`, { isActive: !emp.isActive });
      await loadSettings();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to update employee status.',
      });
    }
  };

  const handleResetEmpPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinEmp) return;
    try {
      await api.put(`/settings/employees/${pinEmp.id}`, { newPin: pinValue });
      setPinEmp(null);
      setPinValue('');
      setFeedback({ type: 'success', text: `PIN updated for ${pinEmp.name}.` });
      await loadSettings();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to update PIN.',
      });
    }
  };

  const handleResetDemo = async () => {
    if (
      !window.confirm(
        'Restore all products, customers, suppliers, employees, and sample transactions back to the default Nexo7 Smart Retail Store dataset?'
      )
    ) {
      return;
    }
    try {
      await api.post('/settings/demo-reset');
      await cacheCatalogAndCustomers();
      setFeedback({
        type: 'success',
        text: 'Default store data restored cleanly.',
      });
      await loadSettings();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Restore failed.',
      });
    }
  };

  if (loading && !form) {
    return <div className="p-8 text-center text-xs text-slate-400">Loading settings...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Store Settings & Administration</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure ZAR currency, VAT, receipt layout, localization, staff PINs, and store data
          </p>
        </div>
        <button
          type="button"
          onClick={handleResetDemo}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RotateCcw className="h-4 w-4" /> Restore Default Data
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-medium border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-700 border-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Business, Tax, Receipt & Localization Form */}
      {form && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-xl bg-white border border-slate-200 p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Store className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Store Profile, Tax, Currency & Localization
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Store Name</label>
              <input
                type="text"
                value={form.storeName}
                onChange={(e) => setForm({ ...form, storeName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Phone</label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Store Address</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Default Language
              </label>
              <select
                value={form.language}
                onChange={(e) => setForm({ ...form, language: e.target.value as LanguageCode })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              >
                {(Object.keys(LANGUAGE_LABELS) as LanguageCode[]).map((code) => (
                  <option key={code} value={code}>
                    {LANGUAGE_LABELS[code]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Currency Code</label>
              <input
                type="text"
                value={form.currencyCode}
                onChange={(e) => setForm({ ...form, currencyCode: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Currency Symbol</label>
              <input
                type="text"
                value={form.currencySymbol}
                onChange={(e) => setForm({ ...form, currencySymbol: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Default VAT (%)</label>
              <input
                type="number"
                step="0.5"
                value={form.defaultTaxRate}
                onChange={(e) => setForm({ ...form, defaultTaxRate: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Receipt Header</label>
              <input
                type="text"
                value={form.receiptHeader}
                onChange={(e) => setForm({ ...form, receiptHeader: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Receipt Footer</label>
              <input
                type="text"
                value={form.receiptFooter}
                onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="flex flex-col justify-center gap-2 pt-2">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.taxInclusive}
                  onChange={(e) => setForm({ ...form, taxInclusive: e.target.checked })}
                />
                <span>Prices include VAT (Tax Inclusive)</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.allowNegativeStock}
                  onChange={(e) => setForm({ ...form, allowNegativeStock: e.target.checked })}
                />
                <span>Allow Negative Stock During Sales</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Save className="h-4 w-4" /> Save Configuration
            </button>
          </div>
        </form>
      )}

      {/* Employee & PIN Management */}
      <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Employee Management & Role Permissions
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setEmpModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <UserPlus className="h-3.5 w-3.5" /> Add Employee
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="px-3 py-2.5">Code</th>
                <th className="px-3 py-2.5">Name</th>
                <th className="px-3 py-2.5">Role</th>
                <th className="px-3 py-2.5">Permissions</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">PIN / Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.map((emp) => (
                <tr key={emp.id}>
                  <td className="px-3 py-2.5 font-mono font-bold">{emp.employeeCode}</td>
                  <td className="px-3 py-2.5 font-semibold text-slate-900">{emp.name}</td>
                  <td className="px-3 py-2.5">
                    <span className="rounded-full bg-blue-50 text-blue-700 px-2.5 py-0.5 text-[10px] font-bold">
                      {emp.role}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-slate-500">
                    {emp.role === 'ADMIN'
                      ? 'Full System Access, Settings, Employees, Dashboard'
                      : emp.role === 'MANAGER'
                        ? 'Sales, Products, Inventory, Customers, Suppliers, Reports'
                        : 'POS Billing, Customer Selection, Payments, Receipts, Own Sales'}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        emp.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {emp.isActive ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right space-x-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPinEmp(emp);
                        setPinValue('');
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <KeyRound className="h-3 w-3 inline mr-1" /> Reset PIN
                    </button>
                    {emp.employeeCode !== 'EMP001' && (
                      <button
                        type="button"
                        onClick={() => handleToggleEmployee(emp)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {emp.isActive ? 'Disable' : 'Enable'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Security Audit Logs */}
      <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-sm">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3 mb-3">
          <FileCheck2 className="h-4 w-4 text-blue-600" />
          <h2 className="text-sm font-bold text-slate-900">Recent Security & Operations Audit Log</h2>
        </div>
        <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto text-xs">
          {auditLogs.map((log) => (
            <div key={log.id} className="py-2 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <span className="font-mono font-bold text-slate-800">{log.action}</span>{' '}
                <span className="text-slate-500">
                  on {log.entity} {log.employee ? `by ${log.employee.name}` : ''}
                </span>
                {log.details && (
                  <div className="text-[11px] text-slate-400 truncate">{log.details}</div>
                )}
              </div>
              <span className="text-[11px] text-slate-400 shrink-0">
                {new Date(log.createdAt).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Add Employee Modal */}
      <Modal
        open={empModalOpen}
        onClose={() => setEmpModalOpen(false)}
        title="Add Employee Account"
        subtitle="PINs are securely hashed with bcrypt on the server."
      >
        <form onSubmit={handleCreateEmployee} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Employee Code
              </label>
              <input
                type="text"
                required
                placeholder="EMP004"
                value={newEmp.employeeCode}
                onChange={(e) => setNewEmp({ ...newEmp, employeeCode: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Role</label>
              <select
                value={newEmp.role}
                onChange={(e) => setNewEmp({ ...newEmp, role: e.target.value as Role })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="CASHIER">Cashier</option>
                <option value="MANAGER">Manager</option>
                <option value="ADMIN">Admin</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
            <input
              type="text"
              required
              value={newEmp.name}
              onChange={(e) => setNewEmp({ ...newEmp, name: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              PIN (4 or 6 digits)
            </label>
            <input
              type="password"
              inputMode="numeric"
              required
              maxLength={6}
              value={newEmp.pin}
              onChange={(e) =>
                setNewEmp({ ...newEmp, pin: e.target.value.replace(/\D/g, '').slice(0, 6) })
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEmpModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Create Employee
            </button>
          </div>
        </form>
      </Modal>

      {/* Reset Employee PIN Modal */}
      <Modal
        open={Boolean(pinEmp)}
        onClose={() => setPinEmp(null)}
        title={`Reset PIN: ${pinEmp?.name || ''}`}
      >
        <form onSubmit={handleResetEmpPin} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              New 4 or 6 digit PIN
            </label>
            <input
              type="password"
              inputMode="numeric"
              required
              maxLength={6}
              value={pinValue}
              onChange={(e) => setPinValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPinEmp(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Update PIN
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
