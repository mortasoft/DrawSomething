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

let measurementId: string | null = null;
let initialized = false;
let initPromise: Promise<void> | null = null;
const pendingQueue: Array<() => void> = [];
let lastTrackedPath: string | null = null;

export function isAdminPath(pathname = window.location.pathname): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

export function resetLastTrackedPath(): void {
  lastTrackedPath = null;
}

function enqueueOrRun(fn: () => void): void {
  if (isAdminPath()) return;
  if (initialized) {
    if (measurementId) fn();
    return;
  }
  if (pendingQueue.length < MAX_PENDING_QUEUE) {
    pendingQueue.push(fn);
  }
}

function flushPendingQueue(): void {
  while (pendingQueue.length > 0) {
    const fn = pendingQueue.shift();
    if (measurementId && fn) {
      try {
        fn();
      } catch {
        // Ignore analytics runtime errors
      }
    }
  }
}

function normalizeVirtualPath(virtualPath: string): string {
  const clean = virtualPath.split(/[?#]/)[0]?.trim() || '/';
  return clean.startsWith('/') ? clean : `/${clean}`;
}

export async function initAnalytics(): Promise<void> {
  if (isAdminPath()) return;
  if (initialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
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
      if (!rawId || !GA_MEASUREMENT_ID_RE.test(rawId)) return;

      // Re-check in case the user navigated to /admin while /api/config was in flight.
      if (isAdminPath()) return;

      measurementId = rawId;
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () {
        // gtag.js requires the native Arguments object rather than a plain array.
        // eslint-disable-next-line prefer-rest-params
        window.dataLayer!.push(arguments);
      };
      window.gtag('js', new Date());
      window.gtag('config', measurementId, {
        send_page_view: false,
        anonymize_ip: true,
      });

      if (!document.querySelector('script[data-ga-loader="true"]')) {
        const script = document.createElement('script');
        script.async = true;
        script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
        script.dataset.gaLoader = 'true';
        script.onerror = () => {
          // Ignore blocked or offline script loads
        };
        document.head.appendChild(script);
      }
    } catch {
      // Ignore network/adblocker errors
    } finally {
      initialized = true;
      flushPendingQueue();
    }
  })();

  return initPromise;
}

export function trackPageView(virtualPath: string, title?: string): void {
  if (isAdminPath()) return;
  const normalizedPath = normalizeVirtualPath(virtualPath);
  if (normalizedPath === lastTrackedPath) return;
  lastTrackedPath = normalizedPath;

  const pageTitle = title ?? document.title;
  enqueueOrRun(() => {
    window.gtag?.('event', 'page_view', {
      page_path: normalizedPath,
      page_location: `${window.location.origin}${normalizedPath}`,
      page_title: pageTitle,
    });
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
