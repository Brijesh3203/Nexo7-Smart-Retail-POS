import React from 'react';

interface BarDatum {
  label: string;
  value: number;
  subLabel?: string;
}

export const SimpleBarChart: React.FC<{
  data: BarDatum[];
  color?: string;
  formatValue?: (v: number) => string;
  emptyText?: string;
}> = ({ data, color = '#2563EB', formatValue = (v) => String(v), emptyText = 'No data in range' }) => {
  if (!data || data.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-xs text-slate-400">
        {emptyText}
      </div>
    );
  }

  const maxVal = Math.max(...data.map((d) => d.value), 1);

  return (
    <div className="h-48 flex items-end gap-2 pt-4 pb-1">
      {data.map((item) => {
        const pct = Math.max(4, Math.round((item.value / maxVal) * 100));
        return (
          <div key={item.label} className="flex-1 min-w-0 flex flex-col items-center h-full justify-end group">
            <div className="opacity-0 group-hover:opacity-100 transition-opacity text-[10px] font-semibold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded mb-1 whitespace-nowrap">
              {formatValue(item.value)}
            </div>
            <div className="w-full max-w-[36px] flex-1 flex items-end">
              <div
                className="w-full rounded-t-md transition-all duration-200"
                style={{ height: `${pct}%`, backgroundColor: color }}
                title={`${item.label}: ${formatValue(item.value)}`}
              />
            </div>
            <span className="mt-1.5 text-[10px] text-slate-500 truncate w-full text-center">
              {item.label}
            </span>
          </div>
        );
      })}
    </div>
  );
};

export const HorizontalBreakdown: React.FC<{
  items: { label: string; value: number; formattedValue: string; countText?: string; color: string }[];
}> = ({ items }) => {
  const total = items.reduce((s, i) => s + i.value, 0) || 1;
  if (items.length === 0) {
    return <div className="py-8 text-center text-xs text-slate-400">No data available</div>;
  }

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const pct = Math.round((item.value / total) * 100);
        return (
          <div key={item.label}>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-medium text-slate-700 truncate">{item.label}</span>
              <span className="font-semibold text-slate-900">
                {item.formattedValue}{' '}
                <span className="text-slate-400 font-normal">
                  ({pct}%{item.countText ? ` · ${item.countText}` : ''})
                </span>
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.max(3, pct)}%`, backgroundColor: item.color }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
