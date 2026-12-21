import { authFetch } from '../lib/firebase';

export function paginate<T>(items: T[], page: number, pageSize: number): { items: T[]; total: number; page: number; totalPages: number } {
  const safeSize = Math.max(1, Math.min(100, pageSize));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const safePage = Math.max(1, Math.min(totalPages, page));
  const start = (safePage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    total,
    page: safePage,
    totalPages,
  };
}

export async function adminApi<T = Record<string, unknown>>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const resp = await authFetch(`/api/admin${path}`, options);
  const text = await resp.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || `HTTP ${resp.status}` };
  }
  if (!resp.ok) {
    const errMsg = (data as { error?: string })?.error || `Request failed (${resp.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export async function adminUpload(file: File, folder = 'general') {
  const form = new FormData();
  form.append('file', file);
  form.append('folder', folder);
  const resp = await authFetch('/api/admin/upload', {
    method: 'POST',
    body: form,
  });
  const data = await resp.json();
  if (!resp.ok) throw new Error(data.error || 'Upload failed');
  return data as { url: string | null; privateStorageKey: string | null; media: { id: number; originalName: string; sizeBytes: number } };
}

export async function adminDownloadCsv(resource: 'orders' | 'customers' | 'payments' | 'ebooks') {
  const resp = await authFetch(`/api/admin/export/${resource}`);
  if (!resp.ok) throw new Error('Failed to export CSV');
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `noteorbit-${resource}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function formatMoneyClient(cents: number, currency = 'INR'): string {
  const symbol = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '₹';
  const val = cents / 100;
  return `${symbol}${val.toLocaleString('en-IN', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDateShort(input?: string | Date | null): string {
  if (!input) return '—';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(input?: string | Date | null): string {
  if (!input) return '—';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
