import type { User } from './types';

const inferredApiBase = typeof window !== 'undefined'
  ? `${window.location.protocol}//${window.location.hostname}:4000`
  : 'http://localhost:4000';
const configuredApiBase = process.env.NEXT_PUBLIC_API_URL?.trim();
const deployedApiBase = 'https://uspace-ubq2.onrender.com';
const browserApiBase = typeof window !== 'undefined' ? inferredApiBase : undefined;
const isLocalAlias = typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
  configuredApiBase &&
  /:\/\/(localhost|127\.0\.0\.1)(?::\d+)?$/i.test(configuredApiBase);
const isDeployedWeb = typeof window !== 'undefined' && window.location.hostname === 'wespc.vercel.app';
export const API_BASE = isDeployedWeb
  ? deployedApiBase
  : isLocalAlias
    ? browserApiBase!
    : configuredApiBase ?? browserApiBase ?? inferredApiBase;

// The access token lives ONLY in memory (never localStorage). The refresh token is an httpOnly cookie.
let accessToken: string | null = null;
export const setToken = (t: string | null) => { accessToken = t; };
export const getToken = () => accessToken;

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type Query = Record<string, string | number | null | undefined>;
type Opts = { method?: string; body?: unknown; query?: Query };
type ApiEnvelope = { data?: unknown; error?: { code?: unknown; message?: unknown; details?: unknown } };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

async function readEnvelope(res: Response): Promise<ApiEnvelope | null> {
  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('/json') && !contentType.includes('+json')) return null;
  try {
    const body: unknown = await res.json();
    return isRecord(body) ? body as ApiEnvelope : null;
  } catch {
    return null;
  }
}

function fallbackMessage(status: number): string {
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'You do not have permission to do that.';
  if (status === 404) return 'The requested item could not be found.';
  if (status === 409) return 'This action conflicts with the latest data. Refresh and try again.';
  if (status === 413) return 'This request is too large.';
  if (status === 429) return 'Too many requests. Wait a moment and try again.';
  if (status >= 500) return 'The service is temporarily unavailable. Please try again.';
  return 'The request could not be completed. Please try again.';
}

async function errorFromResponse(res: Response): Promise<ApiError> {
  const envelope = await readEnvelope(res);
  const bodyError = envelope?.error;
  return new ApiError(
    res.status,
    typeof bodyError?.code === 'string' ? bodyError.code : 'HTTP_ERROR',
    typeof bodyError?.message === 'string' ? bodyError.message : fallbackMessage(res.status),
    bodyError?.details,
  );
}

function invalidResponseError(): ApiError {
  return new ApiError(0, 'INVALID_RESPONSE', 'The server returned an invalid response. Please try again.');
}

function networkError(): ApiError {
  return new ApiError(0, 'NETWORK_ERROR', 'Could not connect to the service. Check your connection and try again.');
}

export async function fetchResponse(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw networkError();
  }
}

// Single-flight: refresh tokens rotate and are single-use, so concurrent refreshes would trip reuse detection.
let refreshing: Promise<User | null> | null = null;
const notifyAuthLost = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('couples-auth-lost'));
};
export function tryRefresh(): Promise<User | null> {
  if (!refreshing) {
    refreshing = (async () => {
      const res = await fetchResponse(`${API_BASE}/api/v1/auth/refresh`, { method: 'POST', credentials: 'include' });
      if (res.status === 401) { setToken(null); notifyAuthLost(); return null; }
      if (!res.ok) throw await errorFromResponse(res);
      const envelope = await readEnvelope(res);
      if (!envelope || !isRecord(envelope.data) || typeof envelope.data.accessToken !== 'string' || !isRecord(envelope.data.user)) {
        throw invalidResponseError();
      }
      setToken(envelope.data.accessToken);
      return envelope.data.user as User;
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

async function send(path: string, o: Opts): Promise<Response> {
  let url: URL;
  try {
    url = new URL(`${API_BASE}/api/v1${path}`);
  } catch {
    throw new ApiError(0, 'API_CONFIG', 'The service address is invalid. Refresh the page or contact support.');
  }
  for (const [k, v] of Object.entries(o.query ?? {})) if (v != null) url.searchParams.set(k, String(v));
  const headers: Record<string, string> = {};
  if (o.body !== undefined) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  return fetchResponse(url, { method: o.method ?? 'GET', credentials: 'include', headers, body: o.body !== undefined ? JSON.stringify(o.body) : undefined });
}

export async function api<T = unknown>(path: string, o: Opts = {}): Promise<T> {
  if (!accessToken && !path.startsWith('/auth/') && !(await tryRefresh())) {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Your session has expired. Please sign in again.');
  }
  let res = await send(path, o);
  if (res.status === 401 && !path.startsWith('/auth/')) {
    if (await tryRefresh()) res = await send(path, o);
    else throw await errorFromResponse(res);
  }
  if (res.status === 204) return undefined as T;
  if (!res.ok) throw await errorFromResponse(res);
  const envelope = await readEnvelope(res);
  if (!envelope || !Object.prototype.hasOwnProperty.call(envelope, 'data')) throw invalidResponseError();
  return envelope.data as T;
}
