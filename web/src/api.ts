export class ApiError extends Error {
  status: number;
  body: Record<string, unknown>;
  constructor(status: number, body: Record<string, unknown>) {
    super(typeof body.message === 'string' ? body.message : '请求失败');
    this.status = status;
    this.body = body;
  }
}

const TOKEN = 'hecang_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN, token);
  else localStorage.removeItem(TOKEN);
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(path, { ...init, headers });
  if (res.status === 401 && !path.startsWith('/api/auth/login')) {
    setToken(null);
    if (!location.pathname.startsWith('/login')) location.assign('/login');
    throw new ApiError(401, { message: '请先登录' });
  }
  const text = await res.text();
  const json = text && (res.headers.get('content-type') || '').includes('json');
  const body = json ? JSON.parse(text) as Record<string, unknown> : { message: text };
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}

export async function download(path: string): Promise<void> {
  const headers = new Headers();
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(path, { headers });
  if (res.status === 401) {
    setToken(null);
    location.assign('/login');
    throw new ApiError(401, { message: '请先登录' });
  }
  if (!res.ok) throw new ApiError(res.status, { message: '下载失败' });
  const blob = await res.blob();
  const dispo = res.headers.get('Content-Disposition') || '';
  const match = /filename\*=UTF-8''([^;]+)/.exec(dispo);
  const name = match ? decodeURIComponent(match[1]) : 'download.xlsx';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
