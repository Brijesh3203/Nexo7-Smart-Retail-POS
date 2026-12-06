import React, { useEffect, useState } from 'react';
import { Plus, Search, Edit2, Wallet, History } from 'lucide-react';
import { api, ApiError } from '../services/api';
import { Customer, CustomerType, Transaction } from '../types';
import { useSettingsStore } from '../store/settingsStore';
import { useAuthStore } from '../store/authStore';
import { Modal } from '../components/Modal';

interface CustomerDetail extends Customer {
  transactions: Transaction[];
  payments: {
    id: string;
    amount: number;
    paymentMethod: string;
    reference?: string;
    createdAt: string;
    recordedBy?: { name: string };
  }[];
}

export const CustomersPage: React.FC = () => {
  const { formatMoney } = useSettingsStore();
  const { user } = useAuthStore();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add/Edit Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [formState, setFormState] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    customerType: 'REGULAR' as CustomerType,
    creditLimit: '500',
  });

  // Payment Modal
  const [payCustomer, setPayCustomer] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'CASH' | 'CARD_SIMULATED' | 'UPI_SIMULATED'>('CASH');

  // Detail History Modal
  const [detail, setDetail] = useState<CustomerDetail | null>(null);

  const loadCustomers = async () => {
    setLoading(true);
    try {
      const data = await api.get<Customer[]>('/customers');
      setCustomers(data);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to load customers.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, []);

  const openAdd = () => {
    setEditing(null);
    setFormState({
      name: '',
      phone: '',
      email: '',
      address: '',
      customerType: 'REGULAR',
      creditLimit: '500',
    });
    setFormOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setFormState({
      name: c.name,
      phone: c.phone,
      email: c.email || '',
      address: c.address || '',
      customerType: c.customerType,
      creditLimit: String(c.creditLimit),
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = { ...formState, creditLimit: Number(formState.creditLimit || 0) };
      if (editing) {
        await api.put(`/customers/${editing.id}`, payload);
        setFeedback({ type: 'success', text: `Updated ${formState.name}.` });
      } else {
        await api.post('/customers', payload);
        setFeedback({ type: 'success', text: `Registered customer ${formState.name}.` });
      }
      setFormOpen(false);
      await loadCustomers();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Could not save customer.',
      });
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payCustomer) return;
    try {
      await api.post(`/customers/${payCustomer.id}/payments`, {
        amount: Number(payAmount),
        paymentMethod: payMethod,
      });
      setPayCustomer(null);
      setFeedback({ type: 'success', text: `Payment recorded for ${payCustomer.name}.` });
      await loadCustomers();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to record payment.',
      });
    }
  };

  const openHistory = async (id: string) => {
    try {
      const res = await api.get<CustomerDetail>(`/customers/${id}`);
      setDetail(res);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to load customer history.',
      });
    }
  };

  const filtered = customers.filter(
    (c) =>
      !search ||
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.phone.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Customer & Credit Management</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track customer purchases, credit limits, and outstanding account payments
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 shadow-sm"
        >
          <Plus className="h-4 w-4" /> Add Customer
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

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200">
          <div className="relative max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customers by name or phone..."
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3 text-right">Credit Limit</th>
                <th className="px-4 py-3 text-right">Outstanding</th>
                <th className="px-4 py-3 text-right">Total Purchases</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Loading customers...
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{c.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.phone} {c.address ? `· ${c.address}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
                        {c.customerType}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-slate-600">
                      {formatMoney(c.creditLimit)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`font-bold ${
                          Number(c.outstandingBalance) > 0 ? 'text-red-600' : 'text-emerald-600'
                        }`}
                      >
                        {formatMoney(c.outstandingBalance)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-900">
                      {formatMoney(c.totalPurchases)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        {Number(c.outstandingBalance) > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayCustomer(c);
                              setPayAmount(String(c.outstandingBalance));
                            }}
                            className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                          >
                            <Wallet className="h-3 w-3 inline mr-1" />
                            Pay Credit
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openHistory(c.id)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <History className="h-3 w-3 inline mr-1" />
                          History
                        </button>
                        {(user?.role === 'ADMIN' || user?.role === 'MANAGER') && (
                          <button
                            type="button"
                            onClick={() => openEdit(c)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Customer Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit Customer' : 'Add Customer'}
      >
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Name</label>
            <input
              type="text"
              required
              value={formState.name}
              onChange={(e) => setFormState({ ...formState, name: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
              <input
                type="text"
                required
                value={formState.phone}
                onChange={(e) => setFormState({ ...formState, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={formState.email}
                onChange={(e) => setFormState({ ...formState, email: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Customer Type
              </label>
              <select
                value={formState.customerType}
                onChange={(e) =>
                  setFormState({ ...formState, customerType: e.target.value as CustomerType })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="REGULAR">Regular</option>
                <option value="CREDIT">Credit</option>
                <option value="WHOLESALE">Wholesale</option>
                <option value="WALK_IN">Walk-in</option>
              </select>
            </div>
            {(user?.role === 'ADMIN' || user?.role === 'MANAGER') && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Credit Limit (ZAR)
                </label>
                <input
                  type="number"
                  min="0"
                  step="50"
                  value={formState.creditLimit}
                  onChange={(e) => setFormState({ ...formState, creditLimit: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
            <input
              type="text"
              value={formState.address}
              onChange={(e) => setFormState({ ...formState, address: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Save Customer
            </button>
          </div>
        </form>
      </Modal>

      {/* Record Credit Payment Modal */}
      <Modal
        open={Boolean(payCustomer)}
        onClose={() => setPayCustomer(null)}
        title={`Record Credit Payment: ${payCustomer?.name || ''}`}
        subtitle={`Outstanding Balance: ${formatMoney(payCustomer?.outstandingBalance)}`}
      >
        <form onSubmit={handleRecordPayment} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Payment Amount (ZAR)
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              max={Number(payCustomer?.outstandingBalance || 0)}
              required
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Payment Method
            </label>
            <select
              value={payMethod}
              onChange={(e) =>
                setPayMethod(e.target.value as 'CASH' | 'CARD_SIMULATED' | 'UPI_SIMULATED')
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="CASH">Cash</option>
              <option value="CARD_SIMULATED">Card (POS Terminal)</option>
              <option value="UPI_SIMULATED">UPI / Instant EFT</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPayCustomer(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Record Payment
            </button>
          </div>
        </form>
      </Modal>

      {/* Customer Purchase & Payment History Modal */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={`${detail?.name || ''} — Account History`}
        subtitle={`Outstanding: ${formatMoney(detail?.outstandingBalance)} · Total Purchases: ${formatMoney(
          detail?.totalPurchases
        )}`}
        maxWidthClass="max-w-2xl"
      >
        {detail && (
          <div className="space-y-4 text-xs">
            <div>
              <h4 className="font-bold text-slate-900 mb-2">
                Recent Purchases ({detail.transactions.length})
              </h4>
              {detail.transactions.length === 0 ? (
                <p className="text-slate-400">No purchase records yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {detail.transactions.slice(0, 10).map((tx) => (
                    <div key={tx.id} className="p-2.5 flex justify-between">
                      <div>
                        <span className="font-mono font-semibold">{tx.receiptNumber}</span> ·{' '}
                        {new Date(tx.createdAt).toLocaleDateString()} · {tx.paymentMethod}
                      </div>
                      <span className="font-bold">{formatMoney(tx.totalAmount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="font-bold text-slate-900 mb-2">
                Credit Repayments ({detail.payments.length})
              </h4>
              {detail.payments.length === 0 ? (
                <p className="text-slate-400">No credit repayments recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {detail.payments.map((p) => (
                    <div key={p.id} className="p-2.5 flex justify-between">
                      <div>
                        {new Date(p.createdAt).toLocaleString()} · {p.paymentMethod}
                      </div>
                      <span className="font-bold text-emerald-600">+{formatMoney(p.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
