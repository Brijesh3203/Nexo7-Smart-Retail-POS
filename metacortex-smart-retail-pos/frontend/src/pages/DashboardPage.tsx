import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  TrendingUp,
  Receipt,
  Package,
  Users,
  AlertTriangle,
  Banknote,
  Calendar,
  ArrowRight,
} from 'lucide-react';
import { api } from '../services/api';
import { useSettingsStore } from '../store/settingsStore';
import { t } from '../i18n/translations';
import { HorizontalBreakdown, SimpleBarChart } from '../components/Charts';

interface DashboardData {
  summary: {
    todaysSales: number;
    todaysProfit: number;
    totalTransactions: number;
    rangeSales: number;
    rangeProfit: number;
    totalProducts: number;
    totalCustomers: number;
    lowStockProducts: number;
  };
  charts: {
    dailySales: { date: string; sales: number; profit: number; count: number }[];
    weeklySales: { week: string; sales: number; count: number }[];
    monthlyRevenue: { month: string; revenue: number; count: number }[];
    topSellingProducts: { productId: string; name: string; sku: string; qtySold: number; revenue: number }[];
    paymentMethodBreakdown: { method: string; amount: number; count: number }[];
  };
  lists: {
    recentTransactions: {
      id: string;
      receiptNumber: string;
      totalAmount: number;
      paymentMethod: string;
      status: string;
      createdAt: string;
      cashier?: { name: string };
      customer?: { name: string } | null;
    }[];
    lowStockAlerts: {
      id: string;
      name: string;
      sku: string;
      currentStock: number;
      minStock: number;
      unit: string;
    }[];
    bestSellingProducts: { productId: string; name: string; sku: string; qtySold: number; revenue: number }[];
    recentInventoryActivity: {
      id: string;
      type: string;
      quantityChange: number;
      newStock: number;
      reason?: string;
      createdAt: string;
      product: { name: string; sku: string };
    }[];
  };
}

const PAYMENT_COLORS: Record<string, string> = {
  CASH: '#16A34A',
  CARD_SIMULATED: '#2563EB',
  UPI_SIMULATED: '#4F46E5',
  CUSTOMER_CREDIT: '#D97706',
};

const PAYMENT_LABELS: Record<string, string> = {
  CASH: 'Cash',
  CARD_SIMULATED: 'Card (POS Terminal)',
  UPI_SIMULATED: 'UPI / Instant EFT',
  CUSTOMER_CREDIT: 'Customer Credit',
};

export const DashboardPage: React.FC = () => {
  const { formatMoney, language } = useSettingsStore();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const todayStr = new Date().toISOString().slice(0, 10);
  const thirtyAgo = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [startDate, setStartDate] = useState(thirtyAgo);
  const [endDate, setEndDate] = useState(todayStr);

  const loadDashboard = async (sDate: string, eDate: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<DashboardData>(
        `/dashboard?startDate=${encodeURIComponent(sDate)}&endDate=${encodeURIComponent(eDate)}`
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard(startDate, endDate);
  }, [startDate, endDate]);

  const setPreset = (days: number) => {
    const end = new Date().toISOString().slice(0, 10);
    const start = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    setStartDate(start);
    setEndDate(end);
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center h-64 text-sm text-slate-500">
        Loading Nexo7 retail analytics...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">
        {error}
      </div>
    );
  }

  const s = data?.summary;

  return (
    <div className="space-y-6">
      {/* Header & Date Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Executive Retail Dashboard</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Live store performance, profit estimation, and stock health
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-xl p-2 shadow-sm">
          <Calendar className="h-4 w-4 text-slate-400 ml-1" />
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="text-xs border border-slate-200 rounded-lg px-2 py-1 text-slate-700"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="text-xs border border-slate-200 rounded-lg px-2 py-1 text-slate-700"
          />
          <div className="flex items-center gap-1 pl-1 border-l border-slate-200">
            {[
              { label: 'Today', days: 0 },
              { label: '7D', days: 6 },
              { label: '30D', days: 29 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setPreset(p.days)}
                className="rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 6 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t(language, 'todaysSales')}</span>
            <Banknote className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-2 text-lg font-bold text-slate-900">
            {formatMoney(s?.todaysSales)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Range: {formatMoney(s?.rangeSales)}
          </div>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t(language, 'todaysProfit')}</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-lg font-bold text-emerald-600">
            {formatMoney(s?.todaysProfit)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Range: {formatMoney(s?.rangeProfit)}
          </div>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t(language, 'totalTransactions')}</span>
            <Receipt className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-2 text-lg font-bold text-slate-900">
            {s?.totalTransactions ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Completed in selected range</div>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t(language, 'totalProducts')}</span>
            <Package className="h-4 w-4 text-slate-600" />
          </div>
          <div className="mt-2 text-lg font-bold text-slate-900">{s?.totalProducts ?? 0}</div>
          <div className="mt-1 text-[11px] text-slate-500">Active catalog SKUs</div>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t(language, 'totalCustomers')}</span>
            <Users className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-2 text-lg font-bold text-slate-900">{s?.totalCustomers ?? 0}</div>
          <div className="mt-1 text-[11px] text-slate-500">Registered accounts</div>
        </div>

        <div
          className={`rounded-xl border p-4 shadow-sm ${
            (s?.lowStockProducts ?? 0) > 0
              ? 'bg-red-50/70 border-red-200'
              : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-600">
            <span>{t(language, 'lowStockProducts')}</span>
            <AlertTriangle
              className={`h-4 w-4 ${
                (s?.lowStockProducts ?? 0) > 0 ? 'text-red-600' : 'text-slate-400'
              }`}
            />
          </div>
          <div
            className={`mt-2 text-lg font-bold ${
              (s?.lowStockProducts ?? 0) > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {s?.lowStockProducts ?? 0}
          </div>
          <Link
            to="/inventory?tab=low-stock"
            className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 hover:underline"
          >
            View alerts <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </div>

      {/* Charts Row 1: Daily, Weekly, Monthly */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Daily Sales</h2>
          <p className="text-xs text-slate-500">Revenue per day in selected period</p>
          <SimpleBarChart
            data={(data?.charts.dailySales ?? []).map((d) => ({
              label: d.date.slice(5),
              value: d.sales,
            }))}
            color="#2563EB"
            formatValue={(v) => formatMoney(v)}
          />
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Weekly Sales</h2>
          <p className="text-xs text-slate-500">Aggregated weekly turnover</p>
          <SimpleBarChart
            data={(data?.charts.weeklySales ?? []).map((w) => ({
              label: `Wk ${w.week.slice(5)}`,
              value: w.sales,
            }))}
            color="#16A34A"
            formatValue={(v) => formatMoney(v)}
          />
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Monthly Revenue</h2>
          <p className="text-xs text-slate-500">Month-over-month sales totals</p>
          <SimpleBarChart
            data={(data?.charts.monthlyRevenue ?? []).map((m) => ({
              label: m.month,
              value: m.revenue,
            }))}
            color="#0F172A"
            formatValue={(v) => formatMoney(v)}
          />
        </div>
      </div>

      {/* Charts Row 2: Top Selling & Payment Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Top-Selling Products</h2>
          <HorizontalBreakdown
            items={(data?.charts.topSellingProducts ?? []).map((p) => ({
              label: `${p.name} (${p.qtySold} sold)`,
              value: p.revenue,
              formattedValue: formatMoney(p.revenue),
              color: '#2563EB',
            }))}
          />
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Payment Method Breakdown</h2>
          <HorizontalBreakdown
            items={(data?.charts.paymentMethodBreakdown ?? []).map((pm) => ({
              label: PAYMENT_LABELS[pm.method] || pm.method,
              value: pm.amount,
              formattedValue: formatMoney(pm.amount),
              countText: `${pm.count} tx`,
              color: PAYMENT_COLORS[pm.method] || '#64748B',
            }))}
          />
        </div>
      </div>

      {/* Bottom Operational Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Recent Transactions */}
        <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900">Recent Transactions</h2>
            <Link to="/transactions" className="text-xs font-semibold text-blue-600 hover:underline">
              View all
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.lists.recentTransactions ?? []).map((tx) => (
              <div key={tx.id} className="py-2.5 flex items-center justify-between text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 truncate">{tx.receiptNumber}</div>
                  <div className="text-slate-500 truncate">
                    {tx.customer?.name || 'Walk-in'} · {tx.cashier?.name}
                  </div>
                </div>
                <div className="text-right shrink-0 ml-2">
                  <div className="font-bold text-slate-900">{formatMoney(tx.totalAmount)}</div>
                  <span
                    className={`text-[10px] font-semibold ${
                      tx.status === 'COMPLETED' ? 'text-emerald-600' : 'text-red-600'
                    }`}
                  >
                    {tx.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Low Stock Alerts */}
        <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900">Low-Stock Alerts</h2>
            <Link
              to="/inventory?tab=low-stock"
              className="text-xs font-semibold text-red-600 hover:underline"
            >
              Restock
            </Link>
          </div>
          {(data?.lists.lowStockAlerts ?? []).length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">All products above minimum stock.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {(data?.lists.lowStockAlerts ?? []).map((item) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{item.name}</div>
                    <div className="text-slate-500">{item.sku} · Min: {item.minStock}</div>
                  </div>
                  <span className="rounded-full bg-red-100 text-red-700 font-bold px-2.5 py-0.5 text-xs shrink-0">
                    {item.currentStock} {item.unit}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Inventory Activity */}
        <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900">Recent Inventory Activity</h2>
            <Link
              to="/inventory?tab=movements"
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              History
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.lists.recentInventoryActivity ?? []).map((mv) => (
              <div key={mv.id} className="py-2.5 flex items-center justify-between text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 truncate">{mv.product.name}</div>
                  <div className="text-slate-500 truncate">{mv.reason || mv.type}</div>
                </div>
                <span
                  className={`font-mono font-bold shrink-0 ml-2 ${
                    mv.quantityChange >= 0 ? 'text-emerald-600' : 'text-red-600'
                  }`}
                >
                  {mv.quantityChange >= 0 ? `+${mv.quantityChange}` : mv.quantityChange}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
