import React, { useEffect, useState } from 'react';
import { Download, Eye, ShieldOff, UserCheck } from 'lucide-react';
import { adminApi, adminDownloadCsv, formatDateShort, formatDateTime, formatMoneyClient } from '../../utils/api';
import {
  Button,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  Modal,
  PageHeader,
  Pagination,
  Panel,
  SearchBar,
  StatusText,
} from '../ui';
import { paginate } from '../../utils/api';

interface CustomerRow {
  id: number;
  name: string;
  email: string;
  phone: string;
  status: 'active' | 'suspended';
  whatsappOptIn: boolean;
  totalOrders: number;
  totalSpentCents: number;
  createdAt: string;
}

interface CustomerProfile {
  customer: CustomerRow;
  orders: { id: number; orderNumber: string; status: string; totalCents: number; createdAt: string }[];
  payments: { id: number; transactionId: string; amountCents: number; status: string; gateway: string; createdAt: string }[];
  downloads: { id: number; downloadsUsed: number; maxDownloads: number; expiresAt: string; revokedAt: string | null }[];
}

export function CustomersView({
  onToast,
}: {
  onToast: (type: 'success' | 'error', text: string) => void;
}) {
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminApi<{ customers: CustomerRow[] }>('/customers');
      setRows(res.customers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load customers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const openProfile = async (id: number) => {
    try {
      setProfile(await adminApi<CustomerProfile>(`/customers/${id}`));
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load profile');
    }
  };

  const toggleSuspend = async (c: CustomerRow) => {
    const next = c.status === 'active' ? 'suspended' : 'active';
    try {
      await adminApi(`/customers/${c.id}/status`, { method: 'PUT', body: JSON.stringify({ status: next }) });
      onToast('success', `${c.name} is now ${next}.`);
      await load();
      if (profile?.customer.id === c.id) openProfile(c.id);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Action failed');
    }
  };

  const filtered = rows.filter(
    (c) =>
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.email.toLowerCase().includes(search.toLowerCase()) ||
      c.phone.includes(search),
  );
  const paged = paginate(filtered, page, 10);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer Management"
        description="View customer profiles, purchase history, download usage, and account status."
        actions={
          <Button variant="secondary" size="sm" onClick={() => adminDownloadCsv('customers')}>
            <Download className="w-4 h-4" />
            Export Customers
          </Button>
        }
      />

      {error && <ErrorBanner message={error} onRetry={load} />}

      <Panel>
        <div className="flex items-center justify-between gap-3 mb-4">
          <SearchBar value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search name, email, or phone..." />
        </div>

        {loading ? (
          <LoadingBlock />
        ) : paged.items.length === 0 ? (
          <EmptyState title="No customers found" description="Customers appear automatically after placing an order." />
        ) : (
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]">
                  <th className="py-2.5 px-5 font-medium">Customer</th>
                  <th className="py-2.5 px-3 font-medium">Phone</th>
                  <th className="py-2.5 px-3 font-medium">Joined</th>
                  <th className="py-2.5 px-3 font-medium text-right">Orders</th>
                  <th className="py-2.5 px-3 font-medium text-right">Spent</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paged.items.map((c) => (
                  <tr key={c.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60 last:border-0">
                    <td className="py-3 px-5">
                      <p className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">{c.name}</p>
                      <p className="text-xs text-[#64748B]">{c.email}</p>
                    </td>
                    <td className="py-3 px-3 text-xs tabular-nums text-[#64748B]">{c.phone || '—'}</td>
                    <td className="py-3 px-3 text-xs tabular-nums text-[#64748B]">{formatDateShort(c.createdAt)}</td>
                    <td className="py-3 px-3 text-right tabular-nums">{c.totalOrders}</td>
                    <td className="py-3 px-3 text-right tabular-nums font-medium">{formatMoneyClient(c.totalSpentCents)}</td>
                    <td className="py-3 px-3"><StatusText status={c.status} /></td>
                    <td className="py-3 px-5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button size="sm" variant="ghost" onClick={() => openProfile(c.id)}>
                          <Eye className="w-3.5 h-3.5" />
                          Profile
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => toggleSuspend(c)} aria-label={c.status === 'active' ? `Suspend ${c.name}` : `Reactivate ${c.name}`}>
                          {c.status === 'active' ? <ShieldOff className="w-3.5 h-3.5 text-red-500" /> : <UserCheck className="w-3.5 h-3.5 text-emerald-600" />}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={paged.page} totalPages={paged.totalPages} total={paged.total} onChange={setPage} />
      </Panel>

      <Modal open={Boolean(profile)} title={profile?.customer.name ?? 'Customer Profile'} onClose={() => setProfile(null)} wide>
        {profile && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-[#E2E8F0] dark:border-[#1E293B] text-xs">
              <div><p className="text-[#64748B]">Email</p><p className="font-medium mt-0.5">{profile.customer.email}</p></div>
              <div><p className="text-[#64748B]">Phone</p><p className="font-medium mt-0.5">{profile.customer.phone || '—'}</p></div>
              <div><p className="text-[#64748B]">Total Spent</p><p className="font-semibold tabular-nums mt-0.5">{formatMoneyClient(profile.customer.totalSpentCents)}</p></div>
              <div><p className="text-[#64748B]">WhatsApp Opt-In</p><p className="font-medium mt-0.5">{profile.customer.whatsappOptIn ? 'Yes' : 'No'}</p></div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[#64748B] mb-2">Order History ({profile.orders.length})</h4>
              <div className="space-y-1.5 text-xs">
                {profile.orders.map((o) => (
                  <div key={o.id} className="flex items-center justify-between py-2 border-b border-[#E2E8F0]/50 dark:border-[#1E293B]/50">
                    <span className="font-mono">{o.orderNumber}</span>
                    <StatusText status={o.status} />
                    <span className="tabular-nums font-medium">{formatMoneyClient(o.totalCents)}</span>
                  </div>
                ))}
                {profile.orders.length === 0 && <p className="text-[#94A3B8]">No orders placed yet.</p>}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[#64748B] mb-2">Download Tokens ({profile.downloads.length})</h4>
              <div className="space-y-1.5 text-xs">
                {profile.downloads.map((t) => (
                  <div key={t.id} className="flex items-center justify-between py-2 border-b border-[#E2E8F0]/50 dark:border-[#1E293B]/50">
                    <span className="tabular-nums">Used {t.downloadsUsed} / {t.maxDownloads}</span>
                    <span className="text-[#64748B]">Expires {formatDateTime(t.expiresAt)}</span>
                    <StatusText status={t.revokedAt ? 'revoked' : 'active'} />
                  </div>
                ))}
                {profile.downloads.length === 0 && <p className="text-[#94A3B8]">No download tokens issued yet.</p>}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
