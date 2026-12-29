const UTM_STORAGE_KEY = 'braxton_opt_utm';

export interface UtmData {
  utmSource?: string;
  utmCampaign?: string;
}

export function captureUtmParams(): UtmData {
  try {
    const search = window.location.search;
    const hashQueryIndex = window.location.hash.indexOf('?');
    const hashSearch = hashQueryIndex >= 0 ? window.location.hash.slice(hashQueryIndex) : '';

    const params = new URLSearchParams(search || hashSearch);
    const source = params.get('utm_source') || params.get('ref') || '';
    const campaign = params.get('utm_campaign') || params.get('utm_content') || '';

    if (source || campaign) {
      const data: UtmData = {
        ...(source ? { utmSource: source.slice(0, 60) } : {}),
        ...(campaign ? { utmCampaign: campaign.slice(0, 80) } : {}),
      };
      sessionStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(data));
      return data;
    }
  } catch {
    // ignore storage/URL errors
  }
  return getStoredUtm();
}

export function getStoredUtm(): UtmData {
  try {
    const raw = sessionStorage.getItem(UTM_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as UtmData) : {};
  } catch {
    return {};
  }
}

declare global {
  interface Window {
    fbq?: (...args: any[]) => void;
    _fbq?: any;
  }
}

let initializedPixelId = '';

export function initMetaPixel(pixelId: string) {
  const cleanId = (pixelId || '').trim();
  if (!cleanId || cleanId === initializedPixelId) return;
  if (!/^\d{5,25}$/.test(cleanId)) return;

  initializedPixelId = cleanId;

  if (!window.fbq) {
    const n: any = function (...args: any[]) {
      if (n.callMethod) {
        n.callMethod.apply(n, args);
      } else {
        n.queue.push(args);
      }
    };
    if (!window._fbq) window._fbq = n;
    n.push = n;
    n.loaded = true;
    n.version = '2.0';
    n.queue = [];
    window.fbq = n;

    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(script);
  }

  try {
    window.fbq('init', cleanId);
    window.fbq('track', 'PageView');
  } catch {
    // ignore
  }
}

export function trackMetaEvent(eventName: 'Lead' | 'Purchase' | 'ViewContent', params?: Record<string, any>) {
  try {
    if (typeof window.fbq === 'function') {
      window.fbq('track', eventName, params || {});
    }
  } catch {
    // ignore
  }
}
