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
}

export function saveSession(tokens: AuthTokens) {
  clearApiCache();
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
  clearApiCache();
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

async function rawFetch<T>(path: string, init: RequestInit): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Correlation-Id', crypto.randomUUID());
  if (init.body) headers.set('Content-Type', 'application/json');
  const token = localStorage.getItem(ACCESS_KEY);
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(apiUrl(path), { ...init, headers });
  } catch {
    throw new ApiClientError(0, 'NETWORK',
      'Cannot reach the server. Is the API gateway running (locally on port 8080, or VITE_API_URL on Vercel)?');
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

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await rawFetch<T>(path, init);
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 401
      && !path.includes('/auth/') && (await tryRefresh())) {
      return rawFetch<T>(path, init);
    }
    throw error;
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

export function clearApiCache() { getCache.clear(); }

function invalidateAfterMutation() {
  // Clear everything, catalog included: admin CRUD changes restaurants
  // and dishes, and customer screens must not serve the stale catalog.
  getCache.clear();
}

function fetchAndStore<T>(path: string): Promise<T> {
  const existing = inFlight.get(path);
  if (existing) return existing as Promise<T>;
  const p = apiFetch<T>(path)
    .then((data) => { getCache.set(path, { at: Date.now(), data }); return data; })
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
  getFresh: async <T>(path: string): Promise<T> => {
    const data = await apiFetch<T>(path);
    if (ttlFor(path)) getCache.set(path, { at: Date.now(), data });
    return data;
  },
  post: <T>(path: string, payload?: unknown, headers?: Record<string, string>) =>
    mutate(apiFetch<T>(path, { method: 'POST', headers, body: payload ? JSON.stringify(payload) : undefined })),
  put: <T>(path: string, payload?: unknown) =>
    mutate(apiFetch<T>(path, { method: 'PUT', body: payload ? JSON.stringify(payload) : undefined })),
  delete: <T>(path: string) => mutate(apiFetch<T>(path, { method: 'DELETE' })),
};
