import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Delete, KeyRound, ShieldCheck, UserCheck, AlertCircle, CheckCircle2 } from 'lucide-react';
import { api, ApiError } from '../services/api';
import { useAuthStore } from '../store/authStore';
import { DemoAccountGuide, Employee } from '../types';
import { Modal } from '../components/Modal';

interface DemoAccountsResponse {
  demoMode: boolean;
  storeName: string;
  brandName: string;
  employees: Employee[];
  demoCredentialsGuide: DemoAccountGuide[];
}

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { setAuth, user } = useAuthStore();

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [guide, setGuide] = useState<DemoAccountGuide[]>([]);
  const [storeName, setStoreName] = useState('NEXO7 SMART RETAIL STORE');
  const [selectedCode, setSelectedCode] = useState('EMP001');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Forgot PIN modal state (for Admin)
  const [forgotOpen, setForgotOpen] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPin, setNewPin] = useState('');
  const [forgotMsg, setForgotMsg] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (user) {
      navigate(user.role === 'ADMIN' ? '/dashboard' : '/pos', { replace: true });
    }
  }, [user, navigate]);

  useEffect(() => {
    api
      .get<DemoAccountsResponse>('/auth/demo-accounts')
      .then((res) => {
        setEmployees(res.employees);
        setGuide(res.demoCredentialsGuide);
        setStoreName(res.storeName);
        if (res.employees.length > 0) {
          setSelectedCode(res.employees[0].employeeCode);
        }
      })
      .catch(() => {
        // Fallback guide if backend is booting or offline
        setEmployees([
          { id: '1', employeeCode: 'EMP001', name: 'Thabo Mokoena', role: 'ADMIN' },
          { id: '2', employeeCode: 'EMP002', name: 'Nomsa Dlamini', role: 'MANAGER' },
          { id: '3', employeeCode: 'EMP003', name: 'Sipho Ndlovu', role: 'CASHIER' },
        ]);
        setGuide([
          { employeeCode: 'EMP001', role: 'ADMIN', pin: '1234', label: 'Admin (4-digit PIN)' },
          { employeeCode: 'EMP002', role: 'MANAGER', pin: '5678', label: 'Manager (4-digit PIN)' },
          { employeeCode: 'EMP003', role: 'CASHIER', pin: '123456', label: 'Cashier (6-digit PIN)' },
        ]);
      });
  }, []);

  const handleDigit = (digit: string) => {
    setError(null);
    if (pin.length < 6) {
      setPin((prev) => prev + digit);
    }
  };

  const handleBackspace = () => {
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (pin.length !== 4 && pin.length !== 6) {
      setError('Please enter a 4-digit or 6-digit PIN.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.post<{ token: string; user: Employee }>('/auth/login', {
        employeeCode: selectedCode,
        pin,
      });
      setAuth(res.token, res.user);
      navigate(res.user.role === 'ADMIN' ? '/dashboard' : '/pos', { replace: true });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Login failed.';
      setError(msg);
      setPin('');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickFill = (item: DemoAccountGuide) => {
    setSelectedCode(item.employeeCode);
    setPin(item.pin);
    setError(null);
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotMsg(null);
    try {
      await api.post('/auth/forgot-pin', {
        employeeCode: 'EMP001',
        recoveryCode,
        newPin,
      });
      setForgotMsg({
        type: 'success',
        text: 'Admin PIN reset successfully. You can now log in with your new PIN.',
      });
      setRecoveryCode('');
      setNewPin('');
    } catch (err) {
      setForgotMsg({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to reset PIN.',
      });
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-12 bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
        {/* Left: Brand & Demo Credentials Panel */}
        <div className="md:col-span-5 bg-slate-900 text-white p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3">
              <img src="/logo.svg" alt="Nexo7 Smart Retail POS" className="h-11 w-11" />
              <div>
                <h1 className="font-bold text-lg leading-tight">Nexo7 Smart Retail POS</h1>
                <p className="text-xs text-slate-400">{storeName}</p>
              </div>
            </div>

            <p className="mt-5 text-sm text-slate-300 leading-relaxed">
              Offline-first retail POS, inventory control, customer credit, and multi-role operations
              configured for South African retail (ZAR).
            </p>

            {/* Quick Staff Access */}
            <div className="mt-6">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                Quick Staff Access (Click to Prefill)
              </h2>
              <div className="space-y-2.5">
                {guide.map((g) => (
                  <button
                    key={g.employeeCode}
                    type="button"
                    onClick={() => handleQuickFill(g)}
                    className={`w-full text-left rounded-xl p-3 border transition-colors ${
                      selectedCode === g.employeeCode
                        ? 'bg-blue-600/20 border-blue-500'
                        : 'bg-slate-800/70 border-slate-700 hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">{g.label}</span>
                      <span className="rounded bg-slate-700 px-2 py-0.5 font-mono text-xs text-blue-300">
                        PIN: {g.pin}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      Employee ID: {g.employeeCode}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-800 text-[11px] text-slate-400">
            Admin PIN Recovery Code: <span className="font-mono text-slate-200">NEXO7-ADMIN-2026</span>
          </div>
        </div>

        {/* Right: Touch-Optimized PIN Pad */}
        <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-center">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Employee PIN Sign In</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Select your profile and enter your 4-digit or 6-digit PIN
              </p>
            </div>
            <ShieldCheck className="h-6 w-6 text-blue-600" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Employee Selector */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Select Staff Member
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {employees.map((emp) => (
                  <button
                    key={emp.employeeCode}
                    type="button"
                    onClick={() => {
                      setSelectedCode(emp.employeeCode);
                      setError(null);
                    }}
                    className={`rounded-xl border p-2.5 text-left transition-all ${
                      selectedCode === emp.employeeCode
                        ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                      <span className="text-xs font-bold text-slate-900 truncate">{emp.name}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {emp.role} · {emp.employeeCode}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* PIN Display & Keyboard Input */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                PIN (4 or 6 digits)
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                  setPin(val);
                  setError(null);
                }}
                placeholder="•••• or ••••••"
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-center text-2xl tracking-[0.5em] font-mono focus:border-blue-600 focus:ring-2 focus:ring-blue-100 focus:outline-none"
              />
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2.5 text-xs font-medium text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Touch Keypad */}
            <div className="grid grid-cols-3 gap-2.5">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => handleDigit(digit)}
                  className="h-12 rounded-xl border border-slate-200 bg-slate-50 text-lg font-semibold text-slate-800 hover:bg-slate-100 active:bg-slate-200 transition-colors"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPin('')}
                className="h-12 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => handleDigit('0')}
                className="h-12 rounded-xl border border-slate-200 bg-slate-50 text-lg font-semibold text-slate-800 hover:bg-slate-100 active:bg-slate-200"
              >
                0
              </button>
              <button
                type="button"
                onClick={handleBackspace}
                className="h-12 rounded-xl border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-100"
                aria-label="Backspace"
              >
                <Delete className="h-5 w-5" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  setForgotMsg(null);
                  setForgotOpen(true);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>Forgot Admin PIN?</span>
              </button>

              <button
                type="submit"
                disabled={loading || (pin.length !== 4 && pin.length !== 6)}
                className="flex-1 max-w-[220px] rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {loading ? 'Signing in...' : 'Sign In to POS'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Admin Forgot PIN Modal */}
      <Modal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title="Authorized Admin PIN Reset"
        subtitle="Only active Administrators (EMP001) can reset their PIN using the recovery code."
      >
        <form onSubmit={handleForgotSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Admin Recovery Code
            </label>
            <input
              type="text"
              required
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
              placeholder="e.g. NEXO7-ADMIN-2026"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              New 4-digit or 6-digit PIN
            </label>
            <input
              type="password"
              inputMode="numeric"
              required
              maxLength={6}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Enter new 4 or 6 digit PIN"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
            />
          </div>
          {forgotMsg && (
            <div
              className={`flex items-center gap-2 rounded-lg p-3 text-xs font-medium ${
                forgotMsg.type === 'success'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-red-50 text-red-700 border border-red-200'
              }`}
            >
              {forgotMsg.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{forgotMsg.text}</span>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setForgotOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Reset Admin PIN
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
