import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  ArrowUpDown,
  AlertTriangle,
  PackageCheck,
  History,
  CheckCircle2,
} from 'lucide-react';
import { api, ApiError } from '../services/api';
import { Category, Product, SyncConflictRecord } from '../types';
import { useSettingsStore } from '../store/settingsStore';
import { useAuthStore } from '../store/authStore';
import { useNetworkStore } from '../store/networkStore';
import { Modal } from '../components/Modal';

interface InventoryMovementRecord {
  id: string;
  type: string;
  quantityChange: number;
  previousStock: number;
  newStock: number;
  referenceId?: string;
  reason?: string;
  createdAt: string;
  product: { name: string; sku: string; unit: string };
  employee?: { name: string };
}

interface ValuationResponse {
  summary: {
    totalSkus: number;
    totalUnits: number;
    totalCostValue: number;
    totalRetailValue: number;
    potentialProfit: number;
    lowStockCount: number;
    outOfStockCount: number;
  };
}

export const ProductsInventoryPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || 'products';
  const { formatMoney } = useSettingsStore();
  const { user } = useAuthStore();
  const { setCounts, pendingCount, failedCount } = useNetworkStore();

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [movements, setMovements] = useState<InventoryMovementRecord[]>([]);
  const [valuation, setValuation] = useState<ValuationResponse['summary'] | null>(null);
  const [conflicts, setConflicts] = useState<SyncConflictRecord[]>([]);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add/Edit Product modal
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [formState, setFormState] = useState({
    name: '',
    sku: '',
    barcode: '',
    categoryId: '',
    purchasePrice: '0',
    sellingPrice: '0',
    taxPercent: '15',
    currentStock: '0',
    minStock: '5',
    unit: 'pcs',
    imageUrl: '/products/grocery.svg',
  });

  // Stock Adjustment modal
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [adjustType, setAdjustType] = useState<'STOCK_IN' | 'STOCK_OUT' | 'ADJUSTMENT'>('STOCK_IN');
  const [adjustQty, setAdjustQty] = useState('10');
  const [adjustReason, setAdjustReason] = useState('');
  const [authorizeNeg, setAuthorizeNeg] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [prods, cats, mvs, val, confs] = await Promise.all([
        api.get<Product[]>('/products'),
        api.get<Category[]>('/categories'),
        api.get<InventoryMovementRecord[]>('/inventory/movements?limit=100'),
        api.get<ValuationResponse>('/inventory/valuation'),
        api.get<SyncConflictRecord[]>('/sync/conflicts').catch(() => [] as SyncConflictRecord[]),
      ]);
      setProducts(prods);
      setCategories(cats);
      setMovements(mvs);
      setValuation(val.summary);
      setConflicts(confs);
      const pendingConflicts = confs.filter((c) => c.status === 'PENDING_REVIEW').length;
      setCounts(pendingCount, failedCount, pendingConflicts);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to load inventory data.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreateProduct = () => {
    setEditingProduct(null);
    setFormState({
      name: '',
      sku: '',
      barcode: '',
      categoryId: categories[0]?.id || '',
      purchasePrice: '15.00',
      sellingPrice: '22.00',
      taxPercent: '15',
      currentStock: '20',
      minStock: '5',
      unit: 'pcs',
      imageUrl: '/products/grocery.svg',
    });
    setProductModalOpen(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct(p);
    setFormState({
      name: p.name,
      sku: p.sku,
      barcode: p.barcode || '',
      categoryId: p.categoryId,
      purchasePrice: String(p.purchasePrice),
      sellingPrice: String(p.sellingPrice),
      taxPercent: String(p.taxPercent),
      currentStock: String(p.currentStock),
      minStock: String(p.minStock),
      unit: p.unit,
      imageUrl: p.imageUrl || '/products/grocery.svg',
    });
    setProductModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const payload = {
        ...formState,
        barcode: formState.barcode || null,
        purchasePrice: Number(formState.purchasePrice),
        sellingPrice: Number(formState.sellingPrice),
        taxPercent: Number(formState.taxPercent),
        currentStock: Number(formState.currentStock),
        minStock: Number(formState.minStock),
      };
      if (editingProduct) {
        await api.put(`/products/${editingProduct.id}`, payload);
        setFeedback({ type: 'success', text: `Updated ${formState.name}.` });
      } else {
        await api.post('/products', payload);
        setFeedback({ type: 'success', text: `Added ${formState.name} to catalog.` });
      }
      setProductModalOpen(false);
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Could not save product.',
      });
    }
  };

  const handleDeleteProduct = async (p: Product) => {
    if (!window.confirm(`Delete or archive "${p.name}"?`)) return;
    try {
      await api.delete(`/products/${p.id}`);
      setFeedback({ type: 'success', text: `Removed "${p.name}".` });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to delete product.',
      });
    }
  };

  const openAdjustModal = (p: Product) => {
    setAdjustProduct(p);
    setAdjustType('STOCK_IN');
    setAdjustQty('10');
    setAdjustReason('Stock replenishment');
    setAuthorizeNeg(false);
    setAdjustModalOpen(true);
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustProduct) return;
    try {
      await api.post('/inventory/adjust', {
        productId: adjustProduct.id,
        type: adjustType,
        quantity: Number(adjustQty),
        reason: adjustReason,
        authorizeNegativeStock: authorizeNeg,
      });
      setAdjustModalOpen(false);
      setFeedback({ type: 'success', text: `Stock updated for ${adjustProduct.name}.` });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Stock adjustment failed.',
      });
    }
  };

  const handleResolveConflict = async (
    conflictId: string,
    resolution: 'RESOLVED_ACCEPT' | 'RESOLVED_RESTOCK' | 'DISMISSED',
    restockQty?: number
  ) => {
    try {
      await api.post(`/sync/conflicts/${conflictId}/resolve`, {
        status: resolution,
        restockQuantity: restockQty,
        notes: `Resolved by ${user?.name} via Inventory Review`,
      });
      setFeedback({ type: 'success', text: 'Offline stock conflict resolved.' });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to resolve conflict.',
      });
    }
  };

  const filteredProducts = products.filter((p) => {
    const matchesSearch =
      !search ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.sku.toLowerCase().includes(search.toLowerCase()) ||
      (p.barcode && p.barcode.includes(search));
    const matchesCat = !categoryFilter || p.categoryId === categoryFilter;
    const matchesLow = activeTab === 'low-stock' ? p.currentStock <= p.minStock : true;
    return matchesSearch && matchesCat && matchesLow;
  });

  const pendingConflictsCount = conflicts.filter((c) => c.status === 'PENDING_REVIEW').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Products & Inventory Control</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage retail catalog, stock movements, valuation, and offline sync conflicts
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateProduct}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 shadow-sm"
        >
          <Plus className="h-4 w-4" /> Add Product
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-medium border flex items-center justify-between ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-700 border-red-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="font-bold ml-4">
            ×
          </button>
        </div>
      )}

      {/* Valuation Summary Bar */}
      {valuation && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-sm">
            <div className="text-[11px] font-medium text-slate-500">Active SKUs / Units</div>
            <div className="mt-1 text-base font-bold text-slate-900">
              {valuation.totalSkus} SKUs · {valuation.totalUnits} units
            </div>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-sm">
            <div className="text-[11px] font-medium text-slate-500">Cost Valuation</div>
            <div className="mt-1 text-base font-bold text-slate-900">
              {formatMoney(valuation.totalCostValue)}
            </div>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-sm">
            <div className="text-[11px] font-medium text-slate-500">Retail Valuation</div>
            <div className="mt-1 text-base font-bold text-blue-600">
              {formatMoney(valuation.totalRetailValue)}
            </div>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-sm">
            <div className="text-[11px] font-medium text-slate-500">Est. Margin Value</div>
            <div className="mt-1 text-base font-bold text-emerald-600">
              {formatMoney(valuation.potentialProfit)}
            </div>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-sm">
            <div className="text-[11px] font-medium text-slate-500">Low Stock Items</div>
            <div className="mt-1 text-base font-bold text-red-600">
              {valuation.lowStockCount} alerts
            </div>
          </div>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          { id: 'products', label: `All Products (${products.length})`, icon: PackageCheck },
          { id: 'low-stock', label: `Low Stock Alerts`, icon: AlertTriangle },
          { id: 'movements', label: 'Stock Movements', icon: History },
          {
            id: 'conflicts',
            label: `Sync Conflicts${pendingConflictsCount > 0 ? ` (${pendingConflictsCount})` : ''}`,
            icon: AlertTriangle,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSearchParams({ tab: tab.id })}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Products / Low-Stock Table */}
      {(activeTab === 'products' || activeTab === 'low-stock') && (
        <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by product name, SKU, or barcode..."
                className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">SKU / Barcode</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3 text-right">Cost</th>
                  <th className="px-4 py-3 text-right">Selling</th>
                  <th className="px-4 py-3 text-right">Stock</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      Loading products...
                    </td>
                  </tr>
                ) : filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      No matching products found.
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((p) => {
                    const isLow = p.currentStock <= p.minStock;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <img
                              src={p.imageUrl || '/products/grocery.svg'}
                              alt={p.name}
                              className="h-8 w-8 rounded-lg border border-slate-200 bg-slate-50 shrink-0"
                            />
                            <div>
                              <div className="font-semibold text-slate-900">{p.name}</div>
                              <div className="text-[11px] text-slate-400">
                                VAT {Number(p.taxPercent)}% · {p.unit}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                          <div>{p.sku}</div>
                          <div className="text-slate-400">{p.barcode || '—'}</div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                            {p.category?.name}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-slate-600">
                          {formatMoney(p.purchasePrice)}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900">
                          {formatMoney(p.sellingPrice)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              p.currentStock <= 0
                                ? 'bg-red-100 text-red-700'
                                : isLow
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {p.currentStock} {p.unit}
                          </span>
                          <div className="text-[10px] text-slate-400 mt-0.5">Min {p.minStock}</div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openAdjustModal(p)}
                              className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-blue-600 hover:bg-blue-50"
                              title="Adjust Stock"
                            >
                              <ArrowUpDown className="h-3.5 w-3.5 inline mr-1" />
                              Stock
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditProduct(p)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                              title="Edit Product"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(p)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                              title="Delete Product"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Stock Movements Tab */}
      {activeTab === 'movements' && (
        <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Date & Time</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3 text-right">Change</th>
                <th className="px-4 py-3 text-right">New Stock</th>
                <th className="px-4 py-3">Staff / Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {movements.map((mv) => (
                <tr key={mv.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 text-slate-500">
                    {new Date(mv.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{mv.product.name}</div>
                    <div className="text-[11px] text-slate-400">{mv.product.sku}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                      {mv.type}
                    </span>
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono font-bold ${
                      mv.quantityChange >= 0 ? 'text-emerald-600' : 'text-red-600'
                    }`}
                  >
                    {mv.quantityChange >= 0 ? `+${mv.quantityChange}` : mv.quantityChange}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-slate-800">
                    {mv.newStock}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {mv.reason || '—'}{' '}
                    {mv.employee && <span className="text-slate-400">({mv.employee.name})</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Offline Sync Conflicts Review Tab */}
      {activeTab === 'conflicts' && (
        <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 bg-amber-50/50">
            <h2 className="text-sm font-semibold text-slate-900">
              Offline Stock Conflict Review Queue
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              When multiple offline POS terminals sell the same product simultaneously, conflicts are
              never silently overwritten. Administrators review and resolve them here.
            </p>
          </div>
          {conflicts.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto mb-2" />
              No offline inventory conflicts recorded.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {conflicts.map((c) => (
                <div
                  key={c.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        {c.product?.name || c.productId}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          c.status === 'PENDING_REVIEW'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {c.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      Offline Tx: <span className="font-mono">{c.localTransactionId}</span> ·
                      Requested Qty: <strong>{c.requestedQty}</strong> · Available at Sync:{' '}
                      <strong>{c.availableStockAtSync}</strong> · Resulting Stock:{' '}
                      <strong className="text-red-600">{c.resultingStock}</strong>
                    </p>
                    {c.resolutionNotes && (
                      <p className="text-[11px] text-slate-500">Notes: {c.resolutionNotes}</p>
                    )}
                  </div>

                  {c.status === 'PENDING_REVIEW' && user?.role === 'ADMIN' && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleResolveConflict(c.id, 'RESOLVED_ACCEPT')}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Accept Negative Variance
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleResolveConflict(
                            c.id,
                            'RESOLVED_RESTOCK',
                            Math.max(10, Math.abs(c.resultingStock) + 10)
                          )
                        }
                        className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        Restock & Reconcile
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Add/Edit Product Modal */}
      <Modal
        open={productModalOpen}
        onClose={() => setProductModalOpen(false)}
        title={editingProduct ? 'Edit Product' : 'Add New Product'}
      >
        <form onSubmit={handleSaveProduct} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Product Name</label>
              <input
                type="text"
                required
                value={formState.name}
                onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">SKU</label>
              <input
                type="text"
                required
                value={formState.sku}
                onChange={(e) => setFormState({ ...formState, sku: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Barcode</label>
              <input
                type="text"
                value={formState.barcode}
                onChange={(e) => setFormState({ ...formState, barcode: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
              <select
                required
                value={formState.categoryId}
                onChange={(e) => setFormState({ ...formState, categoryId: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Unit</label>
              <input
                type="text"
                required
                value={formState.unit}
                onChange={(e) => setFormState({ ...formState, unit: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Purchase Price (ZAR)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={formState.purchasePrice}
                onChange={(e) => setFormState({ ...formState, purchasePrice: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Selling Price (ZAR)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={formState.sellingPrice}
                onChange={(e) => setFormState({ ...formState, sellingPrice: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tax %</label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="100"
                required
                value={formState.taxPercent}
                onChange={(e) => setFormState({ ...formState, taxPercent: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Min Stock Alert</label>
              <input
                type="number"
                min="0"
                required
                value={formState.minStock}
                onChange={(e) => setFormState({ ...formState, minStock: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            {!editingProduct && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Opening Stock
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={formState.currentStock}
                  onChange={(e) => setFormState({ ...formState, currentStock: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Icon Artwork</label>
              <select
                value={formState.imageUrl}
                onChange={(e) => setFormState({ ...formState, imageUrl: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="/products/beverage.svg">Beverage</option>
                <option value="/products/water.svg">Water</option>
                <option value="/products/snack.svg">Snack</option>
                <option value="/products/grocery.svg">Grocery</option>
                <option value="/products/dairy.svg">Dairy</option>
                <option value="/products/household.svg">Household</option>
                <option value="/products/personal.svg">Personal Care</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setProductModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              {editingProduct ? 'Save Changes' : 'Create Product'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Stock Adjustment Modal */}
      <Modal
        open={adjustModalOpen}
        onClose={() => setAdjustModalOpen(false)}
        title={`Adjust Stock: ${adjustProduct?.name || ''}`}
        subtitle={`Current stock: ${adjustProduct?.currentStock ?? 0} ${adjustProduct?.unit ?? ''}`}
      >
        <form onSubmit={handleAdjustStock} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Movement Type</label>
            <select
              value={adjustType}
              onChange={(e) =>
                setAdjustType(e.target.value as 'STOCK_IN' | 'STOCK_OUT' | 'ADJUSTMENT')
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="STOCK_IN">Stock In (Add Units)</option>
              <option value="STOCK_OUT">Stock Out (Remove Units)</option>
              <option value="ADJUSTMENT">Manual Adjustment (+/-)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Quantity</label>
            <input
              type="number"
              required
              value={adjustQty}
              onChange={(e) => setAdjustQty(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Reason</label>
            <input
              type="text"
              required
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          {user?.role === 'ADMIN' && (
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={authorizeNeg}
                onChange={(e) => setAuthorizeNeg(e.target.checked)}
              />
              Authorize negative stock override (Admin only)
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAdjustModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Apply Adjustment
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
