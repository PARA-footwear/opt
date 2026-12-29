import React, { createContext, useContext, useEffect, useState } from 'react';
import { db, doc, onSnapshot } from '../firebase';
import { DEFAULT_STORE_SETTINGS, type StoreSettings } from '../types';
import { captureUtmParams, initMetaPixel } from '../lib/tracking';

interface SettingsContextType {
  settings: StoreSettings;
  rate: number;
  nbuRate: number;
  loading: boolean;
  formatUAH: (usd: number) => string;
  getTelegramUrl: (prefillText?: string) => string | null;
  getViberUrl: () => string | null;
}

const SettingsContext = createContext<SettingsContextType>({
  settings: DEFAULT_STORE_SETTINGS,
  rate: 41.5,
  nbuRate: 41.5,
  loading: true,
  formatUAH: (usd) => Math.round(usd * 41.5).toLocaleString('uk-UA') + ' грн',
  getTelegramUrl: () => null,
  getViberUrl: () => null,
});

export const useSettings = () => useContext(SettingsContext);
export const useCurrency = () => {
  const { rate, formatUAH } = useSettings();
  return { rate, formatUAH };
};

export const SettingsProvider = ({ children }: { children: React.ReactNode }) => {
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [nbuRate, setNbuRate] = useState<number>(41.5);
  const [loading, setLoading] = useState<boolean>(true);

  // Capture UTM params once on load
  useEffect(() => {
    captureUtmParams();
  }, []);

  // Init Meta Pixel if configured in settings
  useEffect(() => {
    if (settings.metaPixelId) {
      initMetaPixel(settings.metaPixelId);
    }
  }, [settings.metaPixelId]);

  // Listen to store settings in Firestore
  useEffect(() => {
    const unsubscribe = onSnapshot(
      doc(db, 'settings', 'store'),
      (snap) => {
        if (snap.exists()) {
          setSettings({
            ...DEFAULT_STORE_SETTINGS,
            ...(snap.data() as Partial<StoreSettings>),
          });
        } else {
          setSettings(DEFAULT_STORE_SETTINGS);
        }
        setLoading(false);
      },
      (err) => {
        console.warn('Settings read error (using defaults):', err.message);
        setLoading(false);
      }
    );
    return unsubscribe;
  }, []);

  // Fetch NBU USD exchange rate
  useEffect(() => {
    const fetchRate = async () => {
      try {
        const response = await fetch(
          'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=USD&json'
        );
        const data = await response.json();
        if (data && data[0] && data[0].rate) {
          setNbuRate(Number(data[0].rate));
        }
      } catch (error) {
        console.error('Failed to fetch NBU exchange rate:', error);
      }
    };
    fetchRate();
  }, []);

  const rate =
    settings.rateMode === 'manual' && settings.manualRate > 0
      ? settings.manualRate
      : nbuRate;

  const formatUAH = (usd: number) => {
    return Math.round(usd * rate).toLocaleString('uk-UA') + ' грн';
  };

  const getTelegramUrl = (prefillText?: string): string | null => {
    const raw = (settings.managerTelegram || '').trim();
    if (!raw) return null;
    let base: string;
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      base = raw;
    } else {
      const username = raw.replace(/^@/, '');
      base = `https://t.me/${username}`;
    }
    if (prefillText) {
      const sep = base.includes('?') ? '&' : '?';
      return `${base}${sep}text=${encodeURIComponent(prefillText)}`;
    }
    return base;
  };

  const getViberUrl = (): string | null => {
    const raw = (settings.managerViber || '').trim();
    if (!raw) return null;
    if (raw.startsWith('viber://') || raw.startsWith('http://') || raw.startsWith('https://')) {
      return raw;
    }
    const digits = raw.replace(/\D/g, '');
    if (!digits) return null;
    const normalized = digits.length === 10 && digits.startsWith('0') ? `38${digits}` : digits;
    return `viber://chat?number=%2B${normalized}`;
  };

  return (
    <SettingsContext.Provider
      value={{
        settings,
        rate,
        nbuRate,
        loading,
        formatUAH,
        getTelegramUrl,
        getViberUrl,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
};
