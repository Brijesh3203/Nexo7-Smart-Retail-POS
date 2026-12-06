import React, { useEffect, useState } from 'react';
import { Download, Printer, Search, Calendar } from 'lucide-react';
import { api, ApiError } from '../services/api';
import { useSettingsStore } from '../store/settingsStore';

const REPORT_TYPES = [
  { id: 'daily_sales', label: 'Daily Sales' },
  { id: 'weekly_sales', label: 'Weekly Sales' },
  { id: 'monthly_sales', label: 'Monthly Sales' },
  { id: 'product_performance', label: 'Product Performance' },
  { id: 'category_performance', label: 'Category Performance' },
  { id: 'cashier_performance', label: 'Cashier Performance' },
  { id: 'payment_methods', label: 'Payment Methods' },
  { id: 'inventory_valuation', label: 'Inventory Valuation' },
  { id: 'low_stock', label: 'Low Stock' },
  { id: 'customer_credit', label: 'Customer Credit' },
];

const MONEY_COLS = new Set([
  'Subtotal',
  'Discount',
  'Tax',
  'Total Sales',
  'Est. Profit',
  'Revenue',
  'Est. Cost',
  'Total Revenue',
  'Avg Basket',
  'Total Amount',
  'Cost Price',
  'Sell Price',
  'Cost Valuation',
  'Retail Valuation',
  'Credit Limit',
  'Outstanding Balance',
  'Available Credit',
  'Total Purchases',
]);

export const ReportsPage: React.FC = () => {
  const { formatMoney } = useSettingsStore();

  const todayStr = new Date().toISOString().slice(0, 10);
  const thirtyAgo = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const [reportType, setReportType] = useState('daily_sales');
  const [startDate, setStartDate] = useState(thirtyAgo);
  const [endDate, setEndDate] = useState(todayStr);
  const [search, setSearch] = useState('');
  const [columns, setColumns] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, string | number>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        type: reportType,
        startDate,
        endDate,
        search,
      });
      const res = await api.get<{
        type: string;
        columns: string[];
        rows: Record<string, string | number>[];
      }>(`/reports?${params.toString()}`);
      setColumns(res.columns);
      setRows(res.rows);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, [reportType, startDate, endDate]);

  const handleExportCsv = async () => {
    try {
      const params = new URLSearchParams({
        type: reportType,
        startDate,
        endDate,
        search,
        format: 'csv',
      });
      const csvText = await api.get<string>(`/reports?${params.toString()}`);
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexo7-${reportType}-${todayStr}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to export CSV.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Reports & Business Analytics</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Filterable retail intelligence with CSV export and print support
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Printer className="h-4 w-4" /> Print Report
          </button>
        </div>
      </div>

      {/* Report Selector Tabs */}
      <div className="flex flex-wrap gap-1.5 no-print">
        {REPORT_TYPES.map((rt) => (
          <button
            key={rt.id}
            type="button"
            onClick={() => setReportType(rt.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              reportType === rt.id
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            {rt.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm flex flex-wrap items-center gap-3 no-print">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') loadReport();
            }}
            placeholder="Filter report rows and press Enter..."
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs"
          />
        </div>
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-slate-400" />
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
        </div>
        <button
          type="button"
          onClick={loadReport}
          className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
        >
          Apply
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Printable Report Table */}
      <div className="printable-report rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              {REPORT_TYPES.find((r) => r.id === reportType)?.label} Report
            </h2>
            <p className="text-[11px] text-slate-500">
              Period: {startDate} to {endDate} · {rows.length} row(s)
            </p>
          </div>
          <span className="text-[11px] font-semibold text-slate-500">
            Nexo7 Smart Retail POS
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                {columns.map((col) => (
                  <th
                    key={col}
                    className={`px-4 py-3 ${
                      MONEY_COLS.has(col) || col === 'Transactions' || col === 'Units Sold' || col === 'Stock'
                        ? 'text-right'
                        : ''
                    }`}
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={Math.max(1, columns.length)} className="px-4 py-8 text-center text-slate-400">
                    Generating report...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={Math.max(1, columns.length)} className="px-4 py-8 text-center text-slate-400">
                    No records match the selected filters.
                  </td>
                </tr>
              ) : (
                rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {columns.map((col) => {
                      const val = row[col];
                      const isMoney = MONEY_COLS.has(col);
                      const isNum =
                        isMoney || col === 'Transactions' || col === 'Units Sold' || col === 'Stock' || col === 'Min Stock';
                      return (
                        <td
                          key={col}
                          className={`px-4 py-2.5 ${isNum ? 'text-right font-mono' : ''} ${
                            isMoney ? 'font-semibold text-slate-900' : 'text-slate-700'
                          }`}
                        >
                          {isMoney ? formatMoney(val) : String(val ?? '—')}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
