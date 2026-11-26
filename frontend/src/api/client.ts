export interface ApiErrorBody { code: string; message: string; details?: any }

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) {
    super(message);
    this.name = 'ApiError';
  }
}

const BASE = import.meta.env.VITE_API_BASE_URL ?? '/api';

export async function request<T>(path: string, init?: RequestInit): Promise<{ data: T; meta: Record<string, any> }> {
  let res: Response;
  try {
    // For FormData the browser must set the multipart boundary itself.
    const headers = init?.body instanceof FormData ? init.headers : { 'Content-Type': 'application/json', ...init?.headers };
    res = await fetch(`${BASE}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection and try again.');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success) {
    const err: ApiErrorBody = body?.error ?? { code: 'UNKNOWN', message: 'Unexpected server response' };
    throw new ApiError(res.status, err.code, err.message, err.details);
  }
  const { success: _s, data, ...meta } = body;
  return { data: data as T, meta };
}
