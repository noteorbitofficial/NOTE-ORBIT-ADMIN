import React, { useEffect, useState } from 'react';
import { Check, Edit3, Plus, Star, Trash2, Upload, X } from 'lucide-react';
import { adminApi, adminUpload, formatDateShort, formatMoneyClient } from '../../utils/api';
import {
  Button,
  EmptyState,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Panel,
  SafeCover,
  SearchBar,
  Select,
  StatusText,
  Textarea,
  Toggle,
} from '../ui';

// ---------- COUPONS ----------

interface CouponRow {
  id: number;
  code: string;
  description: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  minPurchaseCents: number;
  maxDiscountCents: number | null;
  expiresAt: string | null;
  usageLimit: number | null;
  perCustomerLimit: number;
  usedCount: number;
  isActive: boolean;
}

export function CouponsView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [rows, setRows] = useState<CouponRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<CouponRow | null>(null);
  const [form, setForm] = useState({
    code: '',
    description: '',
    discountType: 'percentage' as 'percentage' | 'fixed',
    discountValue: '15',
    minPurchase: '499',
    maxDiscount: '',
    usageLimit: '',
    perCustomerLimit: '1',
    expiresAt: '',
    isActive: true,
  });

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminApi<{ coupons: CouponRow[] }>('/coupons');
      setRows(res.coupons);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        code: form.code.trim().toUpperCase(),
        description: form.description,
        discountType: form.discountType,
        discountValue: form.discountType === 'percentage' ? Number.parseInt(form.discountValue, 10) : Math.round(Number(form.discountValue) * 100),
        minPurchaseCents: Math.round(Number(form.minPurchase || 0) * 100),
        maxDiscountCents: form.maxDiscount ? Math.round(Number(form.maxDiscount) * 100) : null,
        usageLimit: form.usageLimit ? Number.parseInt(form.usageLimit, 10) : null,
        perCustomerLimit: Number.parseInt(form.perCustomerLimit || '1', 10) || 1,
        expiresAt: form.expiresAt || null,
        isActive: form.isActive,
      };
      if (editing) await adminApi(`/coupons/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      else await adminApi('/coupons', { method: 'POST', body: JSON.stringify(payload) });
      onToast('success', 'Coupon saved.');
      setOpen(false);
      load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Save failed');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Discount Coupon Management"
        description="Configure percentage and fixed discounts, spend thresholds, limits, and expiration schedules."
        actions={
          <Button size="sm" onClick={() => { setEditing(null); setForm({ code: '', description: '', discountType: 'percentage', discountValue: '15', minPurchase: '499', maxDiscount: '', usageLimit: '', perCustomerLimit: '1', expiresAt: '', isActive: true }); setOpen(true); }}>
            <Plus className="w-4 h-4" />
            Create Coupon
          </Button>
        }
      />

      <Panel>
        {loading ? <LoadingBlock /> : rows.length === 0 ? (
          <EmptyState title="No coupons configured" description="Create a promotional code for storefront checkout." />
        ) : (
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]">
                  <th className="py-2.5 px-5 font-medium">Code</th>
                  <th className="py-2.5 px-3 font-medium">Discount</th>
                  <th className="py-2.5 px-3 font-medium text-right">Min Spend</th>
                  <th className="py-2.5 px-3 font-medium text-right">Redemptions</th>
                  <th className="py-2.5 px-3 font-medium">Expires</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60 last:border-0">
                    <td className="py-3 px-5">
                      <p className="font-mono font-semibold text-[#172554] dark:text-blue-400">{c.code}</p>
                      <p className="text-xs text-[#64748B]">{c.description}</p>
                    </td>
                    <td className="py-3 px-3 tabular-nums text-xs">
                      {c.discountType === 'percentage' ? `${c.discountValue}%` : formatMoneyClient(c.discountValue)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-xs">{formatMoneyClient(c.minPurchaseCents)}</td>
                    <td className="py-3 px-3 text-right tabular-nums text-xs">{c.usedCount} / {c.usageLimit ?? '∞'}</td>
                    <td className="py-3 px-3 text-xs tabular-nums text-[#64748B]">{formatDateShort(c.expiresAt)}</td>
                    <td className="py-3 px-3"><StatusText status={c.isActive ? 'active' : 'draft'} /></td>
                    <td className="py-3 px-5 text-right">
                      <Button size="sm" variant="ghost" onClick={() => {
                        setEditing(c);
                        setForm({
                          code: c.code,
                          description: c.description,
                          discountType: c.discountType,
                          discountValue: c.discountType === 'percentage' ? String(c.discountValue) : String(c.discountValue / 100),
                          minPurchase: String(c.minPurchaseCents / 100),
                          maxDiscount: c.maxDiscountCents ? String(c.maxDiscountCents / 100) : '',
                          usageLimit: c.usageLimit ? String(c.usageLimit) : '',
                          perCustomerLimit: String(c.perCustomerLimit),
                          expiresAt: c.expiresAt ? c.expiresAt.slice(0, 10) : '',
                          isActive: c.isActive,
                        });
                        setOpen(true);
                      }}>
                        <Edit3 className="w-3.5 h-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={async () => { await adminApi(`/coupons/${c.id}`, { method: 'DELETE' }); onToast('success', 'Coupon deleted.'); load(); }}>
                        <Trash2 className="w-3.5 h-3.5 text-red-500" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Modal open={open} title={editing ? 'Edit Coupon' : 'Create Coupon'} onClose={() => setOpen(false)}>
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Coupon Code" required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="SAVE20" />
            <Select label="Discount Type" value={form.discountType} onChange={(e) => setForm({ ...form, discountType: e.target.value as 'percentage' | 'fixed' })} options={[{ value: 'percentage', label: 'Percentage (%)' }, { value: 'fixed', label: 'Fixed Amount (₹)' }]} />
            <Input label={form.discountType === 'percentage' ? 'Percent Off' : 'Amount Off (₹)'} type="number" required value={form.discountValue} onChange={(e) => setForm({ ...form, discountValue: e.target.value })} />
            <Input label="Min Purchase (₹)" type="number" value={form.minPurchase} onChange={(e) => setForm({ ...form, minPurchase: e.target.value })} />
            <Input label="Max Discount (₹)" type="number" value={form.maxDiscount} onChange={(e) => setForm({ ...form, maxDiscount: e.target.value })} />
            <Input label="Total Usage Limit" type="number" value={form.usageLimit} onChange={(e) => setForm({ ...form, usageLimit: e.target.value })} />
            <Input label="Per-Customer Limit" type="number" value={form.perCustomerLimit} onChange={(e) => setForm({ ...form, perCustomerLimit: e.target.value })} />
            <Input label="Expiry Date" type="date" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
          </div>
          <Textarea label="Description" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <Toggle label="Active" checked={form.isActive} onChange={(v) => setForm({ ...form, isActive: v })} />
          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Save Coupon</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ---------- BANNERS ----------

interface BannerRow {
  id: number;
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaLink: string;
  desktopImageUrl: string;
  sortOrder: number;
  isActive: boolean;
}

export function BannersView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [rows, setRows] = useState<BannerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<BannerRow | null>(null);
  const [form, setForm] = useState({ title: '', subtitle: '', ctaLabel: 'Explore Catalog', ctaLink: '#catalog', desktopImageUrl: '', sortOrder: '1', isActive: true });

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminApi<{ banners: BannerRow[] }>('/banners');
      setRows(res.banners);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = { ...form, sortOrder: Number.parseInt(form.sortOrder || '0', 10) || 0 };
    try {
      if (editing) await adminApi(`/banners/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      else await adminApi('/banners', { method: 'POST', body: JSON.stringify(payload) });
      onToast('success', 'Banner saved and synced to storefront.');
      setOpen(false);
      load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Save failed');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Banner Management"
        description="Control hero and promotional banners reflected directly on the live storefront."
        actions={<Button size="sm" onClick={() => { setEditing(null); setForm({ title: '', subtitle: '', ctaLabel: 'Explore Catalog', ctaLink: '#catalog', desktopImageUrl: '', sortOrder: String(rows.length + 1), isActive: true }); setOpen(true); }}><Plus className="w-4 h-4" />Add Banner</Button>}
      />
      {loading ? <LoadingBlock /> : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {rows.map((b) => (
            <Panel key={b.id} title={b.title} subtitle={`Order #${b.sortOrder} · CTA: ${b.ctaLabel}`} action={<StatusText status={b.isActive ? 'active' : 'draft'} />}>
              <SafeCover src={b.desktopImageUrl} title={b.title} className="w-full h-40 rounded-lg mb-3" />
              <p className="text-xs text-[#64748B] mb-3">{b.subtitle}</p>
              <div className="flex items-center justify-between">
                <Button size="sm" variant="secondary" onClick={async () => { await adminApi(`/banners/${b.id}`, { method: 'PUT', body: JSON.stringify({ isActive: !b.isActive }) }); load(); }}>
                  {b.isActive ? 'Deactivate' : 'Activate'}
                </Button>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => { setEditing(b); setForm({ title: b.title, subtitle: b.subtitle, ctaLabel: b.ctaLabel, ctaLink: b.ctaLink, desktopImageUrl: b.desktopImageUrl, sortOrder: String(b.sortOrder), isActive: b.isActive }); setOpen(true); }}>
                    <Edit3 className="w-3.5 h-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={async () => { await adminApi(`/banners/${b.id}`, { method: 'DELETE' }); onToast('success', 'Banner deleted.'); load(); }}>
                    <Trash2 className="w-3.5 h-3.5 text-red-500" />
                  </Button>
                </div>
              </div>
            </Panel>
          ))}
        </div>
      )}
      <Modal open={open} title={editing ? 'Edit Banner' : 'Add Banner'} onClose={() => setOpen(false)}>
        <form onSubmit={save} className="space-y-4">
          <Input label="Title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Textarea label="Subtitle" rows={2} value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="CTA Label" value={form.ctaLabel} onChange={(e) => setForm({ ...form, ctaLabel: e.target.value })} />
            <Input label="CTA Link" value={form.ctaLink} onChange={(e) => setForm({ ...form, ctaLink: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Input label="Desktop Image URL" value={form.desktopImageUrl} onChange={(e) => setForm({ ...form, desktopImageUrl: e.target.value })} />
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] text-xs cursor-pointer">
              <Upload className="w-3.5 h-3.5" />Upload Banner Image
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={async (e) => { if (e.target.files?.[0]) { const res = await adminUpload(e.target.files[0], 'banners'); if (res.url) setForm((f) => ({ ...f, desktopImageUrl: res.url! })); onToast('success', 'Banner uploaded.'); } }} />
            </label>
          </div>
          <Input label="Display Order" type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} />
          <Toggle label="Active on Storefront" checked={form.isActive} onChange={(v) => setForm({ ...form, isActive: v })} />
          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Save Banner</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ---------- POPUPS ----------

interface PopupRow {
  id: number;
  title: string;
  message: string;
  ctaLabel: string;
  ctaLink: string;
  frequency: 'once' | 'daily' | 'session';
  targeting: 'all' | 'homepage' | 'catalog';
  isActive: boolean;
}

export function PopupsView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [rows, setRows] = useState<PopupRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<PopupRow | null>(null);
  const [editing, setEditing] = useState<PopupRow | null>(null);
  const [form, setForm] = useState({ title: '', message: '', ctaLabel: 'Claim Offer', ctaLink: '#catalog', frequency: 'once' as 'once' | 'daily' | 'session', targeting: 'all' as 'all' | 'homepage' | 'catalog', isActive: false });

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminApi<{ popups: PopupRow[] }>('/popups');
      setRows(res.popups);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) await adminApi(`/popups/${editing.id}`, { method: 'PUT', body: JSON.stringify(form) });
      else await adminApi('/popups', { method: 'POST', body: JSON.stringify(form) });
      onToast('success', 'Pop-up saved.');
      setOpen(false);
      load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Save failed');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pop-up Management"
        description="Configure promotional modals, display frequency, and audience targeting."
        actions={<Button size="sm" onClick={() => { setEditing(null); setForm({ title: '', message: '', ctaLabel: 'Claim Offer', ctaLink: '#catalog', frequency: 'once', targeting: 'all', isActive: false }); setOpen(true); }}><Plus className="w-4 h-4" />Create Pop-up</Button>}
      />
      {loading ? <LoadingBlock /> : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {rows.map((p) => (
            <Panel key={p.id} title={p.title} subtitle={`Frequency: ${p.frequency} · Target: ${p.targeting}`} action={<StatusText status={p.isActive ? 'active' : 'draft'} />}>
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mb-4">{p.message}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => setPreview(p)}>Preview</Button>
                <Button size="sm" variant="secondary" onClick={async () => { await adminApi(`/popups/${p.id}`, { method: 'PUT', body: JSON.stringify({ isActive: !p.isActive }) }); load(); }}>{p.isActive ? 'Disable' : 'Enable'}</Button>
                <Button size="sm" variant="ghost" onClick={() => { setEditing(p); setForm({ title: p.title, message: p.message, ctaLabel: p.ctaLabel, ctaLink: p.ctaLink, frequency: p.frequency, targeting: p.targeting, isActive: p.isActive }); setOpen(true); }}><Edit3 className="w-3.5 h-3.5" /></Button>
                <Button size="sm" variant="ghost" onClick={async () => { await adminApi(`/popups/${p.id}`, { method: 'DELETE' }); load(); }}><Trash2 className="w-3.5 h-3.5 text-red-500" /></Button>
              </div>
            </Panel>
          ))}
        </div>
      )}
      <Modal open={open} title={editing ? 'Edit Pop-up' : 'Create Pop-up'} onClose={() => setOpen(false)}>
        <form onSubmit={save} className="space-y-4">
          <Input label="Title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Textarea label="Message" rows={3} required value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="CTA Label" value={form.ctaLabel} onChange={(e) => setForm({ ...form, ctaLabel: e.target.value })} />
            <Input label="CTA Link" value={form.ctaLink} onChange={(e) => setForm({ ...form, ctaLink: e.target.value })} />
            <Select label="Display Frequency" value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value as 'once' | 'daily' | 'session' })} options={[{ value: 'once', label: 'Once per visitor' }, { value: 'daily', label: 'Once daily' }, { value: 'session', label: 'Every session' }]} />
            <Select label="Targeting" value={form.targeting} onChange={(e) => setForm({ ...form, targeting: e.target.value as 'all' | 'homepage' | 'catalog' })} options={[{ value: 'all', label: 'All pages' }, { value: 'homepage', label: 'Homepage only' }, { value: 'catalog', label: 'Catalog only' }]} />
          </div>
          <Toggle label="Enable Pop-up" checked={form.isActive} onChange={(v) => setForm({ ...form, isActive: v })} />
          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Save Pop-up</Button>
          </div>
        </form>
      </Modal>
      <Modal open={Boolean(preview)} title="Pop-up Preview" onClose={() => setPreview(null)}>
        {preview && (
          <div className="text-center space-y-3 py-4">
            <h3 className="text-xl font-bold text-[#172554] dark:text-white">{preview.title}</h3>
            <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">{preview.message}</p>
            <Button onClick={() => setPreview(null)}>{preview.ctaLabel}</Button>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ---------- REVIEWS ----------

interface ReviewRow {
  id: number;
  ebookTitle: string;
  authorName: string;
  rating: number;
  title: string;
  body: string;
  status: 'pending' | 'approved' | 'rejected';
  isFeatured: boolean;
  createdAt: string;
}

export function ReviewsView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [ratingFilter, setRatingFilter] = useState('all');

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminApi<{ reviews: ReviewRow[] }>('/reviews');
      setRows(res.reviews);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const update = async (id: number, patch: Partial<ReviewRow>) => {
    await adminApi(`/reviews/${id}`, { method: 'PUT', body: JSON.stringify(patch) });
    onToast('success', 'Review updated.');
    load();
  };

  const filtered = rows.filter((r) => {
    const q = search.toLowerCase();
    return (r.authorName.toLowerCase().includes(q) || r.ebookTitle.toLowerCase().includes(q) || r.body.toLowerCase().includes(q)) && (ratingFilter === 'all' || String(r.rating) === ratingFilter);
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Reviews Management" description="Moderate customer reviews, filter by rating, and feature testimonials on the storefront." />
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <SearchBar value={search} onChange={setSearch} placeholder="Search author, eBook, or text..." />
          <Select value={ratingFilter} onChange={(e) => setRatingFilter(e.target.value)} options={[{ value: 'all', label: 'All Ratings' }, { value: '5', label: '5 Stars' }, { value: '4', label: '4 Stars' }, { value: '3', label: '3 Stars' }, { value: '2', label: '2 Stars' }, { value: '1', label: '1 Star' }]} />
        </div>
        {loading ? <LoadingBlock /> : filtered.length === 0 ? <EmptyState title="No reviews found" description="Submitted storefront reviews appear here for moderation." /> : (
          <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
            {filtered.map((r) => (
              <div key={r.id} className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-[#64748B]">
                    <span className="font-semibold text-[#0F172A] dark:text-white">{r.authorName}</span>
                    <span>·</span>
                    <span>{r.ebookTitle}</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-0.5 text-amber-500 font-semibold">{r.rating} <Star className="w-3 h-3 fill-amber-500" /></span>
                    <StatusText status={r.status} />
                  </div>
                  {r.title && <p className="text-sm font-semibold text-[#0F172A] dark:text-white">{r.title}</p>}
                  <p className="text-xs text-[#475569] dark:text-[#CBD5E1] max-w-2xl">{r.body}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <Button size="sm" variant="secondary" onClick={() => update(r.id, { status: 'approved' })}><Check className="w-3.5 h-3.5 text-emerald-600" />Approve</Button>
                  <Button size="sm" variant="ghost" onClick={() => update(r.id, { isFeatured: !r.isFeatured })}>{r.isFeatured ? 'Unfeature' : 'Feature'}</Button>
                  <Button size="sm" variant="ghost" onClick={() => update(r.id, { status: 'rejected' })}><X className="w-3.5 h-3.5 text-amber-600" /></Button>
                  <Button size="sm" variant="ghost" onClick={async () => { await adminApi(`/reviews/${r.id}`, { method: 'DELETE' }); load(); }}><Trash2 className="w-3.5 h-3.5 text-red-500" /></Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
