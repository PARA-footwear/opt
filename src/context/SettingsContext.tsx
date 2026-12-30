import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { db, doc, onSnapshot } from '../firebase';
import { useAuth } from './AuthContext';
import {
  CATEGORIES,
  SEASONS,
  MATERIALS,
  COLORS,
  LININGS,
  DEFAULT_STORE_SETTINGS,
  type StoreSettings,
} from '../types';
import { SHOE_LAST_PRESETS, type ShoeLastPreset } from '../lib/lastPresets';
import { captureUtmParams, initMetaPixel } from '../lib/tracking';

interface SettingsContextType {
  settings: StoreSettings;
  rate: number;
  nbuRate: number;
  loading: boolean;
  categories: string[];
  seasons: string[];
  materials: string[];
  colors: string[];
  linings: string[];
  shoeLasts: ShoeLastPreset[];
  formatUAH: (usd: number) => string;
  getTelegramUrl: (prefillText?: string) => string | null;
  getViberUrl: () => string | null;
}

const SettingsContext = createContext<SettingsContextType>({
  settings: DEFAULT_STORE_SETTINGS,
  rate: 41.5,
  nbuRate: 41.5,
  loading: true,
  categories: CATEGORIES,
  seasons: SEASONS,
  materials: MATERIALS,
  colors: COLORS,
  linings: LININGS,
  shoeLasts: SHOE_LAST_PRESETS,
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
  const { isAdmin } = useAuth();
  const [storeSettings, setStoreSettings] = useState<Partial<StoreSettings>>({});
  const [adminSettings, setAdminSettings] = useState<Partial<StoreSettings>>({});
  const [nbuRate, setNbuRate] = useState<number>(41.5);
  const [loading, setLoading] = useState<boolean>(true);

  const settings = useMemo<StoreSettings>(
    () => ({
      ...DEFAULT_STORE_SETTINGS,
      ...storeSettings,
      ...(isAdmin ? adminSettings : {}),
    }),
    [storeSettings, adminSettings, isAdmin]
  );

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

  // Listen to public store settings in Firestore
  useEffect(() => {
    const unsubscribe = onSnapshot(
      doc(db, 'settings', 'store'),
      (snap) => {
        if (snap.exists()) {
          setStoreSettings(snap.data() as Partial<StoreSettings>);
        } else {
          setStoreSettings({});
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

  // Listen to admin-only settings (commission, markup defaults) ONLY when signed in as admin
  useEffect(() => {
    if (!isAdmin) {
      setAdminSettings({});
      return;
    }
    const unsubscribe = onSnapshot(
      doc(db, 'settings', 'admin'),
      (snap) => {
        if (snap.exists()) {
          setAdminSettings(snap.data() as Partial<StoreSettings>);
        } else {
          setAdminSettings({});
        }
      },
      (err) => {
        console.warn('Admin settings read error:', err.message);
      }
    );
    return unsubscribe;
  }, [isAdmin]);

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

  const categories =
    Array.isArray(settings.customCategories) && settings.customCategories.length > 0
      ? settings.customCategories
      : CATEGORIES;
  const seasons =
    Array.isArray(settings.customSeasons) && settings.customSeasons.length > 0
      ? settings.customSeasons
      : SEASONS;
  const materials =
    Array.isArray(settings.customMaterials) && settings.customMaterials.length > 0
      ? settings.customMaterials
      : MATERIALS;
  const colors =
    Array.isArray(settings.customColors) && settings.customColors.length > 0
      ? settings.customColors
      : COLORS;
  const linings =
    Array.isArray(settings.customLinings) && settings.customLinings.length > 0
      ? settings.customLinings
      : LININGS;
  const shoeLasts =
    Array.isArray(settings.customLasts) && settings.customLasts.length > 0
      ? settings.customLasts
      : SHOE_LAST_PRESETS;

  return (
    <SettingsContext.Provider
      value={{
        settings,
        rate,
        nbuRate,
        loading,
        categories,
        seasons,
        materials,
        colors,
        linings,
        shoeLasts,
        formatUAH,
        getTelegramUrl,
        getViberUrl,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
};
