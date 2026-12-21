import React, { useEffect, useState } from 'react';
import { Download, Eye, Mail, MessageSquare, Printer, RotateCcw } from 'lucide-react';
import { adminApi, adminDownloadCsv, formatDateTime, formatMoneyClient } from '../../utils/api';
import {
  Button,
  ConfirmDialog,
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

interface OrderRow {
  id: number;
  orderNumber: string;
  status: string;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  paymentMethod: string;
  paymentStatus: string;
  deliveryStatus: string;
  notes: string;
  createdAt: string;
  customer: { name: string; email: string; phone: string } | null;
  items: { id: number; titleSnapshot: string; unitPriceCents: number; quantity: number }[];
  payment: { transactionId: string; utrReference: string; gateway: string; verifiedByWebhook: boolean } | null;
}

interface OrderDetail {
  order: OrderRow;
  customer: { name: string; email: string; phone: string } | null;
  items: { id: number; titleSnapshot: string; unitPriceCents: number; quantity: number }[];
  payment: { transactionId: string; utrReference: string; gateway: string; status: string; verifiedByWebhook: boolean } | null;
  delivery: { status: string; emailSent: boolean; whatsappSent: boolean; lastError: string; retryCount: number } | null;
  history: { id: number; action: string; actorEmail: string; createdAt: string }[];
}

export function OrdersView({
  onToast,
}: {
  onToast: (type: 'success' | 'error', text: string) => void;
}) {
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [refundTarget, setRefundTarget] = useState<OrderRow | null>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminApi<{ orders: OrderRow[] }>('/orders');
      setRows(res.orders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load orders');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const openDetail = async (o: OrderRow) => {
    try {
      const res = await adminApi<OrderDetail>(`/orders/${o.id}`);
      setDetail(res);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to fetch order detail');
    }
  };

  const handleResendEmail = async (orderId: number) => {
    try {
      const res = await adminApi<{ emailSent: boolean; errors: string[] }>(`/orders/${orderId}/resend-email`, { method: 'POST' });
      if (res.emailSent) onToast('success', 'Delivery email dispatched.');
      else onToast('error', res.errors?.[0] || 'Email provider not configured.');
      load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Cannot resend email');
    }
  };

  const handleResendWa = async (orderId: number) => {
    try {
      const res = await adminApi<{ sent: boolean; error?: string }>(`/orders/${orderId}/resend-whatsapp`, { method: 'POST' });
      if (res.sent) onToast('success', 'WhatsApp message sent.');
      else onToast('error', res.error || 'WhatsApp API not configured.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Cannot send WhatsApp');
    }
  };

  const handleRefund = async () => {
    if (!refundTarget) return;
    try {
      await adminApi(`/orders/${refundTarget.id}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Admin-initiated refund from Orders Console' }),
      });
      onToast('success', `Order ${refundTarget.orderNumber} refunded and download tokens revoked.`);
      setRefundTarget(null);
      setDetail(null);
      load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Refund failed');
    }
  };

  const filtered = rows.filter((o) => {
    const q = search.toLowerCase();
    const matchesSearch =
      o.orderNumber.toLowerCase().includes(q) ||
      (o.customer?.name ?? '').toLowerCase().includes(q) ||
      (o.customer?.email ?? '').toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'all' || o.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const paged = paginate(filtered, page, 10);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Order Management"
        description="Inspect verified payments, download invoices, trigger delivery retries, and manage refunds."
        actions={
          <Button variant="secondary" size="sm" onClick={() => adminDownloadCsv('orders')}>
            <Download className="w-4 h-4" />
            Export Orders
          </Button>
        }
      />

      {error && <ErrorBanner message={error} onRetry={load} />}

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <SearchBar value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search order ID or customer..." />
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            {['all', 'pending', 'paid', 'delivered', 'failed', 'refunded'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => { setStatusFilter(st); setPage(1); }}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md capitalize ${
                  statusFilter === st
                    ? 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-white shadow-sm'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <LoadingBlock />
        ) : paged.items.length === 0 ? (
          <EmptyState title="No orders found" description="Try another status filter or search query." />
        ) : (
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]">
                  <th className="py-2.5 px-5 font-medium">Order ID</th>
                  <th className="py-2.5 px-3 font-medium">Customer</th>
                  <th className="py-2.5 px-3 font-medium">eBook</th>
                  <th className="py-2.5 px-3 font-medium">Method</th>
                  <th className="py-2.5 px-3 font-medium">Payment</th>
                  <th className="py-2.5 px-3 font-medium">Delivery</th>
                  <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paged.items.map((o) => (
                  <tr key={o.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60 last:border-0 hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-5 font-mono text-xs font-medium text-[#172554] dark:text-blue-400">
                      <div>{o.orderNumber}</div>
                      <div className="text-[11px] font-sans text-[#94A3B8]">{formatDateTime(o.createdAt)}</div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC]">{o.customer?.name ?? '—'}</div>
                      <div className="text-xs text-[#64748B]">{o.customer?.email ?? ''}</div>
                    </td>
                    <td className="py-3 px-3 text-xs text-[#475569] dark:text-[#CBD5E1] max-w-[180px] truncate">
                      {o.items.map((i) => i.titleSnapshot).join(', ') || '—'}
                    </td>
                    <td className="py-3 px-3 text-xs uppercase text-[#64748B]">{o.paymentMethod.replace('_', ' ')}</td>
                    <td className="py-3 px-3"><StatusText status={o.paymentStatus} /></td>
                    <td className="py-3 px-3"><StatusText status={o.deliveryStatus} /></td>
                    <td className="py-3 px-3 text-right tabular-nums font-medium">{formatMoneyClient(o.totalCents, o.currency)}</td>
                    <td className="py-3 px-5 text-right">
                      <Button size="sm" variant="ghost" onClick={() => openDetail(o)}>
                        <Eye className="w-3.5 h-3.5" />
                        Details
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={paged.page} totalPages={paged.totalPages} total={paged.total} onChange={setPage} />
      </Panel>

      <Modal open={Boolean(detail)} title={`Order ${detail?.order.orderNumber ?? ''}`} onClose={() => setDetail(null)} wide>
        {detail && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pb-4 border-b border-[#E2E8F0] dark:border-[#1E293B]">
              <div>
                <p className="text-xs text-[#64748B]">Customer</p>
                <p className="font-medium text-sm mt-0.5">{detail.customer?.name}</p>
                <p className="text-xs text-[#64748B]">{detail.customer?.email}</p>
                <p className="text-xs text-[#64748B]">{detail.customer?.phone}</p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Payment Verification</p>
                <div className="mt-1"><StatusText status={detail.order.paymentStatus} /></div>
                <p className="text-xs font-mono text-[#64748B] mt-1">{detail.payment?.transactionId ?? '—'}</p>
                <p className="text-xs text-[#64748B]">
                  {detail.payment?.verifiedByWebhook ? 'Verified by server webhook' : 'Awaiting verified webhook'}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Delivery Status</p>
                <div className="mt-1"><StatusText status={detail.order.deliveryStatus} /></div>
                {detail.delivery?.lastError && (
                  <p className="text-xs text-red-600 mt-1">{detail.delivery.lastError}</p>
                )}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[#64748B] mb-2">Invoice Line Items</h4>
              <table className="w-full text-sm">
                <tbody>
                  {detail.items.map((item) => (
                    <tr key={item.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60">
                      <td className="py-2">{item.titleSnapshot}</td>
                      <td className="py-2 text-right tabular-nums">{formatMoneyClient(item.unitPriceCents)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td className="py-1.5 text-xs text-[#64748B]">Discount</td>
                    <td className="py-1.5 text-right text-xs tabular-nums">-{formatMoneyClient(detail.order.discountCents)}</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 text-xs text-[#64748B]">Tax (GST)</td>
                    <td className="py-1.5 text-right text-xs tabular-nums">{formatMoneyClient(detail.order.taxCents)}</td>
                  </tr>
                  <tr className="font-semibold">
                    <td className="py-2">Total</td>
                    <td className="py-2 text-right tabular-nums">{formatMoneyClient(detail.order.totalCents)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap gap-2 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B] no-print">
              <Button size="sm" variant="secondary" onClick={() => window.print()}>
                <Printer className="w-3.5 h-3.5" />
                Print Invoice
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={detail.order.paymentStatus !== 'successful'}
                onClick={() => handleResendEmail(detail.order.id)}
              >
                <Mail className="w-3.5 h-3.5" />
                Resend Email
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={detail.order.paymentStatus !== 'successful'}
                onClick={() => handleResendWa(detail.order.id)}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Resend WhatsApp
              </Button>
              {detail.order.paymentStatus === 'successful' && (
                <Button size="sm" variant="danger" onClick={() => setRefundTarget(detail.order)}>
                  <RotateCcw className="w-3.5 h-3.5" />
                  Refund Order
                </Button>
              )}
            </div>

            {detail.history.length > 0 && (
              <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
                <h4 className="text-xs font-semibold text-[#64748B] mb-2">Audit History</h4>
                <ul className="space-y-1.5 text-xs text-[#475569] dark:text-[#CBD5E1]">
                  {detail.history.map((h) => (
                    <li key={h.id} className="flex justify-between gap-2">
                      <span>{h.action} · {h.actorEmail}</span>
                      <span className="tabular-nums text-[#94A3B8]">{formatDateTime(h.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(refundTarget)}
        title="Process Order Refund"
        message={`Refund order ${refundTarget?.orderNumber} for ${formatMoneyClient(refundTarget?.totalCents ?? 0)}? All active download tokens for this order will be revoked immediately.`}
        confirmLabel="Confirm Refund"
        onConfirm={handleRefund}
        onCancel={() => setRefundTarget(null)}
      />
    </div>
  );
}
