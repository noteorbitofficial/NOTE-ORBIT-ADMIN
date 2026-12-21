import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Eye, Plus, QrCode, RefreshCw, Trash2, Upload } from 'lucide-react';
import { adminApi, adminDownloadCsv, adminUpload, formatDateTime, formatMoneyClient } from '../../utils/api';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Input,
  LoadingBlock,
  Modal,
  NoticeBox,
  PageHeader,
  Panel,
  SearchBar,
  Select,
  StatusText,
  Textarea,
  Toggle,
} from '../ui';

// ---------- PAYMENT MANAGEMENT ----------

interface PaymentRow {
  id: number;
  transactionId: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  amountCents: number;
  currency: string;
  method: string;
  gateway: string;
  utrReference: string;
  status: string;
  isDuplicate: boolean;
  verifiedByWebhook: boolean;
  gatewayResponse: Record<string, unknown>;
  reconciledAt: string | null;
  createdAt: string;
}

export function PaymentsView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [rows, setRows] = useState<PaymentRow[]>([]);
  const [webhooks, setWebhooks] = useState<{ id: number; idempotencyKey: string; gateway: string; eventType: string; signatureValid: boolean; processed: boolean; receivedAt: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [inspectRow, setInspectRow] = useState<PaymentRow | null>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [pRes, wRes] = await Promise.all([
        adminApi<{ payments: PaymentRow[] }>('/payments'),
        adminApi<{ webhooks: typeof webhooks }>('/webhooks'),
      ]);
      setRows(pRes.payments);
      setWebhooks(wRes.webhooks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load payments');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleReconcile = async (id: number) => {
    try {
      await adminApi(`/payments/${id}/reconcile`, { method: 'POST' });
      onToast('success', 'Payment record marked reconciled.');
      load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Reconciliation failed');
    }
  };

  const filtered = rows.filter((p) => {
    const q = search.toLowerCase();
    const mSearch = p.transactionId.toLowerCase().includes(q) || p.orderNumber.toLowerCase().includes(q) || p.utrReference.toLowerCase().includes(q) || p.customerName.toLowerCase().includes(q);
    return mSearch && (statusFilter === 'all' || p.status === statusFilter);
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payment Management"
        description="Audit transactions, inspect gateway payloads, reconcile payouts, and review idempotent webhook logs."
        actions={
          <Button variant="secondary" size="sm" onClick={() => adminDownloadCsv('payments')}>
            <Download className="w-4 h-4" />
            Export Payments
          </Button>
        }
      />
      {error && <ErrorBanner message={error} onRetry={load} />}
      <NoticeBox>
        Payment confirmation strictly requires a verified server-side gateway webhook signature or authenticated gateway API verification. Screenshots, client-submitted UTRs, and frontend redirects never trigger paid order fulfillment.
      </NoticeBox>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <SearchBar value={search} onChange={setSearch} placeholder="Search transaction, order, or UTR..." />
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            {['all', 'successful', 'pending', 'failed', 'refunded'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md capitalize ${
                  statusFilter === st ? 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-white shadow-sm' : 'text-[#64748B]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <LoadingBlock />
        ) : filtered.length === 0 ? (
          <EmptyState title="No matching transactions" description="Adjust your search or status filter." />
        ) : (
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]">
                  <th className="py-2.5 px-5 font-medium">Transaction ID</th>
                  <th className="py-2.5 px-3 font-medium">Order</th>
                  <th className="py-2.5 px-3 font-medium">Customer</th>
                  <th className="py-2.5 px-3 font-medium">Gateway</th>
                  <th className="py-2.5 px-3 font-medium">UTR / Ref</th>
                  <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr key={p.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60 last:border-0">
                    <td className="py-3 px-5 font-mono text-xs">{p.transactionId}</td>
                    <td className="py-3 px-3 font-mono text-xs text-[#172554] dark:text-blue-400">{p.orderNumber}</td>
                    <td className="py-3 px-3 text-xs">{p.customerName}</td>
                    <td className="py-3 px-3 text-xs uppercase text-[#64748B]">{p.gateway}</td>
                    <td className="py-3 px-3 font-mono text-xs text-[#64748B]">{p.utrReference || '—'}</td>
                    <td className="py-3 px-3 text-right tabular-nums font-medium">{formatMoneyClient(p.amountCents, p.currency)}</td>
                    <td className="py-3 px-3"><StatusText status={p.status} /></td>
                    <td className="py-3 px-5 text-right">
                      <div className="inline-flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setInspectRow(p)} aria-label="Inspect payload">
                          <Eye className="w-3.5 h-3.5" />
                        </Button>
                        {!p.reconciledAt && p.status === 'successful' && (
                          <Button size="sm" variant="ghost" onClick={() => handleReconcile(p.id)} aria-label="Reconcile payment">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Webhook Events Log" subtitle="Idempotent server-side event processing audit">
        <div className="overflow-x-auto -mx-5">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B]">
                <th className="py-2 px-5 font-medium">Idempotency Key</th>
                <th className="py-2 px-3 font-medium">Gateway</th>
                <th className="py-2 px-3 font-medium">Event</th>
                <th className="py-2 px-3 font-medium">Signature</th>
                <th className="py-2 px-3 font-medium">Processed</th>
                <th className="py-2 px-5 font-medium text-right">Received</th>
              </tr>
            </thead>
            <tbody>
              {webhooks.map((w) => (
                <tr key={w.id} className="border-b border-[#E2E8F0]/50 dark:border-[#1E293B]/50 last:border-0">
                  <td className="py-2.5 px-5 font-mono">{w.idempotencyKey}</td>
                  <td className="py-2.5 px-3 uppercase">{w.gateway}</td>
                  <td className="py-2.5 px-3 font-mono">{w.eventType}</td>
                  <td className="py-2.5 px-3">{w.signatureValid ? 'Valid HMAC' : 'Invalid'}</td>
                  <td className="py-2.5 px-3"><StatusText status={w.processed ? 'processed' : 'pending'} /></td>
                  <td className="py-2.5 px-5 text-right tabular-nums text-[#64748B]">{formatDateTime(w.receivedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Modal open={Boolean(inspectRow)} title={`Transaction ${inspectRow?.transactionId ?? ''}`} onClose={() => setInspectRow(null)}>
        {inspectRow && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div><p className="text-[#64748B]">Webhook Verified</p><p className="font-medium">{inspectRow.verifiedByWebhook ? 'Yes' : 'No (Pending verification)'}</p></div>
              <div><p className="text-[#64748B]">Duplicate Flag</p><p className="font-medium">{inspectRow.isDuplicate ? 'Potential duplicate' : 'Unique'}</p></div>
            </div>
            <div>
              <p className="text-[#64748B] mb-1">Gateway Response Payload</p>
              <pre className="rounded-lg bg-slate-950 text-slate-100 p-3 overflow-x-auto font-mono text-[11px]">
                {JSON.stringify(inspectRow.gatewayResponse, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ---------- PAYMENT GATEWAY SETTINGS ----------

interface GatewayConfig {
  id: number;
  gateway: string;
  displayName: string;
  isEnabled: boolean;
  mode: 'test' | 'live';
  publicKeyId: string;
  secretConfiguredEnv: string;
  secretConfigured: boolean;
  webhookEndpoint: string;
  currency: string;
  lastTestStatus: string;
  lastTestedAt: string | null;
}

export function GatewaysView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [gateways, setGateways] = useState<GatewayConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminApi<{ gateways: GatewayConfig[] }>('/gateways');
      setGateways(res.gateways);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load gateways');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const updateGateway = async (gw: GatewayConfig, patch: Partial<GatewayConfig>) => {
    try {
      await adminApi(`/gateways/${gw.gateway}`, { method: 'PUT', body: JSON.stringify(patch) });
      onToast('success', `${gw.displayName} settings updated.`);
      load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Update failed');
    }
  };

  const testGateway = async (gateway: string) => {
    setTesting(gateway);
    try {
      const res = await adminApi<{ configured: boolean; message: string }>(`/gateways/${gateway}/test`, { method: 'POST' });
      onToast(res.configured ? 'success' : 'error', res.message);
      load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Test failed');
    } finally {
      setTesting(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payment Gateway Settings"
        description="Modular adapter configuration for Razorpay, Cashfree, PhonePe, and custom providers."
      />
      <NoticeBox>
        Secret keys and webhook signing secrets are never stored in browser code or returned in API responses. Configure them server-side via environment variables in Settings → Secrets.
      </NoticeBox>
      {loading ? (
        <LoadingBlock />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {gateways.map((gw) => (
            <Panel
              key={gw.gateway}
              title={gw.displayName}
              subtitle={`Env secret: ${gw.secretConfiguredEnv} · ${gw.secretConfigured ? 'Detected' : 'Not configured'}`}
              action={<StatusText status={gw.lastTestStatus} />}
            >
              <div className="space-y-4">
                <Toggle
                  label="Enable Gateway"
                  description="Allow checkout orders to initiate through this adapter."
                  checked={gw.isEnabled}
                  onChange={(v) => updateGateway(gw, { isEnabled: v })}
                />
                <div className="grid grid-cols-2 gap-3">
                  <Select
                    label="Environment"
                    value={gw.mode}
                    onChange={(e) => updateGateway(gw, { mode: e.target.value as 'test' | 'live' })}
                    options={[{ value: 'test', label: 'Test / Sandbox' }, { value: 'live', label: 'Live Production' }]}
                  />
                  <Select
                    label="Currency"
                    value={gw.currency}
                    onChange={(e) => updateGateway(gw, { currency: e.target.value })}
                    options={[{ value: 'INR', label: 'INR (₹)' }, { value: 'USD', label: 'USD ($)' }]}
                  />
                </div>
                <Input
                  label="Public Key / Merchant ID"
                  defaultValue={gw.publicKeyId}
                  onBlur={(e) => e.target.value !== gw.publicKeyId && updateGateway(gw, { publicKeyId: e.target.value })}
                  placeholder="Optional public identifier"
                />
                <div>
                  <p className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">Webhook Endpoint</p>
                  <code className="block rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-mono text-[#0F172A] dark:text-[#F8FAFC]">
                    {gw.webhookEndpoint}
                  </code>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
                  <span className="text-xs text-[#64748B]">
                    {gw.lastTestedAt ? `Tested ${formatDateTime(gw.lastTestedAt)}` : 'Not tested yet'}
                  </span>
                  <Button size="sm" variant="secondary" loading={testing === gw.gateway} onClick={() => testGateway(gw.gateway)}>
                    <RefreshCw className="w-3.5 h-3.5" />
                    Test Connection
                  </Button>
                </div>
              </div>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- UPI QR CONFIGURATION ----------

interface UpiQrRow {
  id: number;
  label: string;
  upiId: string;
  merchantName: string;
  qrImageUrl: string;
  instructions: string;
  isEnabled: boolean;
  isDefault: boolean;
}

export function UpiQrView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [configs, setConfigs] = useState<UpiQrRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UpiQrRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UpiQrRow | null>(null);
  const [form, setForm] = useState({
    label: '',
    upiId: '',
    merchantName: '',
    qrImageUrl: '',
    instructions: '',
    isEnabled: true,
    isDefault: false,
  });

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminApi<{ configs: UpiQrRow[] }>('/upi-qr');
      setConfigs(res.configs);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load UPI QR configs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) await adminApi(`/upi-qr/${editing.id}`, { method: 'PUT', body: JSON.stringify(form) });
      else await adminApi('/upi-qr', { method: 'POST', body: JSON.stringify(form) });
      onToast('success', 'UPI QR configuration saved.');
      setModalOpen(false);
      load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Save failed');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="UPI QR Configuration"
        description="Manage merchant UPI QR displays for checkout instructions."
        actions={
          <Button
            size="sm"
            onClick={() => {
              setEditing(null);
              setForm({ label: '', upiId: '', merchantName: '', qrImageUrl: '', instructions: '', isEnabled: true, isDefault: false });
              setModalOpen(true);
            }}
          >
            <Plus className="w-4 h-4" />
            Add UPI QR
          </Button>
        }
      />

      <NoticeBox tone="warning">
        Manual UPI QR payments ALWAYS remain in <strong>Pending</strong> status until independently verified through a trusted bank or payment gateway confirmation mechanism. eBooks are never automatically delivered based only on a customer screenshot or submitted UTR number.
      </NoticeBox>

      {loading ? (
        <LoadingBlock />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {configs.map((c) => (
            <Panel
              key={c.id}
              title={c.label}
              subtitle={`${c.merchantName}${c.isDefault ? ' · Default' : ''}`}
              action={<StatusText status={c.isEnabled ? 'active' : 'draft'} />}
            >
              <div className="flex flex-col sm:flex-row gap-4">
                <div className="w-32 h-32 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-slate-50 dark:bg-slate-900 flex items-center justify-center shrink-0 overflow-hidden">
                  {c.qrImageUrl ? (
                    <img src={c.qrImageUrl} alt={c.label} className="w-full h-full object-contain" />
                  ) : (
                    <QrCode className="w-12 h-12 text-[#64748B]" />
                  )}
                </div>
                <div className="space-y-2 text-xs flex-1">
                  <p className="font-mono text-sm font-semibold text-[#172554] dark:text-blue-400">{c.upiId}</p>
                  <p className="text-[#475569] dark:text-[#CBD5E1]">{c.instructions}</p>
                  <div className="flex gap-2 pt-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setEditing(c);
                        setForm({ label: c.label, upiId: c.upiId, merchantName: c.merchantName, qrImageUrl: c.qrImageUrl, instructions: c.instructions, isEnabled: c.isEnabled, isDefault: c.isDefault });
                        setModalOpen(true);
                      }}
                    >
                      Edit
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(c)}>
                      <Trash2 className="w-3.5 h-3.5 text-red-500" />
                    </Button>
                  </div>
                </div>
              </div>
            </Panel>
          ))}
        </div>
      )}

      <Modal open={modalOpen} title={editing ? 'Edit UPI QR' : 'Add UPI QR'} onClose={() => setModalOpen(false)}>
        <form onSubmit={handleSave} className="space-y-4">
          <Input label="Label" required value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
          <Input label="UPI ID" required value={form.upiId} onChange={(e) => setForm({ ...form, upiId: e.target.value })} placeholder="merchant@bank" />
          <Input label="Merchant Name" required value={form.merchantName} onChange={(e) => setForm({ ...form, merchantName: e.target.value })} />
          <div className="space-y-2">
            <Input label="QR Image URL" value={form.qrImageUrl} onChange={(e) => setForm({ ...form, qrImageUrl: e.target.value })} />
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] text-xs font-medium cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Upload QR Image
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const res = await adminUpload(file, 'upi-qr');
                    if (res.url) setForm((f) => ({ ...f, qrImageUrl: res.url! }));
                    onToast('success', 'QR image uploaded.');
                  } catch (err) {
                    onToast('error', err instanceof Error ? err.message : 'Upload failed');
                  }
                }}
              />
            </label>
          </div>
          <Textarea label="Payment Instructions" rows={3} value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
          <Toggle label="Enable QR Payment" checked={form.isEnabled} onChange={(v) => setForm({ ...form, isEnabled: v })} />
          <Toggle label="Set as Default" checked={form.isDefault} onChange={(v) => setForm({ ...form, isDefault: v })} />
          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Configuration</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete UPI QR"
        message={`Delete "${deleteTarget?.label}"?`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleteTarget) return;
          await adminApi(`/upi-qr/${deleteTarget.id}`, { method: 'DELETE' });
          setDeleteTarget(null);
          onToast('success', 'UPI QR removed.');
          load();
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
