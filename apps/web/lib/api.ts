export const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';
export function getToken() { return typeof window === 'undefined' ? '' : window.localStorage.getItem('delta_access_token') || ''; }
export async function apiRequest(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  const token = getToken(); if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${API}${path}`, { ...options, headers, cache: 'no-store' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || `API 錯誤 (${response.status})`);
  return data;
}
