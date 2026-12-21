import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, RefreshCw } from 'lucide-react';
import { adminApi, adminDownloadCsv, formatDateTime, formatMoneyClient } from '../../utils/api';
import { Button, ErrorBanner, LoadingBlock, PageHeader, Panel, SafeCover, StatusText } from '../ui';
import type { SectionId } from '../../types';

interface DashboardData {
  kpis: {
    totalRevenueCents: number;
    todaysRevenueCents: number;
    totalOrders: number;
    todaysOrders: number;
    successfulPayments: number;
    failedPayments: number;
    totalCustomers: number;
    totalEbooks: number;
    publishedEbooks: number;
    pendingDeliveries: number;
    refundRequests: number;
    conversionRate: number;
  };
  revenueSeries: { date: string; revenue: number; orders: number; customers: number }[];
  paymentRatio: { name: string; value: number }[];
  topCategories: { name: string; sales: number; revenue: number }[];
  bestSellingEbooks: { id: number; title: string; authorName: string; coverUrl: string; totalSales: number; revenueCents: number }[];
  recentOrders: { id: number; orderNumber: string; customerName: string; totalCents: number; status: string; paymentStatus: string; deliveryStatus: string; createdAt: string }[];
  recentCustomers: { id: number; name: string; email: string; totalOrders: number; totalSpentCents: number; createdAt: string }[];
  recentPayments: { id: number; transactionId: string; customerName: string; gateway: string; amountCents: number; status: string; createdAt: string }[];
  deliveryPerformance: { delivered: number; pending: number; failed: number };
}

const PIE_COLORS = ['#14B8A6', '#D97706', '#DC2626', '#64748B'];

export function DashboardView({
  onNavigate,
  onToast,
}: {
  onNavigate: (section: SectionId) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async (range = days) => {
    setLoading(true);
    setError('');
    try {
      const res = await adminApi<DashboardData>(`/dashboard?days=${range}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(days);
  }, [days]);

  const handleExport = async () => {
    try {
      await adminDownloadCsv('orders');
      onToast('success', 'Orders report exported as CSV.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Export failed');
    }
  };

  if (loading && !data) return <LoadingBlock label="Calculating database analytics..." />;
  if (error && !data) return <ErrorBanner message={error} onRetry={() => load(days)} />;
  if (!data) return null;

  const { kpis } = data;
  const statCards = [
    { label: 'Total Revenue', value: formatMoneyClient(kpis.totalRevenueCents) },
    { label: "Today's Revenue", value: formatMoneyClient(kpis.todaysRevenueCents) },
    { label: 'Total Orders', value: String(kpis.totalOrders) },
    { label: "Today's Orders", value: String(kpis.todaysOrders) },
    { label: 'Successful Payments', value: String(kpis.successfulPayments) },
    { label: 'Failed Payments', value: String(kpis.failedPayments) },
    { label: 'Total Customers', value: String(kpis.totalCustomers) },
    { label: 'Total eBooks', value: String(kpis.totalEbooks) },
    { label: 'Published eBooks', value: String(kpis.publishedEbooks) },
    { label: 'Pending Deliveries', value: String(kpis.pendingDeliveries) },
    { label: 'Refund Requests', value: String(kpis.refundRequests) },
    { label: 'Conversion Rate', value: `${kpis.conversionRate}%` },
  ];

  const totalDeliv = data.deliveryPerformance.delivered + data.deliveryPerformance.pending + data.deliveryPerformance.failed;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard Overview"
        description="Real-time metrics calculated directly from verified PostgreSQL records."
        actions={
          <>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
              {[
                { label: '7D', value: 7 },
                { label: '30D', value: 30 },
                { label: '90D', value: 90 },
                { label: '1Y', value: 365 },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDays(opt.value)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    days === opt.value
                      ? 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-white shadow-sm'
                      : 'text-[#64748B] hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <Button variant="secondary" size="sm" onClick={() => load(days)}>
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </Button>
            <Button variant="primary" size="sm" onClick={handleExport}>
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </Button>
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => load(days)} />}

      {/* 12 KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {statCards.map((s) => (
          <div
            key={s.label}
            className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4"
          >
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate">{s.label}</p>
            <p className="mt-2 text-xl font-bold tracking-tight text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
              {s.value}
            </p>
          </div>
        ))}
      </div>

      {/* Primary Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Panel title="Revenue Overview" subtitle={`Verified sales volume over last ${days} days`} className="xl:col-span-2">
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.revenueSeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563EB" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" strokeOpacity={0.5} vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(v: unknown) => [`₹${Number(v).toLocaleString('en-IN')}`, 'Revenue']}
                  contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}
                />
                <Area type="monotone" dataKey="revenue" stroke="#2563EB" strokeWidth={2} fill="url(#revGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Payment Ratio" subtitle="Successful vs pending vs failed">
          <div className="h-[210px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={data.paymentRatio} dataKey="value" nameKey="name" innerRadius={52} outerRadius={80} paddingAngle={2}>
                  {data.paymentRatio.map((entry, idx) => (
                    <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            {data.paymentRatio.map((item, idx) => (
              <div key={item.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-[#64748B] dark:text-[#94A3B8]">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }} />
                  {item.name}
                </span>
                <span className="font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">{item.value}</span>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      {/* Category & Customer Growth */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Panel title="Top-Performing Categories" subtitle="Cumulative catalog revenue">
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.topCategories} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" strokeOpacity={0.5} vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(v: unknown) => [`₹${Number(v).toLocaleString('en-IN')}`, 'Revenue']} />
                <Bar dataKey="revenue" fill="#172554" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Order & Customer Velocity" subtitle={`Activity across last ${days} days`}>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.revenueSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" strokeOpacity={0.5} vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip />
                <Bar dataKey="orders" name="Orders" fill="#2563EB" radius={[4, 4, 0, 0]} />
                <Bar dataKey="customers" name="New Customers" fill="#14B8A6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>

      {/* Best-sellers & Delivery Performance */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Panel
          title="Best-Selling eBooks"
          className="xl:col-span-2"
          action={
            <Button variant="ghost" size="sm" onClick={() => onNavigate('ebooks')}>
              Manage eBooks
            </Button>
          }
        >
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]">
                  <th className="py-2.5 px-5 font-medium">Title</th>
                  <th className="py-2.5 px-4 font-medium">Author</th>
                  <th className="py-2.5 px-4 font-medium text-right">Sales</th>
                  <th className="py-2.5 px-5 font-medium text-right">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {data.bestSellingEbooks.map((book) => (
                  <tr key={book.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60 last:border-0 hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-3">
                        <SafeCover src={book.coverUrl} title={book.title} className="w-8 h-10 rounded shrink-0" />
                        <span className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">{book.title}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-[#64748B] dark:text-[#94A3B8]">{book.authorName}</td>
                    <td className="py-3 px-4 text-right tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">{book.totalSales}</td>
                    <td className="py-3 px-5 text-right tabular-nums font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                      {formatMoneyClient(book.revenueCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel
          title="Delivery Performance"
          subtitle="Verified paid order fulfillment"
          action={
            <Button variant="ghost" size="sm" onClick={() => onNavigate('delivery-settings')}>
              Open Queue
            </Button>
          }
        >
          <div className="space-y-4">
            {[
              { label: 'Delivered', value: data.deliveryPerformance.delivered, color: '#14B8A6' },
              { label: 'Pending Verification', value: data.deliveryPerformance.pending, color: '#D97706' },
              { label: 'Channel Failed', value: data.deliveryPerformance.failed, color: '#DC2626' },
            ].map((row) => {
              const pct = totalDeliv > 0 ? Math.round((row.value / totalDeliv) * 100) : 0;
              return (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#475569] dark:text-[#CBD5E1]">{row.label}</span>
                    <span className="tabular-nums font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                      {row.value} · {pct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: row.color }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>
      </div>

      {/* Recent Orders, Customers, Payments */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <Panel
          title="Recent Orders"
          action={
            <Button variant="ghost" size="sm" onClick={() => onNavigate('orders')}>
              View All
            </Button>
          }
        >
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]">
                  <th className="py-2 px-5 font-medium">Order</th>
                  <th className="py-2 px-3 font-medium">Customer</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 px-5 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.recentOrders.map((o) => (
                  <tr key={o.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60 last:border-0">
                    <td className="py-2.5 px-5 font-mono text-xs text-[#172554] dark:text-blue-400">{o.orderNumber}</td>
                    <td className="py-2.5 px-3 text-[#0F172A] dark:text-[#F8FAFC]">{o.customerName}</td>
                    <td className="py-2.5 px-3"><StatusText status={o.status} /></td>
                    <td className="py-2.5 px-5 text-right tabular-nums">{formatMoneyClient(o.totalCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel
          title="Recent Payment Activities"
          action={
            <Button variant="ghost" size="sm" onClick={() => onNavigate('payments')}>
              View All
            </Button>
          }
        >
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]">
                  <th className="py-2 px-5 font-medium">Transaction</th>
                  <th className="py-2 px-3 font-medium">Gateway</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 px-5 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody>
                {data.recentPayments.map((p) => (
                  <tr key={p.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60 last:border-0">
                    <td className="py-2.5 px-5 font-mono text-xs text-[#0F172A] dark:text-[#F8FAFC] truncate max-w-[160px]">{p.transactionId}</td>
                    <td className="py-2.5 px-3 text-xs uppercase text-[#64748B]">{p.gateway}</td>
                    <td className="py-2.5 px-3"><StatusText status={p.status} /></td>
                    <td className="py-2.5 px-5 text-right text-xs tabular-nums text-[#64748B]">{formatDateTime(p.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}
