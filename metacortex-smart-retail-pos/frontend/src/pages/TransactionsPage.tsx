import React, { useEffect, useState } from 'react';
import { Search, Eye, Printer, RotateCcw, WifiOff, RefreshCw } from 'lucide-react';
import { api, ApiError } from '../services/api';
import { offlineDb } from '../db/dexie';
import { PendingOfflineTransaction, Transaction } from '../types';
import { useSettingsStore } from '../store/settingsStore';
import { useAuthStore } from '../store/authStore';
import { Modal } from '../components/Modal';
import { Receipt80mm } from '../components/Receipt80mm';

export const TransactionsPage: React.FC = () => {
  const { formatMoney } = useSettingsStore();
  const { user } = useAuthStore();

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [offlineQueue, setOfflineQueue] = useState<PendingOfflineTransaction[]>([]);
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [refundTx, setRefundTx] = useState<Transaction | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [authorizerPin, setAuthorizerPin] = useState('');

  const loadTransactions = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);

      const [serverTxs, pending] = await Promise.all([
        api.get<Transaction[]>(`/transactions?${params.toString()}`).catch(async () => {
          return offlineDb.cachedTransactions.orderBy('createdAt').reverse().toArray();
        }),
        offlineDb.pendingTransactions
          .where('syncStatus')
          .anyOf(['PENDING', 'FAILED'])
          .toArray(),
      ]);

      setTransactions(serverTxs);
      setOfflineQueue(pending);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTransactions();
  }, [startDate, endDate]);

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTx) return;
    try {
      await api.post(`/transactions/${refundTx.id}/refund`, {
        reason: refundReason,
        action: 'REFUND',
        ...(user?.role === 'CASHIER' ? { authorizerPin } : {}),
      });
      setRefundTx(null);
      setRefundReason('');
      setAuthorizerPin('');
      setFeedback({ type: 'success', text: 'Refund processed and inventory restored.' });
      await loadTransactions();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Refund failed.',
      });
    }
  };

  const filtered = transactions.filter((tx) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      tx.receiptNumber.toLowerCase().includes(q) ||
      (tx.customer?.name && tx.customer.name.toLowerCase().includes(q)) ||
      (tx.cashier?.name && tx.cashier.name.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Sales & Transactions</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          {user?.role === 'CASHIER'
            ? 'Your processed sales history, receipts, and authorized refunds'
            : 'Complete store sales ledger, offline synced receipts, and refund controls'}
        </p>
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

      {/* Pending Offline Queue Banner */}
      {offlineQueue.length > 0 && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-900 mb-2">
            <WifiOff className="h-4 w-4" />
            <span>Pending Offline Sync Queue ({offlineQueue.length})</span>
          </div>
          <div className="space-y-1.5">
            {offlineQueue.map((q) => (
              <div
                key={q.localTransactionId}
                className="flex items-center justify-between text-xs bg-white/80 rounded-lg px-3 py-2 border border-amber-100"
              >
                <div>
                  <span className="font-mono font-bold">{q.receiptNumber}</span> ·{' '}
                  {new Date(q.createdAt).toLocaleString()} ·{' '}
                  <span className="text-amber-700 font-semibold">{q.syncStatus}</span>
                  {q.lastError && <span className="text-red-600 ml-2">({q.lastError})</span>}
                </div>
                <span className="font-bold">{formatMoney(q.totalAmount)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Receipt #, customer, or cashier..."
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs"
          />
        </div>
        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
        />
        <span className="text-xs text-slate-400">to</span>
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
        />
        <button
          type="button"
          onClick={loadTransactions}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* Table */}
      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
            <tr>
              <th className="px-4 py-3">Receipt #</th>
              <th className="px-4 py-3">Date & Time</th>
              <th className="px-4 py-3">Cashier</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Payment</th>
              <th className="px-4 py-3 text-right">Total</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  Loading transactions...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  No transactions found.
                </td>
              </tr>
            ) : (
              filtered.map((tx) => (
                <tr key={tx.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                    {tx.receiptNumber}
                    {tx.isOfflineSynced && (
                      <span className="ml-1.5 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-sans text-blue-700">
                        Offline Synced
                      </span>
                    )}
                    {tx.hasStockConflict && (
                      <span className="ml-1.5 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-sans text-red-700">
                        Conflict
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {new Date(tx.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{tx.cashier?.name || '—'}</td>
                  <td className="px-4 py-3 text-slate-700">
                    {tx.customer?.name || 'Walk-in Customer'}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{tx.paymentMethod.replace('_', ' ')}</td>
                  <td className="px-4 py-3 text-right font-bold text-slate-900">
                    {formatMoney(tx.totalAmount)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        tx.status === 'COMPLETED'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {tx.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setSelectedTx(tx)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Eye className="h-3.5 w-3.5 inline mr-1" />
                        <Printer className="h-3.5 w-3.5 inline" />
                      </button>
                      {tx.status === 'COMPLETED' && (
                        <button
                          type="button"
                          onClick={() => setRefundTx(tx)}
                          className="rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5 inline mr-1" />
                          Refund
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

      {/* Receipt & Details Modal */}
      <Modal
        open={Boolean(selectedTx)}
        onClose={() => setSelectedTx(null)}
        title={`Transaction ${selectedTx?.receiptNumber || ''}`}
        maxWidthClass="max-w-md"
      >
        {selectedTx && <Receipt80mm transaction={selectedTx} />}
      </Modal>

      {/* Refund Modal */}
      <Modal
        open={Boolean(refundTx)}
        onClose={() => setRefundTx(null)}
        title={`Refund Transaction ${refundTx?.receiptNumber || ''}`}
        subtitle={`Amount: ${formatMoney(refundTx?.totalAmount)} — Inventory will be restored automatically`}
      >
        <form onSubmit={handleRefundSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Refund Reason
            </label>
            <input
              type="text"
              required
              minLength={3}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="e.g. Damaged item or customer exchange"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          {user?.role === 'CASHIER' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Admin / Manager Authorization PIN
              </label>
              <input
                type="password"
                inputMode="numeric"
                required
                maxLength={6}
                value={authorizerPin}
                onChange={(e) => setAuthorizerPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Enter supervisor PIN"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRefundTx(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
            >
              Confirm Refund
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
