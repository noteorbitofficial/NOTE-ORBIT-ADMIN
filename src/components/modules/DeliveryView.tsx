import React, { useEffect, useState } from 'react';
import { RefreshCw, RotateCcw, Send, ShieldX } from 'lucide-react';
import { adminApi, formatDateTime } from '../../utils/api';
import {
  Button,
  Input,
  LoadingBlock,
  NoticeBox,
  PageHeader,
  Panel,
  StatusText,
  Textarea,
  Toggle,
} from '../ui';

// ---------- EMAIL CONFIG & HISTORY ----------

interface EmailTpl {
  id: number;
  key: string;
  name: string;
  subject: string;
  body: string;
  isActive: boolean;
}

interface EmailLog {
  id: number;
  recipient: string;
  subject: string;
  templateKey: string;
  status: string;
  errorDetails: string;
  retryCount: number;
  sentAt: string;
}

export function EmailConfigView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [templates, setTemplates] = useState<EmailTpl[]>([]);
  const [configured, setConfigured] = useState(false);
  const [selected, setSelected] = useState<EmailTpl | null>(null);
  const [testTo, setTestTo] = useState('noteorbit.official@gmail.com');
  const [settings, setSettings] = useState({ provider: 'resend', senderName: 'NOTEORBIT Orders', senderEmail: 'orders@noteorbit.store', smtpHost: '', smtpPort: 587 });

  const load = async () => {
    const [eRes, sRes] = await Promise.all([
      adminApi<{ templates: EmailTpl[]; configured: boolean }>('/email'),
      adminApi<{ settings: Record<string, Record<string, unknown>> }>('/settings'),
    ]);
    setTemplates(eRes.templates);
    setConfigured(eRes.configured);
    if (eRes.templates[0] && !selected) setSelected(eRes.templates[0]);
    if (sRes.settings.email) setSettings((prev) => ({ ...prev, ...(sRes.settings.email as typeof prev) }));
  };
  useEffect(() => { load(); }, []);

  return (
    <div className="space-y-6">
      <PageHeader title="Email Configuration" description="Configure SMTP or Resend delivery and edit transactional templates with dynamic variables." />
      <NoticeBox tone={configured ? 'info' : 'warning'}>
        {configured
          ? 'Email credentials detected in server environment. Live emails can be dispatched.'
          : 'Email provider credentials are not yet configured. Add RESEND_API_KEY (or SMTP_HOST / SMTP_USER / SMTP_PASS) in Settings → Secrets before live delivery.'}
      </NoticeBox>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Panel title="Provider Settings">
          <div className="space-y-4">
            <Input label="Sender Name" value={settings.senderName} onChange={(e) => setSettings({ ...settings, senderName: e.target.value })} />
            <Input label="Sender Email" value={settings.senderEmail} onChange={(e) => setSettings({ ...settings, senderEmail: e.target.value })} />
            <div className="grid grid-cols-2 gap-3">
              <Input label="SMTP Host (optional)" value={settings.smtpHost} onChange={(e) => setSettings({ ...settings, smtpHost: e.target.value })} placeholder="smtp.example.com" />
              <Input label="SMTP Port" type="number" value={String(settings.smtpPort)} onChange={(e) => setSettings({ ...settings, smtpPort: Number(e.target.value) })} />
            </div>
            <Button onClick={async () => { await adminApi('/settings/email', { method: 'PUT', body: JSON.stringify(settings) }); onToast('success', 'Email configuration saved.'); }}>Save Email Settings</Button>
          </div>
        </Panel>

        <Panel title="Send Test Email">
          <div className="space-y-4">
            <Input label="Recipient Email" type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
            <Button
              variant="secondary"
              onClick={async () => {
                const res = await adminApi<{ sent: boolean; error?: string }>('/email/test', { method: 'POST', body: JSON.stringify({ to: testTo }) });
                onToast(res.sent ? 'success' : 'error', res.sent ? 'Test email sent!' : res.error || 'Email failed');
              }}
            >
              <Send className="w-4 h-4" />
              Send Test Email
            </Button>
            <p className="text-xs text-[#64748B]">Supported merge variables: <code className="font-mono">{'{{customer_name}}'}</code>, <code className="font-mono">{'{{order_id}}'}</code>, <code className="font-mono">{'{{ebook_name}}'}</code>, <code className="font-mono">{'{{download_link}}'}</code>, <code className="font-mono">{'{{order_amount}}'}</code></p>
          </div>
        </Panel>
      </div>

      <Panel title="Transactional Email Templates">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="space-y-1">
            {templates.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setSelected(t)}
                className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  selected?.key === t.key ? 'bg-[#172554] text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t.name}
              </button>
            ))}
          </div>
          {selected && (
            <div className="lg:col-span-2 space-y-4">
              <Input label="Subject Line" value={selected.subject} onChange={(e) => setSelected({ ...selected, subject: e.target.value })} />
              <Textarea label="Template Body" rows={6} value={selected.body} onChange={(e) => setSelected({ ...selected, body: e.target.value })} />
              <Button onClick={async () => { await adminApi(`/email/templates/${selected.key}`, { method: 'PUT', body: JSON.stringify({ subject: selected.subject, body: selected.body }) }); onToast('success', `${selected.name} saved.`); load(); }}>
                Save Template
              </Button>
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}

export function EmailHistoryView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [logs, setLogs] = useState<EmailLog[]>([]);
  const [loading, setLoading] = useState(true);
  const load = async () => { setLoading(true); try { const r = await adminApi<{ logs: EmailLog[] }>('/email'); setLogs(r.logs); } finally { setLoading(false); } };
  useEffect(() => { load(); }, []);
  return (
    <div className="space-y-6">
      <PageHeader title="Email Delivery History" description="Inspect sent and failed emails with error diagnostics and retry controls." actions={<Button variant="secondary" size="sm" onClick={load}><RefreshCw className="w-3.5 h-3.5" />Refresh</Button>} />
      <Panel>
        {loading ? <LoadingBlock /> : (
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]">
                  <th className="py-2.5 px-5 font-medium">Recipient</th>
                  <th className="py-2.5 px-3 font-medium">Subject</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 font-medium">Error</th>
                  <th className="py-2.5 px-3 font-medium">Sent</th>
                  <th className="py-2.5 px-5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60 last:border-0">
                    <td className="py-3 px-5 text-xs">{l.recipient}</td>
                    <td className="py-3 px-3 text-xs font-medium">{l.subject}</td>
                    <td className="py-3 px-3"><StatusText status={l.status} /></td>
                    <td className="py-3 px-3 text-xs text-red-600 max-w-[220px] truncate">{l.errorDetails || '—'}</td>
                    <td className="py-3 px-3 text-xs tabular-nums text-[#64748B]">{formatDateTime(l.sentAt)}</td>
                    <td className="py-3 px-5 text-right">
                      {l.status === 'failed' && (
                        <Button size="sm" variant="ghost" onClick={async () => { const r = await adminApi<{ sent: boolean; error?: string }>(`/email/logs/${l.id}/retry`, { method: 'POST' }); onToast(r.sent ? 'success' : 'error', r.sent ? 'Email resent.' : r.error || 'Still failing'); load(); }}>
                          <RotateCcw className="w-3.5 h-3.5" />Retry
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

// ---------- WHATSAPP CONFIG & HISTORY ----------

export function WhatsAppConfigView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [templates, setTemplates] = useState<{ id: number; key: string; name: string; body: string; language: string; approvalStatus: string }[]>([]);
  const [configured, setConfigured] = useState(false);
  const [phone, setPhone] = useState('+91 98201 44120');
  const [settings, setSettings] = useState({ enabled: true, phoneNumberId: '', webhookUrl: '/api/webhooks/whatsapp', optInRequired: true });

  const load = async () => {
    const [wRes, sRes] = await Promise.all([
      adminApi<{ templates: typeof templates; configured: boolean }>('/whatsapp'),
      adminApi<{ settings: Record<string, Record<string, unknown>> }>('/settings'),
    ]);
    setTemplates(wRes.templates);
    setConfigured(wRes.configured);
    if (sRes.settings.whatsapp) setSettings((prev) => ({ ...prev, ...(sRes.settings.whatsapp as typeof prev) }));
  };
  useEffect(() => { load(); }, []);

  return (
    <div className="space-y-6">
      <PageHeader title="WhatsApp Configuration" description="Official Meta WhatsApp Business Cloud API integration and approved templates." />
      <NoticeBox tone={configured ? 'info' : 'warning'}>
        {configured
          ? 'WhatsApp Business Cloud API credentials detected.'
          : 'Configure WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN in Settings → Secrets before dispatching live WhatsApp messages. Respect customer opt-in requirements.'}
      </NoticeBox>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Panel title="Cloud API Settings">
          <div className="space-y-4">
            <Toggle label="Enable WhatsApp Notifications" checked={settings.enabled} onChange={(v) => setSettings({ ...settings, enabled: v })} />
            <Toggle label="Require Customer Opt-In" checked={settings.optInRequired} onChange={(v) => setSettings({ ...settings, optInRequired: v })} />
            <Input label="Phone Number ID" value={settings.phoneNumberId} onChange={(e) => setSettings({ ...settings, phoneNumberId: e.target.value })} placeholder="From Meta Developer Console" />
            <Button onClick={async () => { await adminApi('/settings/whatsapp', { method: 'PUT', body: JSON.stringify(settings) }); onToast('success', 'WhatsApp settings saved.'); }}>Save Configuration</Button>
          </div>
        </Panel>
        <Panel title="Send Test WhatsApp Message">
          <div className="space-y-4">
            <Input label="Recipient Phone (with country code)" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <Button variant="secondary" onClick={async () => { const r = await adminApi<{ sent: boolean; error?: string }>('/whatsapp/test', { method: 'POST', body: JSON.stringify({ toPhone: phone }) }); onToast(r.sent ? 'success' : 'error', r.sent ? 'WhatsApp test sent!' : r.error || 'Failed'); }}>
              <Send className="w-4 h-4" />Send Test Message
            </Button>
          </div>
        </Panel>
      </div>
      <Panel title="Approved Message Templates">
        <div className="space-y-4">
          {templates.map((t) => (
            <div key={t.key} className="pb-4 border-b border-[#E2E8F0] dark:border-[#1E293B] last:border-0 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-sm">{t.name}</span>
                <StatusText status={t.approvalStatus} />
              </div>
              <Textarea rows={2} defaultValue={t.body} onBlur={(e) => adminApi(`/whatsapp/templates/${t.key}`, { method: 'PUT', body: JSON.stringify({ body: e.target.value }) }).then(() => onToast('success', 'Template updated.'))} />
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

export function WhatsAppHistoryView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [logs, setLogs] = useState<{ id: number; recipientPhone: string; messageType: string; content: string; status: string; errorDetails: string; sentAt: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const load = async () => { setLoading(true); try { const r = await adminApi<{ logs: typeof logs }>('/whatsapp'); setLogs(r.logs); } finally { setLoading(false); } };
  useEffect(() => { load(); }, []);
  return (
    <div className="space-y-6">
      <PageHeader title="WhatsApp Message History" description="Track Cloud API message delivery status, errors, and retries." actions={<Button variant="secondary" size="sm" onClick={load}><RefreshCw className="w-3.5 h-3.5" />Refresh</Button>} />
      <Panel>
        {loading ? <LoadingBlock /> : (
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]">
                  <th className="py-2.5 px-5 font-medium">Phone</th>
                  <th className="py-2.5 px-3 font-medium">Type</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 font-medium">Error</th>
                  <th className="py-2.5 px-3 font-medium">Time</th>
                  <th className="py-2.5 px-5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60 last:border-0">
                    <td className="py-3 px-5 font-mono text-xs">{l.recipientPhone}</td>
                    <td className="py-3 px-3 text-xs">{l.messageType}</td>
                    <td className="py-3 px-3"><StatusText status={l.status} /></td>
                    <td className="py-3 px-3 text-xs text-red-600 max-w-[220px] truncate">{l.errorDetails || '—'}</td>
                    <td className="py-3 px-3 text-xs tabular-nums text-[#64748B]">{formatDateTime(l.sentAt)}</td>
                    <td className="py-3 px-5 text-right">
                      {l.status === 'failed' && (
                        <Button size="sm" variant="ghost" onClick={async () => { const r = await adminApi<{ sent: boolean; error?: string }>(`/whatsapp/logs/${l.id}/retry`, { method: 'POST' }); onToast(r.sent ? 'success' : 'error', r.sent ? 'Message retried.' : r.error || 'Still failing'); load(); }}>
                          <RotateCcw className="w-3.5 h-3.5" />Retry
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

// ---------- DELIVERY SETTINGS & TOKEN QUEUE ----------

export function DeliverySettingsView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [deliveries, setDeliveries] = useState<{ id: number; orderId: number; orderNumber: string; paymentStatus: string; customerName: string; customerEmail: string; status: string; emailSent: boolean; whatsappSent: boolean; retryCount: number; lastError: string }[]>([]);
  const [tokens, setTokens] = useState<{ id: number; orderId: number; orderNumber: string; ebookTitle: string; customerEmail: string; downloadsUsed: number; maxDownloads: number; expiresAt: string; revokedAt: string | null }[]>([]);
  const [cfg, setCfg] = useState({ autoDeliveryEnabled: true, linkExpiryHours: 72, maxDownloads: 5, emailDeliveryEnabled: true, whatsappDeliveryEnabled: true, maxRetryAttempts: 3 });

  const load = async () => {
    const [dRes, sRes] = await Promise.all([
      adminApi<{ deliveries: typeof deliveries; tokens: typeof tokens }>('/deliveries'),
      adminApi<{ settings: Record<string, Record<string, unknown>> }>('/settings'),
    ]);
    setDeliveries(dRes.deliveries);
    setTokens(dRes.tokens);
    if (sRes.settings.delivery) setCfg((p) => ({ ...p, ...(sRes.settings.delivery as typeof p) }));
  };
  useEffect(() => { load(); }, []);

  return (
    <div className="space-y-6">
      <PageHeader title="Delivery Settings & Queue" description="Automated, idempotent digital delivery triggered strictly after verified payment confirmation." />

      <NoticeBox>
        If email or WhatsApp delivery fails, the verified paid order stays intact and can be retried safely without charging the customer again. Unpaid orders can never generate download links.
      </NoticeBox>

      <Panel title="Automation Rules">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-4">
            <Toggle label="Enable Automatic Delivery" checked={cfg.autoDeliveryEnabled} onChange={(v) => setCfg({ ...cfg, autoDeliveryEnabled: v })} />
            <Toggle label="Email Delivery Channel" checked={cfg.emailDeliveryEnabled} onChange={(v) => setCfg({ ...cfg, emailDeliveryEnabled: v })} />
            <Toggle label="WhatsApp Delivery Channel" checked={cfg.whatsappDeliveryEnabled} onChange={(v) => setCfg({ ...cfg, whatsappDeliveryEnabled: v })} />
          </div>
          <div className="grid grid-cols-3 gap-3 content-start">
            <Input label="Expiry (hours)" type="number" value={String(cfg.linkExpiryHours)} onChange={(e) => setCfg({ ...cfg, linkExpiryHours: Number(e.target.value) })} />
            <Input label="Max Downloads" type="number" value={String(cfg.maxDownloads)} onChange={(e) => setCfg({ ...cfg, maxDownloads: Number(e.target.value) })} />
            <Input label="Max Retries" type="number" value={String(cfg.maxRetryAttempts)} onChange={(e) => setCfg({ ...cfg, maxRetryAttempts: Number(e.target.value) })} />
            <div className="col-span-3 pt-2">
              <Button onClick={async () => { await adminApi('/settings/delivery', { method: 'PUT', body: JSON.stringify(cfg) }); onToast('success', 'Delivery rules saved.'); }}>Save Delivery Settings</Button>
            </div>
          </div>
        </div>
      </Panel>

      <Panel title="Delivery Queue">
        <div className="overflow-x-auto -mx-5">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]">
                <th className="py-2.5 px-5 font-medium">Order</th>
                <th className="py-2.5 px-3 font-medium">Customer</th>
                <th className="py-2.5 px-3 font-medium">Channels</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium">Last Error</th>
                <th className="py-2.5 px-5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {deliveries.map((d) => (
                <tr key={d.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60 last:border-0">
                  <td className="py-3 px-5 font-mono text-xs">{d.orderNumber}</td>
                  <td className="py-3 px-3 text-xs">{d.customerName}</td>
                  <td className="py-3 px-3 text-xs text-[#64748B]">Email: {d.emailSent ? 'Sent' : 'No'} · WA: {d.whatsappSent ? 'Sent' : 'No'}</td>
                  <td className="py-3 px-3"><StatusText status={d.status} /></td>
                  <td className="py-3 px-3 text-xs text-red-600 max-w-[200px] truncate">{d.lastError || '—'}</td>
                  <td className="py-3 px-5 text-right">
                    <Button size="sm" variant="ghost" disabled={d.paymentStatus !== 'successful'} onClick={async () => { try { const r = await adminApi<{ emailSent: boolean; errors: string[] }>(`/deliveries/${d.orderId}/retry`, { method: 'POST' }); onToast(r.emailSent ? 'success' : 'error', r.emailSent ? 'Delivery retried.' : r.errors?.[0] || 'Channel unconfigured'); load(); } catch (err) { onToast('error', err instanceof Error ? err.message : 'Retry failed'); } }}>
                      <RotateCcw className="w-3.5 h-3.5" />Retry
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Active & Historical Download Tokens" subtitle="SHA-256 hashed time-limited tokens">
        <div className="overflow-x-auto -mx-5">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B]">
                <th className="py-2 px-5 font-medium">Order</th>
                <th className="py-2 px-3 font-medium">eBook</th>
                <th className="py-2 px-3 font-medium">Customer</th>
                <th className="py-2 px-3 font-medium">Downloads</th>
                <th className="py-2 px-3 font-medium">Expires</th>
                <th className="py-2 px-3 font-medium">Status</th>
                <th className="py-2 px-5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {tokens.map((t) => (
                <tr key={t.id} className="border-b border-[#E2E8F0]/50 dark:border-[#1E293B]/50 last:border-0">
                  <td className="py-2.5 px-5 font-mono">{t.orderNumber}</td>
                  <td className="py-2.5 px-3">{t.ebookTitle}</td>
                  <td className="py-2.5 px-3">{t.customerEmail}</td>
                  <td className="py-2.5 px-3 tabular-nums">{t.downloadsUsed} / {t.maxDownloads}</td>
                  <td className="py-2.5 px-3 tabular-nums text-[#64748B]">{formatDateTime(t.expiresAt)}</td>
                  <td className="py-2.5 px-3"><StatusText status={t.revokedAt ? 'revoked' : 'active'} /></td>
                  <td className="py-2.5 px-5 text-right">
                    {!t.revokedAt && (
                      <Button size="sm" variant="ghost" onClick={async () => { await adminApi(`/tokens/${t.id}/revoke`, { method: 'POST' }); onToast('success', 'Token revoked.'); load(); }}>
                        <ShieldX className="w-3.5 h-3.5 text-red-500" />Revoke
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
