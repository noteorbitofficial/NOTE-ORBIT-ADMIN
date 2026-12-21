import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, Plus, Printer, ShieldCheck } from 'lucide-react';
import { adminApi, adminDownloadCsv, formatDateTime, formatMoneyClient } from '../../utils/api';
import {
  Button,
  Input,
  LoadingBlock,
  Modal,
  NoticeBox,
  PageHeader,
  Panel,
  Select,
  StatusText,
  Toggle,
} from '../ui';
import type { AdminUserInfo, SectionId } from '../../types';

// ---------- SALES REPORTS ----------

export function ReportsView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [data, setData] = useState<{
    summary: { grossRevenueCents: number; refundedCents: number; totalDiscountsCents: number; ordersCount: number };
    productSales: { title: string; sales: number; revenue: number; status: string }[];
    categorySales: { category: string; ebooks: number; sales: number; revenue: number }[];
    customerSales: { name: string; email: string; orders: number; spent: number }[];
    gatewayStats: { gateway: string; total: number; successful: number; failed: number; volume: number }[];
    couponPerformance: { code: string; usedCount: number; usageLimit: number | null; isActive: boolean }[];
  } | null>(null);

  useEffect(() => {
    adminApi<typeof data>('/reports').then(setData);
  }, []);

  if (!data) return <LoadingBlock label="Generating sales reports..." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Reports"
        description="Comprehensive revenue, product, category, customer, gateway, and coupon analytics."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => window.print()}><Printer className="w-3.5 h-3.5" />Print / PDF</Button>
            <Button size="sm" onClick={() => adminDownloadCsv('orders').then(() => onToast('success', 'CSV report downloaded.'))}><Download className="w-3.5 h-3.5" />Export CSV</Button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Gross Verified Revenue', value: formatMoneyClient(data.summary.grossRevenueCents) },
          { label: 'Refunded Volume', value: formatMoneyClient(data.summary.refundedCents) },
          { label: 'Coupon Discounts', value: formatMoneyClient(data.summary.totalDiscountsCents) },
          { label: 'Total Orders', value: String(data.summary.ordersCount) },
        ].map((k) => (
          <div key={k.label} className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
            <p className="text-xs text-[#64748B]">{k.label}</p>
            <p className="text-xl font-bold tabular-nums mt-2">{k.value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Panel title="Product-Wise Revenue (₹)">
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.productSales} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" strokeOpacity={0.5} vertical={false} />
                <XAxis dataKey="title" tick={{ fontSize: 10, fill: '#64748B' }} tickFormatter={(v: string) => v.slice(0, 14)} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(v: unknown) => [`₹${Number(v).toLocaleString('en-IN')}`, 'Revenue']} />
                <Bar dataKey="revenue" fill="#2563EB" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Payment Gateway Performance">
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]"><th className="py-2 px-5">Gateway</th><th className="py-2 px-3 text-right">Total</th><th className="py-2 px-3 text-right">OK</th><th className="py-2 px-3 text-right">Failed</th><th className="py-2 px-5 text-right">Volume</th></tr></thead>
              <tbody>
                {data.gatewayStats.map((g) => (
                  <tr key={g.gateway} className="border-b border-[#E2E8F0]/50 dark:border-[#1E293B]/50 last:border-0">
                    <td className="py-2.5 px-5 font-medium text-xs">{g.gateway}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-xs">{g.total}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-xs text-emerald-600">{g.successful}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-xs text-red-600">{g.failed}</td>
                    <td className="py-2.5 px-5 text-right tabular-nums font-medium text-xs">₹{g.volume.toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Panel title="Top Customers by Spend">
          <table className="w-full text-xs">
            <tbody>
              {data.customerSales.map((c) => (
                <tr key={c.email} className="border-b border-[#E2E8F0]/50 dark:border-[#1E293B]/50 last:border-0">
                  <td className="py-2.5"><p className="font-medium">{c.name}</p><p className="text-[#64748B]">{c.email}</p></td>
                  <td className="py-2.5 text-right tabular-nums">{c.orders} orders</td>
                  <td className="py-2.5 text-right tabular-nums font-semibold">₹{c.spent.toLocaleString('en-IN')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel title="Coupon Performance">
          <table className="w-full text-xs">
            <tbody>
              {data.couponPerformance.map((c) => (
                <tr key={c.code} className="border-b border-[#E2E8F0]/50 dark:border-[#1E293B]/50 last:border-0">
                  <td className="py-2.5 font-mono font-semibold">{c.code}</td>
                  <td className="py-2.5"><StatusText status={c.isActive ? 'active' : 'draft'} /></td>
                  <td className="py-2.5 text-right tabular-nums">{c.usedCount} / {c.usageLimit ?? '∞'} used</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </div>
  );
}

// ---------- UNIFIED WEBSITE SETTINGS HUB ----------

export function WebsiteSettingsHubView({ onNavigate }: { onNavigate: (id: SectionId) => void }) {
  const cards: { title: string; desc: string; target: SectionId }[] = [
    { title: 'General & Store', desc: 'Site identity, support email, phone, and storefront visibility.', target: 'website-management' },
    { title: 'Currency & Tax', desc: 'Default storefront currency, GST rate, and tax labels.', target: 'website-management' },
    { title: 'Payments & Gateways', desc: 'Razorpay, Cashfree, PhonePe adapters and webhook logs.', target: 'gateways' },
    { title: 'Email Notifications', desc: 'SMTP / Resend configuration and dynamic templates.', target: 'email-config' },
    { title: 'WhatsApp Cloud API', desc: 'Approved templates, opt-in enforcement, and delivery logs.', target: 'whatsapp-config' },
    { title: 'Digital Delivery', desc: 'Auto-delivery, expiry hours, download limits, and retries.', target: 'delivery-settings' },
    { title: 'Legal & Policies', desc: 'Privacy policy, terms, refund policy, and shipping policy pages.', target: 'pages' },
    { title: 'Security & RBAC', desc: 'Admin roles, rate limits, audit trail, and private PDF storage.', target: 'security' },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title="Website Settings" description="Unified hub linking every store, payment, channel, and compliance configuration." />
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => (
          <button
            key={c.title}
            type="button"
            onClick={() => onNavigate(c.target)}
            className="text-left bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5 hover:border-[#2563EB] transition-colors"
          >
            <p className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">{c.title}</p>
            <p className="text-xs text-[#64748B] mt-1.5 leading-relaxed">{c.desc}</p>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- ADMIN USERS & PERMISSIONS ----------

export function AdminUsersView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [users, setUsers] = useState<{ id: number; email: string; name: string; roleId: number; roleName: string; status: string; lastLoginAt: string | null }[]>([]);
  const [roles, setRoles] = useState<{ id: number; key: string; name: string; description: string; permissions: string[] }[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', phone: '', roleId: '' });

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminApi<{ users: typeof users; roles: typeof roles }>('/users');
      setUsers(res.users);
      setRoles(res.roles);
      if (!form.roleId && res.roles[0]) setForm((f) => ({ ...f, roleId: String(res.roles[0].id) }));
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load team');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  return (
    <div className="space-y-6">
      <PageHeader title="Admin Users & Permissions" description="Server-enforced RBAC with 5 role tiers across NOTEORBIT modules." actions={<Button size="sm" onClick={() => setOpen(true)}><Plus className="w-4 h-4" />Invite Admin</Button>} />
      <Panel title="Team Members">
        {loading ? <LoadingBlock /> : (
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]"><th className="py-2.5 px-5">Admin</th><th className="py-2.5 px-3">Role</th><th className="py-2.5 px-3">Status</th><th className="py-2.5 px-3">Last Login</th><th className="py-2.5 px-5 text-right">Actions</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60 last:border-0">
                    <td className="py-3 px-5"><p className="font-medium">{u.name}</p><p className="text-xs text-[#64748B]">{u.email}</p></td>
                    <td className="py-3 px-3">
                      <Select value={String(u.roleId)} onChange={(e) => adminApi(`/users/${u.id}`, { method: 'PUT', body: JSON.stringify({ roleId: Number(e.target.value) }) }).then(() => { onToast('success', 'Role updated.'); load(); })} options={roles.map((r) => ({ value: String(r.id), label: r.name }))} />
                    </td>
                    <td className="py-3 px-3"><StatusText status={u.status} /></td>
                    <td className="py-3 px-3 text-xs tabular-nums text-[#64748B]">{formatDateTime(u.lastLoginAt)}</td>
                    <td className="py-3 px-5 text-right">
                      <Button size="sm" variant="ghost" onClick={() => adminApi(`/users/${u.id}`, { method: 'PUT', body: JSON.stringify({ status: u.status === 'active' ? 'suspended' : 'active' }) }).then(() => { onToast('success', 'Status updated.'); load(); })}>
                        {u.status === 'active' ? 'Suspend' : 'Activate'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel title="Role Permission Summary">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {roles.map((r) => (
            <div key={r.id} className="rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] p-4 space-y-1.5">
              <p className="font-semibold text-sm">{r.name}</p>
              <p className="text-xs text-[#64748B]">{r.description}</p>
              <p className="text-[11px] font-mono text-[#2563EB]">{r.permissions.join(', ')}</p>
            </div>
          ))}
        </div>
      </Panel>
      <Modal open={open} title="Invite Administrator" onClose={() => setOpen(false)}>
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); await adminApi('/users', { method: 'POST', body: JSON.stringify({ ...form, roleId: Number(form.roleId) }) }); setOpen(false); onToast('success', 'Administrator invited.'); load(); }}>
          <Input label="Full Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input label="Email Address" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <Input label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <Select label="Role" value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })} options={roles.map((r) => ({ value: String(r.id), label: r.name }))} />
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit">Add Admin</Button></div>
        </form>
      </Modal>
    </div>
  );
}

// ---------- ADMIN PROFILE ----------

export function AdminProfileView({ admin, onUpdated, onToast }: { admin: AdminUserInfo; onUpdated: () => void; onToast: (t: 'success' | 'error', m: string) => void }) {
  const [name, setName] = useState(admin.name);
  const [phone, setPhone] = useState(admin.phone);
  const [saving, setSaving] = useState(false);

  return (
    <div className="space-y-6">
      <PageHeader title="Admin Profile" description="Manage your personal details, role summary, and security preferences." />
      <Panel title="Account Details">
        <div className="flex flex-col sm:flex-row gap-6 items-start">
          <img
            src={admin.avatarUrl || '/src/assets/images/avatar_admin_profile_1797837478660.jpg'}
            alt={admin.name}
            className="w-20 h-20 rounded-xl object-cover border border-[#E2E8F0] dark:border-[#1E293B]"
          />
          <form
            className="flex-1 w-full space-y-4 max-w-lg"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                await adminApi('/profile', { method: 'PUT', body: JSON.stringify({ name, phone, avatarUrl: admin.avatarUrl }) });
                onToast('success', 'Profile updated.');
                onUpdated();
              } finally {
                setSaving(false);
              }
            }}
          >
            <Input label="Full Name" value={name} onChange={(e) => setName(e.target.value)} />
            <Input label="Email (managed via Google Sign-In)" value={admin.email} disabled />
            <Input label="Phone Number" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <Input label="Assigned Role" value={admin.roleName} disabled />
            <Button type="submit" loading={saving}>Update Profile</Button>
          </form>
        </div>
      </Panel>
    </div>
  );
}

// ---------- SECURITY SETTINGS ----------

export function SecurityView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [logs, setLogs] = useState<{ id: number; actorEmail: string; actorRole: string; action: string; resourceType: string; createdAt: string }[]>([]);
  const [cfg, setCfg] = useState({ sessionTimeoutMinutes: 60, maxLoginAttempts: 5, rateLimitPerMinute: 120, requireVerifiedWebhookForDelivery: true, privatePdfAccessOnly: true });
  useEffect(() => {
    adminApi<{ logs: typeof logs }>('/audit-logs').then((r) => setLogs(r.logs)).catch(() => {});
    adminApi<{ settings: Record<string, Record<string, unknown>> }>('/settings').then((r) => {
      if (r.settings.security) setCfg((p) => ({ ...p, ...(r.settings.security as typeof p) }));
    }).catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader title="Security Settings" description="Authentication enforcement, RBAC policies, payment verification rules, and audit trail." />
      <NoticeBox>
        <div className="flex items-center gap-2 font-medium mb-1"><ShieldCheck className="w-4 h-4 text-[#14B8A6]" />Active Protections</div>
        Cryptographic Firebase ID token verification protects every admin API route. SQL queries are parameterized via Drizzle ORM. Original PDFs are confined to private storage, and webhook signatures are verified via constant-time HMAC-SHA256.
      </NoticeBox>
      <Panel title="Policy Controls">
        <div className="space-y-4 max-w-2xl">
          <div className="grid grid-cols-3 gap-3">
            <Input label="Session Timeout (min)" type="number" value={String(cfg.sessionTimeoutMinutes)} onChange={(e) => setCfg({ ...cfg, sessionTimeoutMinutes: Number(e.target.value) })} />
            <Input label="Max Login Attempts" type="number" value={String(cfg.maxLoginAttempts)} onChange={(e) => setCfg({ ...cfg, maxLoginAttempts: Number(e.target.value) })} />
            <Input label="API Rate Limit / min" type="number" value={String(cfg.rateLimitPerMinute)} onChange={(e) => setCfg({ ...cfg, rateLimitPerMinute: Number(e.target.value) })} />
          </div>
          <Toggle label="Require Verified Webhook for Delivery" checked={cfg.requireVerifiedWebhookForDelivery} onChange={(v) => setCfg({ ...cfg, requireVerifiedWebhookForDelivery: v })} />
          <Toggle label="Private PDF Storage Enforcement" checked={cfg.privatePdfAccessOnly} onChange={(v) => setCfg({ ...cfg, privatePdfAccessOnly: v })} />
          <Button onClick={async () => { await adminApi('/settings/security', { method: 'PUT', body: JSON.stringify(cfg) }); onToast('success', 'Security policies updated.'); }}>Save Policies</Button>
        </div>
      </Panel>
      <Panel title="Security Audit Logs">
        <div className="overflow-x-auto -mx-5">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B]"><th className="py-2 px-5">Action</th><th className="py-2 px-3">Actor</th><th className="py-2 px-3">Role</th><th className="py-2 px-3">Resource</th><th className="py-2 px-5 text-right">Time</th></tr></thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className="border-b border-[#E2E8F0]/50 dark:border-[#1E293B]/50 last:border-0">
                  <td className="py-2.5 px-5 font-mono">{l.action}</td>
                  <td className="py-2.5 px-3">{l.actorEmail}</td>
                  <td className="py-2.5 px-3">{l.actorRole}</td>
                  <td className="py-2.5 px-3">{l.resourceType}</td>
                  <td className="py-2.5 px-5 text-right tabular-nums text-[#64748B]">{formatDateTime(l.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
