import React from 'react';
import { Printer } from 'lucide-react';
import { Transaction } from '../types';
import { useSettingsStore } from '../store/settingsStore';
import { t } from '../i18n/translations';

const PAYMENT_DISPLAY: Record<string, string> = {
  CASH: 'Cash',
  CARD_SIMULATED: 'Card (POS Terminal)',
  UPI_SIMULATED: 'UPI / Instant EFT',
  CUSTOMER_CREDIT: 'Customer Credit Account',
};

export const Receipt80mm: React.FC<{
  transaction: Transaction;
  showPrintButton?: boolean;
}> = ({ transaction, showPrintButton = true }) => {
  const { settings, formatMoney, language } = useSettingsStore();

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-4">
      <div className="printable-receipt mx-auto w-full max-w-[310px] rounded-lg border border-slate-200 bg-white p-4 font-mono text-[11px] leading-relaxed text-slate-900 shadow-sm">
        <div className="text-center border-b border-dashed border-slate-300 pb-3">
          <div className="text-sm font-bold uppercase tracking-tight">{settings.brandName}</div>
          <div className="font-bold text-xs mt-0.5">{settings.storeName}</div>
          <div className="text-[10px] text-slate-600 mt-0.5">{settings.address}</div>
          <div className="text-[10px] text-slate-600">Tel: {settings.phone}</div>
          {settings.receiptHeader && (
            <div className="text-[10px] text-slate-600 mt-0.5">{settings.receiptHeader}</div>
          )}
        </div>

        <div className="py-2.5 border-b border-dashed border-slate-300 space-y-0.5 text-[10px]">
          <div className="flex justify-between">
            <span>Receipt #:</span>
            <span className="font-bold">{transaction.receiptNumber}</span>
          </div>
          <div className="flex justify-between">
            <span>Date:</span>
            <span>{new Date(transaction.createdAt).toLocaleString()}</span>
          </div>
          <div className="flex justify-between">
            <span>Cashier:</span>
            <span>{transaction.cashier?.name || 'POS Staff'}</span>
          </div>
          <div className="flex justify-between">
            <span>Customer:</span>
            <span>{transaction.customer?.name || 'Walk-in Customer'}</span>
          </div>
          <div className="flex justify-between">
            <span>Status:</span>
            <span className="font-bold">{transaction.status}</span>
          </div>
        </div>

        <div className="py-2.5 border-b border-dashed border-slate-300">
          <div className="flex justify-between font-bold text-[10px] pb-1 border-b border-slate-200">
            <span>ITEM</span>
            <span>TOTAL</span>
          </div>
          <div className="space-y-2 pt-1.5">
            {transaction.items.map((item, i) => (
              <div key={item.id || `${item.productId}-${i}`}>
                <div className="font-semibold">{item.productName}</div>
                <div className="flex justify-between text-[10px] text-slate-700">
                  <span>
                    {item.quantity} x {formatMoney(item.unitPrice)}
                    {Number(item.discountAmount) > 0
                      ? ` (-${formatMoney(item.discountAmount)})`
                      : ''}
                  </span>
                  <span className="font-semibold text-slate-900">
                    {formatMoney(item.lineTotal)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="py-2.5 border-b border-dashed border-slate-300 space-y-1 text-[11px]">
          <div className="flex justify-between">
            <span>Subtotal:</span>
            <span>{formatMoney(transaction.subtotal)}</span>
          </div>
          {Number(transaction.discountAmount) > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>Discount:</span>
              <span>-{formatMoney(transaction.discountAmount)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>VAT / Tax:</span>
            <span>{formatMoney(transaction.taxAmount)}</span>
          </div>
          <div className="flex justify-between text-sm font-bold pt-1 border-t border-slate-200">
            <span>TOTAL:</span>
            <span>{formatMoney(transaction.totalAmount)}</span>
          </div>
        </div>

        <div className="py-2.5 border-b border-dashed border-slate-300 space-y-0.5 text-[10px]">
          <div className="flex justify-between">
            <span>Payment:</span>
            <span className="font-semibold">
              {PAYMENT_DISPLAY[transaction.paymentMethod] || transaction.paymentMethod}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Amount Received:</span>
            <span>{formatMoney(transaction.amountReceived)}</span>
          </div>
          <div className="flex justify-between font-bold">
            <span>Change:</span>
            <span>{formatMoney(transaction.changeGiven)}</span>
          </div>
        </div>

        <div className="pt-3 text-center text-[10px] text-slate-600 space-y-1">
          <div className="font-bold text-slate-800">
            {settings.receiptFooter || t(language, 'receiptThankYou')}
          </div>
          <div>OFFICIAL POS RECEIPT — {settings.brandName}</div>
        </div>
      </div>

      {showPrintButton && (
        <div className="flex justify-center no-print">
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 shadow-sm"
          >
            <Printer className="h-4 w-4" />
            <span>{t(language, 'printReceipt')} (80mm)</span>
          </button>
        </div>
      )}
    </div>
  );
};
