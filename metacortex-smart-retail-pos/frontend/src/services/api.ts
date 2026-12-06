import { handleStandaloneRequest, StandaloneApiError } from './standaloneApi';

const API_BASE = import.meta.env.VITE_API_URL || '/api';
const IS_STANDALONE_DEMO =
  import.meta.env.VITE_STANDALONE_DEMO === 'true' ||
  (typeof __STANDALONE_DEMO__ !== 'undefined' && __STANDALONE_DEMO__ === true);

export class ApiError extends Error {
  status: number;
  code: string;
  isNetworkError: boolean;

  constructor(message: string, status = 0, code = 'API_ERROR', isNetworkError = false) {
    super(message);
    this.status = status;
    this.code = code;
    this.isNetworkError = isNetworkError;
  }
}

function getToken(): string | null {
  try {
    const raw = localStorage.getItem('nexo7-auth');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.state?.token ?? null;
  } catch {
    return null;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (IS_STANDALONE_DEMO) {
    try {
      const parsedBody =
        typeof options.body === 'string' ? JSON.parse(options.body) : undefined;
      return await handleStandaloneRequest<T>(options.method || 'GET', path, parsedBody);
    } catch (err) {
      if (err instanceof StandaloneApiError) {
        throw new ApiError(err.message, err.status, err.code, false);
      }
      throw new ApiError(err instanceof Error ? err.message : 'Demo error', 500);
    }
  }

  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError('Network unreachable. Working in offline mode.', 0, 'NETWORK_ERROR', true);
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('text/csv')) {
    if (!response.ok) {
      throw new ApiError('Failed to export CSV report', response.status);
    }
    return (await response.text()) as unknown as T;
  }

  const json = await response.json().catch(() => ({}));
  if (!response.ok || json.success === false) {
    const message = json?.error?.message || json?.message || `Request failed (${response.status})`;
    const code = json?.error?.code || 'REQUEST_FAILED';
    throw new ApiError(message, response.status, code, false);
  }

  return json.data as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path, { method: 'GET' }),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body !== undefined ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PUT', body: body !== undefined ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PATCH', body: body !== undefined ? JSON.stringify(body) : undefined }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};
