import React, { useEffect, useState } from 'react';
import { Plus, Search, Edit2, ShoppingBag, Wallet, FileText } from 'lucide-react';
import { api, ApiError } from '../services/api';
import { Product, Supplier } from '../types';
import { useSettingsStore } from '../store/settingsStore';
import { Modal } from '../components/Modal';

interface SupplierDetail extends Supplier {
  purchases: {
    id: string;
    referenceNumber: string;
    totalAmount: number;
    amountPaid: number;
    purchaseDate: string;
    items: { id: string; quantity: number; unitCost: number; product: { name: string } }[];
  }[];
  payments: {
    id: string;
    amount: number;
    paymentMethod: string;
    reference?: string;
    createdAt: string;
  }[];
}

export const SuppliersPage: React.FC = () => {
  const { formatMoney } = useSettingsStore();

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add/Edit Supplier Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [formState, setFormState] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    email: '',
    address: '',
  });

  // Record Purchase Order Modal
  const [purchaseSupplier, setPurchaseSupplier] = useState<Supplier | null>(null);
  const [poProductId, setPoProductId] = useState('');
  const [poQty, setPoQty] = useState('20');
  const [poUnitCost, setPoUnitCost] = useState('15.00');
  const [poAmountPaid, setPoAmountPaid] = useState('0');
  const [poNotes, setPoNotes] = useState('');

  // Record Payment Modal
  const [paySupplier, setPaySupplier] = useState<Supplier | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'CASH' | 'EFT_SIMULATED' | 'CARD_SIMULATED'>('CASH');

  // Detail Modal
  const [detail, setDetail] = useState<SupplierDetail | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [sups, prods] = await Promise.all([
        api.get<Supplier[]>('/suppliers'),
        api.get<Product[]>('/products'),
      ]);
      setSuppliers(sups);
      setProducts(prods);
      if (prods.length > 0 && !poProductId) {
        setPoProductId(prods[0].id);
        setPoUnitCost(String(prods[0].purchasePrice));
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to load suppliers.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await api.put(`/suppliers/${editing.id}`, formState);
        setFeedback({ type: 'success', text: `Updated ${formState.name}.` });
      } else {
        await api.post('/suppliers', formState);
        setFeedback({ type: 'success', text: `Added supplier ${formState.name}.` });
      }
      setFormOpen(false);
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to save supplier.',
      });
    }
  };

  const handleRecordPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchaseSupplier) return;
    try {
      await api.post(`/suppliers/${purchaseSupplier.id}/purchases`, {
        amountPaid: Number(poAmountPaid || 0),
        notes: poNotes || 'Stock purchase order',
        items: [
          {
            productId: poProductId,
            quantity: Number(poQty),
            unitCost: Number(poUnitCost),
          },
        ],
      });
      setPurchaseSupplier(null);
      setFeedback({
        type: 'success',
        text: `Purchase recorded & inventory updated for ${purchaseSupplier.name}.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to record purchase.',
      });
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paySupplier) return;
    try {
      await api.post(`/suppliers/${paySupplier.id}/payments`, {
        amount: Number(payAmount),
        paymentMethod: payMethod,
      });
      setPaySupplier(null);
      setFeedback({ type: 'success', text: `Supplier payment recorded.` });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Payment failed.',
      });
    }
  };

  const openDetail = async (id: string) => {
    try {
      const res = await api.get<SupplierDetail>(`/suppliers/${id}`);
      setDetail(res);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to load supplier history.',
      });
    }
  };

  const filtered = suppliers.filter(
    (s) =>
      !search ||
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.contactPerson.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Supplier Management</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage wholesale suppliers, purchase stock-in records, and payable balances
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setFormState({ name: '', contactPerson: '', phone: '', email: '', address: '' });
            setFormOpen(true);
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 shadow-sm"
        >
          <Plus className="h-4 w-4" /> Add Supplier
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
              placeholder="Search suppliers..."
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Supplier</th>
                <th className="px-4 py-3">Contact Person</th>
                <th className="px-4 py-3">Phone / Email</th>
                <th className="px-4 py-3 text-right">Outstanding Balance</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    Loading suppliers...
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{s.name}</div>
                      <div className="text-[11px] text-slate-400">{s.address || '—'}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{s.contactPerson}</td>
                    <td className="px-4 py-3 text-slate-600">
                      <div>{s.phone}</div>
                      <div className="text-[11px] text-slate-400">{s.email || '—'}</div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`font-bold ${
                          Number(s.outstandingBalance) > 0 ? 'text-red-600' : 'text-emerald-600'
                        }`}
                      >
                        {formatMoney(s.outstandingBalance)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setPurchaseSupplier(s);
                            setPoAmountPaid('0');
                          }}
                          className="rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          <ShoppingBag className="h-3 w-3 inline mr-1" />
                          Purchase
                        </button>
                        {Number(s.outstandingBalance) > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPaySupplier(s);
                              setPayAmount(String(s.outstandingBalance));
                            }}
                            className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                          >
                            <Wallet className="h-3 w-3 inline mr-1" />
                            Pay
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openDetail(s.id)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <FileText className="h-3 w-3 inline mr-1" />
                          Ledger
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(s);
                            setFormState({
                              name: s.name,
                              contactPerson: s.contactPerson,
                              phone: s.phone,
                              email: s.email || '',
                              address: s.address || '',
                            });
                            setFormOpen(true);
                          }}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Supplier Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit Supplier' : 'Add Supplier'}
      >
        <form onSubmit={handleSaveSupplier} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier Name</label>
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
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Contact Person
              </label>
              <input
                type="text"
                required
                value={formState.contactPerson}
                onChange={(e) => setFormState({ ...formState, contactPerson: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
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
              Save Supplier
            </button>
          </div>
        </form>
      </Modal>

      {/* Record Supplier Purchase Modal */}
      <Modal
        open={Boolean(purchaseSupplier)}
        onClose={() => setPurchaseSupplier(null)}
        title={`New Purchase Order: ${purchaseSupplier?.name || ''}`}
        subtitle="Adds received units directly to inventory"
      >
        <form onSubmit={handleRecordPurchase} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Product</label>
            <select
              value={poProductId}
              onChange={(e) => {
                setPoProductId(e.target.value);
                const found = products.find((p) => p.id === e.target.value);
                if (found) setPoUnitCost(String(found.purchasePrice));
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Quantity</label>
              <input
                type="number"
                min="1"
                required
                value={poQty}
                onChange={(e) => setPoQty(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Unit Cost (R)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={poUnitCost}
                onChange={(e) => setPoUnitCost(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Paid Now (R)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={poAmountPaid}
                onChange={(e) => setPoAmountPaid(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-xs flex justify-between">
            <span>Total Purchase Order:</span>
            <span className="font-bold">
              {formatMoney(Number(poQty || 0) * Number(poUnitCost || 0))}
            </span>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
            <input
              type="text"
              value={poNotes}
              onChange={(e) => setPoNotes(e.target.value)}
              placeholder="Invoice or delivery note reference"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPurchaseSupplier(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Receive Stock & Save PO
            </button>
          </div>
        </form>
      </Modal>

      {/* Supplier Payment Modal */}
      <Modal
        open={Boolean(paySupplier)}
        onClose={() => setPaySupplier(null)}
        title={`Pay Supplier: ${paySupplier?.name || ''}`}
        subtitle={`Outstanding Payable: ${formatMoney(paySupplier?.outstandingBalance)}`}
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
              max={Number(paySupplier?.outstandingBalance || 0)}
              required
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Method</label>
            <select
              value={payMethod}
              onChange={(e) =>
                setPayMethod(e.target.value as 'CASH' | 'EFT_SIMULATED' | 'CARD_SIMULATED')
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="CASH">Cash</option>
              <option value="EFT_SIMULATED">Bank EFT</option>
              <option value="CARD_SIMULATED">Card (POS Terminal)</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPaySupplier(null)}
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

      {/* Supplier Ledger Modal */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={`${detail?.name || ''} — Purchase & Payment Ledger`}
        subtitle={`Outstanding Balance: ${formatMoney(detail?.outstandingBalance)}`}
        maxWidthClass="max-w-2xl"
      >
        {detail && (
          <div className="space-y-4 text-xs">
            <div>
              <h4 className="font-bold text-slate-900 mb-2">
                Purchase History ({detail.purchases.length})
              </h4>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {detail.purchases.length === 0 ? (
                  <div className="p-4 text-slate-400">No purchase records yet.</div>
                ) : (
                  detail.purchases.map((p) => (
                    <div key={p.id} className="p-3 space-y-1">
                      <div className="flex justify-between font-semibold">
                        <span className="font-mono">{p.referenceNumber}</span>
                        <span>
                          Total: {formatMoney(p.totalAmount)} (Paid: {formatMoney(p.amountPaid)})
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {new Date(p.purchaseDate).toLocaleDateString()} ·{' '}
                        {p.items.map((i) => `${i.product.name} × ${i.quantity}`).join(', ')}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div>
              <h4 className="font-bold text-slate-900 mb-2">
                Supplier Payments ({detail.payments.length})
              </h4>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {detail.payments.length === 0 ? (
                  <div className="p-4 text-slate-400">No payments recorded yet.</div>
                ) : (
                  detail.payments.map((pay) => (
                    <div key={pay.id} className="p-2.5 flex justify-between">
                      <span>
                        {new Date(pay.createdAt).toLocaleString()} · {pay.paymentMethod}
                      </span>
                      <span className="font-bold text-emerald-600">{formatMoney(pay.amount)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
