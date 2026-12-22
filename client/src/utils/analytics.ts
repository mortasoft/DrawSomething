declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export type AnalyticsParamValue = string | number | boolean;
export type AnalyticsParams = Record<string, AnalyticsParamValue | undefined>;

const GA_MEASUREMENT_ID_RE = /^G-[A-Z0-9]{4,20}$/;
const MAX_PENDING_QUEUE = 25;

const CONSENT_KEY = 'drawsomething_analytics_consent';

export type AnalyticsConsent = 'granted' | 'denied';

export interface AnalyticsStatus {
  /** The server has a valid measurement ID, so there is something to ask about. */
  available: boolean;
  /** null until the player answers. Nothing is sent to Google without 'granted'. */
  consent: AnalyticsConsent | null;
}

let status: AnalyticsStatus = { available: false, consent: readConsent() };
const statusListeners = new Set<() => void>();
let measurementId: string | null = null;
/** /api/config has answered (or failed) */
let configLoaded = false;
/** gtag is running with the player's permission */
let active = false;
let initPromise: Promise<void> | null = null;
/** Only in memory: sent if the player accepts, dropped if they refuse. */
const pendingQueue: Array<() => void> = [];
let lastTrackedPath: string | null = null;
let lastPage: { path: string; title: string } | null = null;

function readConsent(): AnalyticsConsent | null {
  try {
    const saved = localStorage.getItem(CONSENT_KEY);
    return saved === 'granted' || saved === 'denied' ? saved : null;
  } catch {
    return null;
  }
}

function updateStatus(change: Partial<AnalyticsStatus>): void {
  status = { ...status, ...change };
  statusListeners.forEach((listener) => listener());
}

export function getAnalyticsStatus(): AnalyticsStatus {
  return status;
}

export function subscribeAnalyticsStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

export function isAdminPath(pathname = window.location.pathname): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

export function resetLastTrackedPath(): void {
  lastTrackedPath = null;
}

function enqueueOrRun(fn: () => void): void {
  if (isAdminPath() || status.consent === 'denied') return;
  if (configLoaded && !measurementId) return;
  if (active) {
    fn();
    return;
  }
  if (pendingQueue.length < MAX_PENDING_QUEUE) {
    pendingQueue.push(fn);
  }
}

function flushPendingQueue(): void {
  for (const fn of pendingQueue.splice(0)) {
    try {
      fn();
    } catch {
      // Ignore analytics runtime errors
    }
  }
}

// Campaign tags are the only part of the real URL worth keeping: the rest of the
// query carries room codes. Read on load, before the app rewrites the URL.
const campaignQuery = (() => {
  const kept = new URLSearchParams();
  for (const [key, value] of new URLSearchParams(window.location.search)) {
    if (/^utm_[a-z_]+$/.test(key)) kept.set(key, value);
  }
  const query = kept.toString();
  return query ? `?${query}` : '';
})();

function publicLocation(path: string): string {
  return `${window.location.origin}${path}${campaignQuery}`;
}

/** The referrer without its path when it is this same site (it may have a room code). */
function publicReferrer(): string {
  return document.referrer.startsWith(`${window.location.origin}/`)
    ? `${window.location.origin}/`
    : document.referrer;
}

function normalizeVirtualPath(virtualPath: string): string {
  const clean = virtualPath.split(/[?#]/)[0]?.trim() || '/';
  return clean.startsWith('/') ? clean : `/${clean}`;
}

/** Loads Google's script. Does nothing without an ID and the player's permission. */
function startAnalytics(): void {
  if (active || !measurementId || status.consent !== 'granted' || isAdminPath()) {
    return;
  }
  active = true;
  setGoogleDisabled(false);

  if (!document.querySelector('script[data-ga-loader="true"]')) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () {
      // gtag.js requires the native Arguments object rather than a plain array.
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
    // The player only accepts statistics, never advertising
    window.gtag('consent', 'default', {
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });
    // Without this, every event other than page_view reports the real URL,
    // which includes the room code.
    window.gtag('set', {
      page_location: publicLocation('/'),
      page_referrer: publicReferrer(),
    });
    window.gtag('js', new Date());
    window.gtag('config', measurementId, {
      send_page_view: false,
    });

    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    script.dataset.gaLoader = 'true';
    script.onerror = () => {
      // Ignore blocked or offline script loads
    };
    document.head.appendChild(script);
  }
  flushPendingQueue();
}

/** Google's own switch: while it is on, gtag.js sends nothing for this ID. */
function setGoogleDisabled(disabled: boolean): void {
  if (!measurementId) return;
  (window as unknown as Record<string, unknown>)[`ga-disable-${measurementId}`] =
    disabled;
}

/** Google sets its cookies on the widest domain it can, so try them all. */
function deleteGoogleCookies(): void {
  const labels = window.location.hostname.split('.');
  const domains = ['', ...labels.map((_, i) => `; domain=${labels.slice(i).join('.')}`)];
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0].trim();
    if (!/^_ga(_|$)/.test(name)) continue;
    for (const domain of domains) {
      document.cookie = `${name}=; path=/; max-age=0${domain}`;
    }
  }
}

function applyConsent(consent: AnalyticsConsent | null): void {
  const previous = status.consent;
  if (consent === previous) return;
  updateStatus({ consent });
  if (consent === 'granted') {
    // What happened while refused was not kept: start from the current screen
    if (previous === 'denied' && lastPage) {
      lastTrackedPath = null;
      trackPageView(lastPage.path, lastPage.title);
    }
    startAnalytics();
    return;
  }
  active = false;
  pendingQueue.length = 0;
  setGoogleDisabled(true);
  deleteGoogleCookies();
}

export function setAnalyticsConsent(consent: AnalyticsConsent): void {
  try {
    localStorage.setItem(CONSENT_KEY, consent);
  } catch {
    // Without storage the answer lasts until the page is closed
  }
  applyConsent(consent);
}

// An answer given in another tab applies to this one too
window.addEventListener('storage', (event) => {
  if (event.key === CONSENT_KEY || event.key === null) applyConsent(readConsent());
});

export async function initAnalytics(): Promise<void> {
  if (isAdminPath()) return;
  initPromise ??= (async () => {
    try {
      const response = await fetch('/api/config', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!response.ok) return;

      const data = (await response.json()) as {
        ok?: boolean;
        gaMeasurementId?: unknown;
      };
      const rawId =
        typeof data.gaMeasurementId === 'string'
          ? data.gaMeasurementId.trim().toUpperCase()
          : '';
      if (!GA_MEASUREMENT_ID_RE.test(rawId)) return;
      measurementId = rawId;
      updateStatus({ available: true });
    } catch {
      // Ignore network/adblocker errors
    } finally {
      configLoaded = true;
      if (!measurementId) pendingQueue.length = 0;
    }
  })();
  await initPromise;
  startAnalytics();
}

export function trackPageView(virtualPath: string, title?: string): void {
  if (isAdminPath()) return;
  const normalizedPath = normalizeVirtualPath(virtualPath);
  const pageTitle = title ?? document.title;
  lastPage = { path: normalizedPath, title: pageTitle };
  if (normalizedPath === lastTrackedPath) return;
  lastTrackedPath = normalizedPath;

  enqueueOrRun(() => {
    const page = {
      page_location: publicLocation(normalizedPath),
      page_title: pageTitle,
    };
    // Also applies to the events that follow on this screen
    window.gtag?.('set', page);
    window.gtag?.('event', 'page_view', { page_path: normalizedPath, ...page });
  });
}

export function trackEvent(
  eventName: string,
  params?: AnalyticsParams
): void {
  if (isAdminPath()) return;
  const cleanParams: Record<string, AnalyticsParamValue> = {};
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) {
        cleanParams[key] = value;
      }
    }
  }
  enqueueOrRun(() => {
    window.gtag?.('event', eventName, cleanParams);
  });
}
