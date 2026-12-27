/**
 * API client. All calls go to the API gateway (Vite proxies /api in dev).
 * Every request carries a correlation id so it can be traced across
 * services, plus the JWT access token when logged in. On a 401 the
 * refresh token is rotated once and the request retried.
 */

export interface ApiErrorBody {
  code: string;
  message: string;
  details: Record<string, string>;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T | null;
  error: ApiErrorBody | null;
  correlationId: string;
  timestamp: string;
}

export class ApiClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public correlationId?: string,
    public details?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

/**
 * Backend base URL. Empty in local dev (Vite proxies /api to the gateway
 * on :8080). On Vercel set VITE_API_URL to the hosted gateway origin,
 * e.g. https://suvai-gateway.up.railway.app (no trailing slash).
 */
export const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined)
  ?.replace(/\/$/, ''))
  || (typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app')
    ? 'https://suvai-api-gateway.onrender.com' : '');
export function apiUrl(path: string): string {
  return path.startsWith('http') ? path : `${API_BASE}${path}`;
}

const ACCESS_KEY = 'suvai.accessToken';
const REFRESH_KEY = 'suvai.refreshToken';
const USER_KEY = 'suvai.user';

export interface UserView {
  id: number;
  name: string;
  /** Partner accounts may have no email / mobile / referral code. */
  email: string | null;
  mobile: string | null;
  role: string;
  referralCode: string | null;
  verified: boolean;
  /** Partner-login fields (absent for customer accounts). */
  username?: string | null;
  mustChangePassword?: boolean;
  restaurantId?: number | null;
  riderId?: number | string | null;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  user: UserView;
  /** Present on partner login / change-password responses. */
  mustChangePassword?: boolean;
}

/** Partner account as managed from the admin dashboard. */
export interface PartnerAccount {
  id: number;
  name: string;
  username: string;
  role: string;
  restaurantId: number | null;
  riderId: number | string | null;
  enabled: boolean;
  mustChangePassword: boolean;
  tempPasswordExpiresAt: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  email: string | null;
  mobile: string | null;
  /** True when creation auto-created the delivery rider profile. */
  deliveryProfileCreated?: boolean;
}

/** Every localStorage key that holds one user's data. Cleared on
 *  logout and whenever a different user signs in, so saved
 *  addresses / favourites / cart extras / group codes from one
 *  account can never appear for another on the same device.
 *  Theme, voice language and browsing area are device preferences,
 *  not user data, and are kept. */
const USER_SCOPED_KEYS = [
  'suvai.savedAddress', 'suvai.favourites', 'suvai.localCart',
  'suvai.cartCoupon', 'suvai.cartTip', 'suvai.cookingInstructions',
  'suvai.pendingGroupCode', 'suvai.groupCode', 'suvai.groupName',
  'suvai.groupHostCodes',
];
export function clearUserScopedLocalState() {
  clearApiCache();
  try {
    USER_SCOPED_KEYS.forEach((k) => localStorage.removeItem(k));
    // Per-user selected-address entries for every account.
    Object.keys(localStorage)
      .filter((k) => k.startsWith('suvai.selectedAddressId.'))
      .forEach((k) => localStorage.removeItem(k));
  } catch { /* private mode */ }
}
/** Selected saved-address id, stored per user id. */
export function selectedAddressIdFor(userId: number): number | null {
  try {
    const v = localStorage.getItem(`suvai.selectedAddressId.${userId}`);
    const n = v ? Number(v) : NaN;
    return Number.isFinite(n) ? n : null;
  } catch { return null; }
}
export function saveSelectedAddressId(userId: number, addressId: number | null) {
  try {
    if (addressId) localStorage.setItem(`suvai.selectedAddressId.${userId}`, String(addressId));
    else localStorage.removeItem(`suvai.selectedAddressId.${userId}`);
  } catch { /* private mode */ }
}

export function saveSession(tokens: AuthTokens) {
  // A different account signing in on this device must not inherit
  // the previous account's local data or cached API responses.
  const previous = currentUser();
  if (previous && previous.id !== tokens.user.id) clearUserScopedLocalState();
  else clearApiCache();
  localStorage.setItem(ACCESS_KEY, tokens.accessToken);
  localStorage.setItem(REFRESH_KEY, tokens.refreshToken);
  // The forced-change flag may arrive at the top level, on the user,
  // or both — persist it on the stored user either way so a reload
  // still forces the change-password screen.
  const existing = currentUser();
  const user: UserView = {
    ...tokens.user,
    mustChangePassword: tokens.user.mustChangePassword ?? tokens.mustChangePassword
      ?? (existing?.id === tokens.user.id ? existing.mustChangePassword : undefined) ?? false,
  };
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function updateStoredUser(user: UserView) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  clearUserScopedLocalState();
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
}

export function currentUser(): UserView | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as UserView) : null;
  } catch {
    return null;
  }
}

export interface FetchOptions {
  /** Per-attempt timeout. Cold-starting hosted services can take a
   *  while to wake, so reads get a generous budget plus one retry. */
  timeoutMs?: number;
  /** Called when a request is still pending after ~6s, or is about to
   *  be retried — lets screens show a friendly "waking up" state. */
  onSlow?: () => void;
}

const FRIENDLY_NETWORK_ERROR =
  'We could not reach Suvai just now. Please check your connection and try again in a moment.';

async function rawFetch<T>(path: string, init: RequestInit, timeoutMs = 45_000): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Correlation-Id', crypto.randomUUID());
  if (init.body) headers.set('Content-Type', 'application/json');
  const token = localStorage.getItem(ACCESS_KEY);
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(apiUrl(path), { ...init, headers, signal: controller.signal });
  } catch {
    throw new ApiClientError(0, 'NETWORK', FRIENDLY_NETWORK_ERROR);
  } finally {
    window.clearTimeout(timer);
  }
  const body = (await response.json().catch(() => null)) as ApiResponse<T> | null;
  if (!response.ok || !body?.success) {
    throw new ApiClientError(
      response.status,
      body?.error?.code ?? 'UNKNOWN',
      body?.error?.message ?? `Request failed (${response.status})`,
      body?.correlationId,
      body?.error?.details,
    );
  }
  return body.data as T;
}

let refreshing: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
  const refreshToken = localStorage.getItem(REFRESH_KEY);
  if (!refreshToken) return false;
  if (!refreshing) {
    refreshing = rawFetch<AuthTokens>('/api/v1/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    })
      .then((tokens) => {
        saveSession(tokens);
        return true;
      })
      .catch(() => {
        clearSession();
        return false;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

const RETRYABLE_STATUSES = new Set([0, 502, 503, 504]);
const sleep = (ms: number) => new Promise<void>((r) => { window.setTimeout(r, ms); });

export async function apiFetch<T>(
  path: string, init: RequestInit = {}, options: FetchOptions = {},
): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const isRead = method === 'GET' || method === 'HEAD';
  const slowTimer = options.onSlow
    ? window.setTimeout(() => options.onSlow?.(), 6_000) : undefined;
  try {
    try {
      return await rawFetch<T>(path, init, options.timeoutMs ?? (isRead ? 45_000 : 30_000));
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401
        && !path.includes('/auth/') && (await tryRefresh())) {
        return await rawFetch<T>(path, init, options.timeoutMs ?? 45_000);
      }
      // One patient retry for reads: hosted services sleep when idle
      // and the first hit while they wake can drop or 502/503/504.
      if (isRead && error instanceof ApiClientError && RETRYABLE_STATUSES.has(error.status)) {
        options.onSlow?.();
        await sleep(4_000);
        return await rawFetch<T>(path, init, 75_000);
      }
      throw error;
    }
  } finally {
    if (slowTimer !== undefined) window.clearTimeout(slowTimer);
  }
}

/* ---- GET cache: stale-while-revalidate + in-flight de-dupe ----
 * Screens remount on every navigation, so without this each visit
 * refetched everything (the main source of screen lag). Catalog data
 * is cached 5 min, profile-ish data 30-60s, orders 10s; live data
 * (cart, tracking, unread count) is never cached. Any mutation
 * invalidates the non-catalog cache so saved data is never stale
 * after a change. Revisits render instantly from cache while a
 * background refresh keeps it fresh. */
const getCache = new Map<string, { at: number; data: unknown }>();
const inFlight = new Map<string, Promise<unknown>>();

function ttlFor(path: string): number {
  if (path.startsWith('/api/v1/catalog/')) return 5 * 60_000;
  if (path === '/api/v1/orders') return 10_000;
  if (path.startsWith('/api/v1/profile/') || path === '/api/v1/profile') return 60_000;
  if (path.startsWith('/api/v1/wallet') || path.startsWith('/api/v1/referrals')) return 30_000;
  if (path.startsWith('/api/v1/notifications') && !path.includes('unread')) return 15_000;
  if (path.startsWith('/api/v1/orders/coupons')) return 60_000;
  return 0;
}

let cacheGeneration = 0;
export function clearApiCache() { cacheGeneration++; getCache.clear(); inFlight.clear(); }

function invalidateAfterMutation() {
  // Clear everything, catalog included: admin CRUD changes restaurants
  // and dishes, and customer screens must not serve the stale catalog.
  getCache.clear();
}

function fetchAndStore<T>(path: string): Promise<T> {
  const existing = inFlight.get(path);
  if (existing) return existing as Promise<T>;
  const generation = cacheGeneration;
  const p = apiFetch<T>(path)
    .then((data) => {
      // A response started under a previous account must never
      // populate the next account's cache.
      if (generation === cacheGeneration) getCache.set(path, { at: Date.now(), data });
      return data;
    })
    .finally(() => inFlight.delete(path));
  inFlight.set(path, p as Promise<unknown>);
  return p;
}

async function cachedGet<T>(path: string): Promise<T> {
  const ttl = ttlFor(path);
  if (!ttl) return apiFetch<T>(path);
  const hit = getCache.get(path);
  if (hit) {
    if (Date.now() - hit.at >= ttl) fetchAndStore(path).catch(() => {}); // refresh in background
    return hit.data as T;
  }
  return fetchAndStore<T>(path);
}

/** Warm the cache (idle/hover) so the next screen opens instantly. */
export function prefetch(path: string) { cachedGet(path).catch(() => {}); }
export function prefetchMenu(restaurantId: number) {
  prefetch(`/api/v1/catalog/restaurants/${restaurantId}/menu`);
}

async function mutate<T>(p: Promise<T>): Promise<T> {
  const result = await p;
  invalidateAfterMutation();
  return result;
}

export const api = {
  get: <T>(path: string) => cachedGet<T>(path),
  /** Always hit the network (manual Refresh buttons, live group state),
   *  updating the cache with the fresh copy. Never serves stale data. */
  getFresh: async <T>(path: string, options: FetchOptions = {}): Promise<T> => {
    const existing = inFlight.get(path);
    if (existing) return existing as Promise<T>; // de-dupe concurrent identical reads
    const p = apiFetch<T>(path, {}, options)
      .then((data) => {
        if (ttlFor(path)) getCache.set(path, { at: Date.now(), data });
        return data;
      })
      .finally(() => { if (inFlight.get(path) === (p as Promise<unknown>)) inFlight.delete(path); });
    inFlight.set(path, p as Promise<unknown>);
    return p;
  },
  post: <T>(path: string, payload?: unknown, headers?: Record<string, string>) =>
    mutate(apiFetch<T>(path, { method: 'POST', headers, body: payload ? JSON.stringify(payload) : undefined })),
  put: <T>(path: string, payload?: unknown) =>
    mutate(apiFetch<T>(path, { method: 'PUT', body: payload ? JSON.stringify(payload) : undefined })),
  delete: <T>(path: string) => mutate(apiFetch<T>(path, { method: 'DELETE' })),
};
