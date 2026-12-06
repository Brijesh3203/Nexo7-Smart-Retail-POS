import { create } from 'zustand';
import { LanguageCode, StoreSettings } from '../types';
import { api } from '../services/api';

const DEFAULT_SETTINGS: StoreSettings = {
  id: 1,
  storeName: 'NEXO7 SMART RETAIL STORE',
  brandName: 'Nexo7 Smart Retail POS',
  address: 'Shop 14, Vilakazi Business Hub, Orlando West, Soweto, 1804',
  phone: '+27 11 555 0194',
  email: 'sales@nexo7retail.co.za',
  currencyCode: 'ZAR',
  currencySymbol: 'R',
  defaultTaxRate: 15,
  taxInclusive: false,
  receiptHeader: 'VAT Reg: 4120294812 | Soweto Flagship Branch',
  receiptFooter: 'Thank you for shopping!',
  allowNegativeStock: false,
  language: 'en',
};

interface SettingsState {
  settings: StoreSettings;
  language: LanguageCode;
  setSettings: (settings: StoreSettings) => void;
  setLanguage: (lang: LanguageCode) => void;
  fetchSettings: () => Promise<void>;
  formatMoney: (amount: number | string | null | undefined) => string;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  language: (localStorage.getItem('nexo7-lang') as LanguageCode) || 'en',
  setSettings: (settings) => {
    localStorage.setItem('nexo7-lang', settings.language);
    set({ settings, language: settings.language });
  },
  setLanguage: (language) => {
    localStorage.setItem('nexo7-lang', language);
    set((s) => ({ language, settings: { ...s.settings, language } }));
  },
  fetchSettings: async () => {
    try {
      const data = await api.get<StoreSettings>('/settings/public');
      if (data) {
        const localLang = localStorage.getItem('nexo7-lang') as LanguageCode | null;
        set({
          settings: {
            ...data,
            defaultTaxRate: Number(data.defaultTaxRate),
          },
          language: localLang || data.language || 'en',
        });
      }
    } catch {
      // Fallback to cached default settings when offline
    }
  },
  formatMoney: (amount) => {
    const num = Number(amount ?? 0);
    const symbol = get().settings.currencySymbol || 'R';
    return `${symbol} ${num.toLocaleString('en-ZA', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  },
}));
