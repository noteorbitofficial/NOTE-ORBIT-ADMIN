import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Edit3, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { adminApi, adminUpload, formatDateTime } from '../../utils/api';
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

// ---------- SHARED SETTINGS HOOK ----------

function useSettingsGroup<T extends Record<string, unknown>>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    adminApi<{ settings: Record<string, Record<string, unknown>> }>('/settings')
      .then((res) => {
        if (res.settings[key]) setValue((prev) => ({ ...prev, ...(res.settings[key] as T) }));
      })
      .finally(() => setLoading(false));
  }, [key]);
  const save = async (next: T = value) => {
    setSaving(true);
    try {
      await adminApi(`/settings/${key}`, { method: 'PUT', body: JSON.stringify(next) });
      setValue(next);
    } finally {
      setSaving(false);
    }
  };
  return { value, setValue, loading, saving, save };
}

// ---------- WEBSITE MANAGEMENT ----------

export function WebsiteManagementView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const { value, setValue, loading, saving, save } = useSettingsGroup('general', {
    siteName: 'NOTEORBIT',
    description: '',
    supportEmail: '',
    phone: '',
    announcement: '',
    maintenanceMode: false,
    storefrontVisible: true,
    currency: 'INR',
    timezone: 'Asia/Kolkata',
    taxPercent: 18,
    taxLabel: 'GST',
  });
  if (loading) return <LoadingBlock />;
  return (
    <div className="space-y-6">
      <PageHeader title="Website Management" description="Central control panel synced dynamically to the live storefront." />
      <Panel title="Storefront Identity & Operations">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Input label="Website Name" value={value.siteName} onChange={(e) => setValue({ ...value, siteName: e.target.value })} />
          <Input label="Support Email" value={value.supportEmail} onChange={(e) => setValue({ ...value, supportEmail: e.target.value })} />
          <Input label="Phone Number" value={value.phone} onChange={(e) => setValue({ ...value, phone: e.target.value })} />
          <Select label="Currency" value={value.currency} onChange={(e) => setValue({ ...value, currency: e.target.value })} options={[{ value: 'INR', label: 'INR (₹)' }, { value: 'USD', label: 'USD ($)' }, { value: 'EUR', label: 'EUR (€)' }, { value: 'GBP', label: 'GBP (£)' }]} />
          <Select label="Timezone" value={value.timezone} onChange={(e) => setValue({ ...value, timezone: e.target.value })} options={[{ value: 'Asia/Kolkata', label: 'Asia/Kolkata (IST)' }, { value: 'UTC', label: 'UTC' }, { value: 'America/New_York', label: 'America/New_York (EST)' }]} />
          <Input label="Default Tax (%)" type="number" value={String(value.taxPercent)} onChange={(e) => setValue({ ...value, taxPercent: Number(e.target.value) })} />
        </div>
        <div className="mt-4 space-y-4">
          <Textarea label="Website Description" rows={2} value={value.description} onChange={(e) => setValue({ ...value, description: e.target.value })} />
          <Input label="Announcement Bar Message" value={value.announcement} onChange={(e) => setValue({ ...value, announcement: e.target.value })} />
          <Toggle label="Storefront Visible" description="Allow visitors to browse published eBooks." checked={Boolean(value.storefrontVisible)} onChange={(v) => setValue({ ...value, storefrontVisible: v })} />
          <Toggle label="Maintenance Mode" description="Temporarily show a maintenance notice to storefront visitors." checked={Boolean(value.maintenanceMode)} onChange={(v) => setValue({ ...value, maintenanceMode: v })} />
          <Button loading={saving} onClick={async () => { await save(); onToast('success', 'Website settings published.'); }}>Save Website Settings</Button>
        </div>
      </Panel>
    </div>
  );
}

// ---------- WEBSITE BRANDING ----------

export function BrandingView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const { value, setValue, loading, saving, save } = useSettingsGroup('branding', {
    siteName: 'NOTEORBIT',
    tagline: 'Ideas engineered to stay on your desk.',
    description: '',
    primaryColor: '#172554',
    secondaryColor: '#2563EB',
    accentColor: '#14B8A6',
    fontFamily: 'Plus Jakarta Sans',
    buttonStyle: 'rounded',
    backgroundColor: '#F8FAFC',
  });
  if (loading) return <LoadingBlock />;
  return (
    <div className="space-y-6">
      <PageHeader title="Website Branding" description="Configure brand colors, voice, and preview changes live before saving." />
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <Panel title="Brand Tokens">
          <div className="space-y-4">
            <Input label="Brand Name" value={value.siteName} onChange={(e) => setValue({ ...value, siteName: e.target.value })} />
            <Input label="Tagline" value={value.tagline} onChange={(e) => setValue({ ...value, tagline: e.target.value })} />
            <Textarea label="Description" rows={3} value={value.description} onChange={(e) => setValue({ ...value, description: e.target.value })} />
            <div className="grid grid-cols-3 gap-3">
              <Input label="Primary Color" type="color" value={value.primaryColor} onChange={(e) => setValue({ ...value, primaryColor: e.target.value })} className="h-10 p-1" />
              <Input label="Secondary Color" type="color" value={value.secondaryColor} onChange={(e) => setValue({ ...value, secondaryColor: e.target.value })} className="h-10 p-1" />
              <Input label="Accent Color" type="color" value={value.accentColor} onChange={(e) => setValue({ ...value, accentColor: e.target.value })} className="h-10 p-1" />
            </div>
            <Select label="Typography" value={value.fontFamily} onChange={(e) => setValue({ ...value, fontFamily: e.target.value })} options={[{ value: 'Plus Jakarta Sans', label: 'Plus Jakarta Sans' }, { value: 'DM Sans', label: 'DM Sans' }, { value: 'Manrope', label: 'Manrope' }]} />
            <Button loading={saving} onClick={async () => { await save(); onToast('success', 'Branding saved to storefront.'); }}>Save Branding</Button>
          </div>
        </Panel>
        <Panel title="Live Brand Preview">
          <div className="rounded-xl p-6 border border-[#E2E8F0]" style={{ backgroundColor: value.backgroundColor }}>
            <p className="text-lg font-bold tracking-tight" style={{ color: value.primaryColor }}>{value.siteName}</p>
            <h3 className="text-2xl font-bold mt-4 leading-tight" style={{ color: '#0F172A' }}>{value.tagline}</h3>
            <p className="text-sm text-[#64748B] mt-2">{value.description}</p>
            <div className="flex gap-3 mt-6">
              <span className="px-4 py-2 text-sm font-medium text-white rounded-lg" style={{ backgroundColor: value.primaryColor }}>Explore Library</span>
              <span className="px-4 py-2 text-sm font-medium text-white rounded-lg" style={{ backgroundColor: value.accentColor }}>View Offer</span>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}

// ---------- LOGO & FAVICON ----------

export function LogoFaviconView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const { value, setValue, loading, saving, save } = useSettingsGroup('logos', {
    mainLogoUrl: '',
    darkLogoUrl: '',
    lightLogoUrl: '',
    faviconUrl: '',
  });
  const uploadSlot = async (field: keyof typeof value, file: File) => {
    try {
      const res = await adminUpload(file, 'branding');
      if (res.url) {
        setValue({ ...value, [field]: res.url });
        onToast('success', 'Asset uploaded. Click Save to apply.');
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Upload failed');
    }
  };
  if (loading) return <LoadingBlock />;
  const slots: { key: keyof typeof value; label: string; dark?: boolean }[] = [
    { key: 'mainLogoUrl', label: 'Primary Website Logo' },
    { key: 'darkLogoUrl', label: 'Dark Mode Logo', dark: true },
    { key: 'lightLogoUrl', label: 'Light Mode Logo' },
    { key: 'faviconUrl', label: 'Favicon (PNG / SVG)' },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title="Logo & Favicon" description="Upload, preview, replace, or remove storefront brand marks." actions={<Button size="sm" loading={saving} onClick={async () => { await save(); onToast('success', 'Brand assets saved.'); }}>Save Assets</Button>} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {slots.map((s) => (
          <Panel key={s.key} title={s.label}>
            <div className={`h-24 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-center mb-4 ${s.dark ? 'bg-[#0F172A]' : 'bg-slate-50 dark:bg-slate-900'}`}>
              {value[s.key] ? <img src={value[s.key]} alt={s.label} className="max-h-16 object-contain" /> : <span className={`text-sm font-bold ${s.dark ? 'text-white' : 'text-[#172554] dark:text-white'}`}>NOTEORBIT</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] text-xs font-medium cursor-pointer">
                <Upload className="w-3.5 h-3.5" />Upload Asset
                <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(e) => e.target.files?.[0] && uploadSlot(s.key, e.target.files[0])} />
              </label>
              {value[s.key] && <Button size="sm" variant="ghost" onClick={() => setValue({ ...value, [s.key]: '' })}>Remove</Button>}
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}

// ---------- HOMEPAGE BUILDER ----------

interface HpSection { id: number; type: string; title: string; subtitle: string; sortOrder: number; isEnabled: boolean }

export function HomepageBuilderView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [sections, setSections] = useState<HpSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [newForm, setNewForm] = useState({ type: 'newsletter', title: 'Subscribe to release notes', subtitle: 'Monthly essays and new edition alerts.' });

  const load = async () => {
    setLoading(true);
    try {
      const r = await adminApi<{ sections: HpSection[] }>('/homepage-sections');
      setSections(r.sections);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const move = async (idx: number, dir: -1 | 1) => {
    const next = [...sections];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setSections(next);
    await adminApi('/homepage-sections/reorder', { method: 'POST', body: JSON.stringify({ orderedIds: next.map((s) => s.id) }) });
    onToast('success', 'Homepage section order updated.');
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Homepage Builder" description="Reorder, toggle, edit, and add sections synced live to the storefront." actions={<Button size="sm" onClick={() => setAddOpen(true)}><Plus className="w-4 h-4" />Add Section</Button>} />
      <Panel>
        {loading ? <LoadingBlock /> : (
          <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
            {sections.map((s, idx) => (
              <div key={s.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex-1 space-y-2">
                  <div className="flex items-center gap-2 text-xs text-[#64748B]">
                    <span className="font-mono uppercase">{s.type}</span>
                    <span>·</span>
                    <StatusText status={s.isEnabled ? 'active' : 'draft'} />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <Input value={s.title} onChange={(e) => setSections((all) => all.map((x) => (x.id === s.id ? { ...x, title: e.target.value } : x)))} onBlur={() => adminApi(`/homepage-sections/${s.id}`, { method: 'PUT', body: JSON.stringify({ title: s.title }) }).then(() => onToast('success', 'Section saved.'))} />
                    <Input value={s.subtitle} onChange={(e) => setSections((all) => all.map((x) => (x.id === s.id ? { ...x, subtitle: e.target.value } : x)))} onBlur={() => adminApi(`/homepage-sections/${s.id}`, { method: 'PUT', body: JSON.stringify({ subtitle: s.subtitle }) })} />
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button size="sm" variant="ghost" disabled={idx === 0} onClick={() => move(idx, -1)} aria-label="Move up"><ArrowUp className="w-4 h-4" /></Button>
                  <Button size="sm" variant="ghost" disabled={idx === sections.length - 1} onClick={() => move(idx, 1)} aria-label="Move down"><ArrowDown className="w-4 h-4" /></Button>
                  <Button size="sm" variant="secondary" onClick={async () => { await adminApi(`/homepage-sections/${s.id}`, { method: 'PUT', body: JSON.stringify({ isEnabled: !s.isEnabled }) }); load(); }}>{s.isEnabled ? 'Hide' : 'Show'}</Button>
                  <Button size="sm" variant="ghost" onClick={async () => { await adminApi(`/homepage-sections/${s.id}`, { method: 'DELETE' }); load(); }}><Trash2 className="w-3.5 h-3.5 text-red-500" /></Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
      <Modal open={addOpen} title="Add Homepage Section" onClose={() => setAddOpen(false)}>
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); await adminApi('/homepage-sections', { method: 'POST', body: JSON.stringify(newForm) }); setAddOpen(false); onToast('success', 'Section added.'); load(); }}>
          <Select label="Section Type" value={newForm.type} onChange={(e) => setNewForm({ ...newForm, type: e.target.value })} options={['hero', 'featured', 'bestsellers', 'new_arrivals', 'categories', 'promo_banner', 'testimonials', 'newsletter', 'faq', 'cta'].map((t) => ({ value: t, label: t.replace('_', ' ').toUpperCase() }))} />
          <Input label="Title" required value={newForm.title} onChange={(e) => setNewForm({ ...newForm, title: e.target.value })} />
          <Textarea label="Subtitle" rows={2} value={newForm.subtitle} onChange={(e) => setNewForm({ ...newForm, subtitle: e.target.value })} />
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button><Button type="submit">Add Section</Button></div>
        </form>
      </Modal>
    </div>
  );
}

// ---------- HEADER & FOOTER ----------

export function HeaderFooterView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const { value, setValue, loading, saving, save } = useSettingsGroup('header_footer', {
    showAnnouncement: true,
    showSearch: true,
    showAccount: true,
    showCart: true,
    headerLinks: [] as { label: string; href: string }[],
    footerAbout: '',
    footerCopyright: '',
    footerQuickLinks: [] as { label: string; href: string }[],
    footerLegalLinks: [] as { label: string; href: string }[],
  });
  if (loading) return <LoadingBlock />;
  return (
    <div className="space-y-6">
      <PageHeader title="Header & Footer Management" description="Configure storefront navigation bars, utility icons, and footer links." actions={<Button size="sm" loading={saving} onClick={async () => { await save(); onToast('success', 'Header & footer updated.'); }}>Save Changes</Button>} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Panel title="Header Controls">
          <div className="space-y-4">
            <Toggle label="Show Announcement Bar" checked={Boolean(value.showAnnouncement)} onChange={(v) => setValue({ ...value, showAnnouncement: v })} />
            <Toggle label="Show Search" checked={Boolean(value.showSearch)} onChange={(v) => setValue({ ...value, showSearch: v })} />
            <Toggle label="Show Cart Button" checked={Boolean(value.showCart)} onChange={(v) => setValue({ ...value, showCart: v })} />
            <div className="pt-2 space-y-2">
              <p className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">Navigation Links</p>
              {(value.headerLinks || []).map((lnk, idx) => (
                <div key={idx} className="grid grid-cols-2 gap-2">
                  <Input value={lnk.label} onChange={(e) => setValue({ ...value, headerLinks: value.headerLinks.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)) })} />
                  <Input value={lnk.href} onChange={(e) => setValue({ ...value, headerLinks: value.headerLinks.map((x, i) => (i === idx ? { ...x, href: e.target.value } : x)) })} />
                </div>
              ))}
            </div>
          </div>
        </Panel>
        <Panel title="Footer Content">
          <div className="space-y-4">
            <Textarea label="About Summary" rows={3} value={value.footerAbout} onChange={(e) => setValue({ ...value, footerAbout: e.target.value })} />
            <Input label="Copyright Line" value={value.footerCopyright} onChange={(e) => setValue({ ...value, footerCopyright: e.target.value })} />
          </div>
        </Panel>
      </div>
    </div>
  );
}

// ---------- PAGE MANAGEMENT ----------

interface PageRow { id: number; title: string; slug: string; content: string; status: 'draft' | 'published'; metaTitle: string; metaDescription: string }

export function PagesView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [pages, setPages] = useState<PageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<PageRow | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', slug: '', content: '', status: 'published' as 'draft' | 'published', metaTitle: '', metaDescription: '' });

  const load = async () => { setLoading(true); try { const r = await adminApi<{ pages: PageRow[] }>('/pages'); setPages(r.pages); } finally { setLoading(false); } };
  useEffect(() => { load(); }, []);

  return (
    <div className="space-y-6">
      <PageHeader title="Page Management" description="Manage About Us, Contact, Privacy, Terms, Refund Policy, FAQ, and custom pages." actions={<Button size="sm" onClick={() => { setEditing(null); setForm({ title: '', slug: '', content: '', status: 'published', metaTitle: '', metaDescription: '' }); setOpen(true); }}><Plus className="w-4 h-4" />New Page</Button>} />
      <Panel>
        {loading ? <LoadingBlock /> : (
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]"><th className="py-2.5 px-5 font-medium">Page</th><th className="py-2.5 px-3 font-medium">Slug</th><th className="py-2.5 px-3 font-medium">Status</th><th className="py-2.5 px-5 font-medium text-right">Actions</th></tr></thead>
              <tbody>
                {pages.map((p) => (
                  <tr key={p.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60 last:border-0">
                    <td className="py-3 px-5 font-medium">{p.title}</td>
                    <td className="py-3 px-3 font-mono text-xs text-[#64748B]">/pages/{p.slug}</td>
                    <td className="py-3 px-3"><StatusText status={p.status} /></td>
                    <td className="py-3 px-5 text-right">
                      <Button size="sm" variant="ghost" onClick={() => { setEditing(p); setForm({ title: p.title, slug: p.slug, content: p.content, status: p.status, metaTitle: p.metaTitle, metaDescription: p.metaDescription }); setOpen(true); }}><Edit3 className="w-3.5 h-3.5" /></Button>
                      <Button size="sm" variant="ghost" onClick={async () => { await adminApi(`/pages/${p.id}`, { method: 'DELETE' }); load(); }}><Trash2 className="w-3.5 h-3.5 text-red-500" /></Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Modal open={open} title={editing ? `Edit ${editing.title}` : 'Create Page'} onClose={() => setOpen(false)} wide>
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (editing) await adminApi(`/pages/${editing.id}`, { method: 'PUT', body: JSON.stringify(form) }); else await adminApi('/pages', { method: 'POST', body: JSON.stringify(form) }); setOpen(false); onToast('success', 'Page saved.'); load(); }}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Input label="Title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <Input label="Slug" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="auto-generated" />
          </div>
          <Select label="Status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as 'draft' | 'published' })} options={[{ value: 'published', label: 'Published' }, { value: 'draft', label: 'Draft' }]} />
          <Textarea label="Page Content" rows={8} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} />
          <Input label="SEO Meta Title" value={form.metaTitle} onChange={(e) => setForm({ ...form, metaTitle: e.target.value })} />
          <Input label="SEO Meta Description" value={form.metaDescription} onChange={(e) => setForm({ ...form, metaDescription: e.target.value })} />
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit">Save Page</Button></div>
        </form>
      </Modal>
    </div>
  );
}

// ---------- THEME CUSTOMIZER ----------

export function ThemeCustomizerView({
  onToast,
  darkMode,
  onToggleDark,
}: {
  onToast: (t: 'success' | 'error', m: string) => void;
  darkMode: boolean;
  onToggleDark: () => void;
}) {
  const { value, setValue, loading, saving, save } = useSettingsGroup('theme', {
    mode: 'light',
    primaryColor: '#172554',
    secondaryColor: '#2563EB',
    accentColor: '#14B8A6',
    fontFamily: 'Plus Jakarta Sans',
    borderRadius: 'md',
    buttonDesign: 'solid',
    cardStyle: 'bordered',
    layoutWidth: 'wide',
  });
  if (loading) return <LoadingBlock />;
  return (
    <div className="space-y-6">
      <PageHeader title="Theme Customizer" description="Tune appearance, surface style, and layout density with instant preview." actions={<Button size="sm" variant="secondary" onClick={() => { setValue({ mode: 'light', primaryColor: '#172554', secondaryColor: '#2563EB', accentColor: '#14B8A6', fontFamily: 'Plus Jakarta Sans', borderRadius: 'md', buttonDesign: 'solid', cardStyle: 'bordered', layoutWidth: 'wide' }); }}>Reset Defaults</Button>} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Panel title="Theme Preferences">
          <div className="space-y-4">
            <Toggle label="Admin Dark Mode" description="Switch the current dashboard appearance immediately." checked={darkMode} onChange={onToggleDark} />
            <div className="grid grid-cols-3 gap-3">
              <Input label="Primary" type="color" value={value.primaryColor} onChange={(e) => setValue({ ...value, primaryColor: e.target.value })} className="h-10 p-1" />
              <Input label="Secondary" type="color" value={value.secondaryColor} onChange={(e) => setValue({ ...value, secondaryColor: e.target.value })} className="h-10 p-1" />
              <Input label="Accent" type="color" value={value.accentColor} onChange={(e) => setValue({ ...value, accentColor: e.target.value })} className="h-10 p-1" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Select label="Border Radius" value={value.borderRadius} onChange={(e) => setValue({ ...value, borderRadius: e.target.value })} options={[{ value: 'none', label: 'Sharp' }, { value: 'md', label: 'Rounded (8px)' }, { value: 'xl', label: 'Soft (12px)' }]} />
              <Select label="Layout Width" value={value.layoutWidth} onChange={(e) => setValue({ ...value, layoutWidth: e.target.value })} options={[{ value: 'normal', label: 'Focused (1140px)' }, { value: 'wide', label: 'Wide (1440px)' }]} />
            </div>
            <Button loading={saving} onClick={async () => { await save(); onToast('success', 'Theme preferences saved.'); }}>Publish Theme</Button>
          </div>
        </Panel>
        <Panel title="Component Preview">
          <div className="rounded-xl p-6 border border-[#E2E8F0] dark:border-[#1E293B] space-y-3">
            <p className="text-xs text-[#64748B]">Typography: {value.fontFamily}</p>
            <h4 className="text-lg font-bold" style={{ color: value.primaryColor }}>Featured Handbook Card</h4>
            <p className="text-sm text-[#64748B]">Clean single-elevation surface with hairline border rhythm.</p>
            <div className="flex gap-2">
              <span className="px-4 py-2 rounded-lg text-xs font-medium text-white" style={{ backgroundColor: value.secondaryColor }}>Primary Button</span>
              <span className="px-4 py-2 rounded-lg text-xs font-medium text-white" style={{ backgroundColor: value.accentColor }}>Accent Action</span>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}

// ---------- MEDIA LIBRARY ----------

interface MediaRow { id: number; filename: string; originalName: string; folder: string; mimeType: string; sizeBytes: number; storageUrl: string; isPrivate: boolean; createdAt: string }

export function MediaLibraryView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [items, setItems] = useState<MediaRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');

  const load = async () => { setLoading(true); try { const r = await adminApi<{ media: MediaRow[] }>('/media'); setItems(r.media); } finally { setLoading(false); } };
  useEffect(() => { load(); }, []);

  const filtered = items.filter((m) => {
    const q = search.toLowerCase();
    return m.originalName.toLowerCase().includes(q) && (filter === 'all' || (filter === 'pdf' ? m.isPrivate : !m.isPrivate));
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Media Library"
        description="Manage public storefront assets and view protected private PDF inventory."
        actions={
          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#172554] text-white text-sm font-medium cursor-pointer hover:bg-[#1e3a8a]">
            <Upload className="w-4 h-4" />Upload File
            <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,application/pdf" className="hidden" onChange={async (e) => {
              const f = e.target.files?.[0]; if (!f) return;
              try { await adminUpload(f, 'library'); onToast('success', 'Asset uploaded.'); load(); } catch (err) { onToast('error', err instanceof Error ? err.message : 'Upload failed'); }
            }} />
          </label>
        }
      />
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <SearchBar value={search} onChange={setSearch} placeholder="Search media files..." />
          <Select value={filter} onChange={(e) => setFilter(e.target.value)} options={[{ value: 'all', label: 'All Files' }, { value: 'images', label: 'Public Images' }, { value: 'pdf', label: 'Private PDFs' }]} />
        </div>
        {loading ? <LoadingBlock /> : filtered.length === 0 ? <EmptyState title="No media assets found" description="Upload images or PDF manuscripts." /> : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {filtered.map((m) => (
              <div key={m.id} className="rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] overflow-hidden flex flex-col">
                <div className="h-32 bg-slate-100 dark:bg-slate-800 flex items-center justify-center overflow-hidden">
                  {m.isPrivate ? <span className="text-xs font-semibold text-[#172554] dark:text-blue-300">Private PDF</span> : <SafeCover src={m.storageUrl} title={m.originalName} className="w-full h-full" />}
                </div>
                <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                  <div>
                    <p className="text-xs font-medium truncate">{m.originalName}</p>
                    <p className="text-[11px] text-[#64748B] tabular-nums">{(m.sizeBytes / 1024).toFixed(0)} KB · {m.folder}</p>
                  </div>
                  <div className="flex items-center justify-between">
                    {!m.isPrivate ? (
                      <Button size="sm" variant="ghost" onClick={() => { navigator.clipboard.writeText(m.storageUrl); onToast('success', 'Asset URL copied.'); }}>
                        <Copy className="w-3.5 h-3.5" />Copy
                      </Button>
                    ) : <span className="text-[11px] text-emerald-600">Protected</span>}
                    <Button size="sm" variant="ghost" onClick={async () => { await adminApi(`/media/${m.id}`, { method: 'DELETE' }); load(); }}>
                      <Trash2 className="w-3.5 h-3.5 text-red-500" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

// ---------- SEO MANAGEMENT ----------

export function SeoView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [form, setForm] = useState({ metaTitle: '', metaDescription: '', keywords: '', canonicalUrl: '', ogImageUrl: '', robotsTxt: '' });
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    adminApi<{ seo: Array<typeof form & { targetKey: string }> }>('/seo').then((r) => {
      const g = r.seo.find((s) => s.targetKey === 'global');
      if (g) setForm({ metaTitle: g.metaTitle, metaDescription: g.metaDescription, keywords: g.keywords, canonicalUrl: g.canonicalUrl, ogImageUrl: g.ogImageUrl, robotsTxt: g.robotsTxt });
    }).finally(() => setLoading(false));
  }, []);
  if (loading) return <LoadingBlock />;
  return (
    <div className="space-y-6">
      <PageHeader title="SEO Management" description="Manage search metadata, Open Graph assets, robots.txt, and dynamic XML sitemap." actions={<a href="/sitemap.xml" target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">Open sitemap.xml</a>} />
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <Panel title="Global SEO Settings">
          <div className="space-y-4">
            <Input label="Meta Title" value={form.metaTitle} onChange={(e) => setForm({ ...form, metaTitle: e.target.value })} />
            <Textarea label="Meta Description" rows={3} value={form.metaDescription} onChange={(e) => setForm({ ...form, metaDescription: e.target.value })} />
            <Input label="Keywords" value={form.keywords} onChange={(e) => setForm({ ...form, keywords: e.target.value })} />
            <Input label="Canonical URL" value={form.canonicalUrl} onChange={(e) => setForm({ ...form, canonicalUrl: e.target.value })} />
            <Textarea label="robots.txt" rows={4} className="font-mono text-xs" value={form.robotsTxt} onChange={(e) => setForm({ ...form, robotsTxt: e.target.value })} />
            <Button onClick={async () => { await adminApi('/seo/global', { method: 'PUT', body: JSON.stringify(form) }); onToast('success', 'SEO settings saved.'); }}>Save SEO Settings</Button>
          </div>
        </Panel>
        <Panel title="Search Snippet Preview">
          <div className="rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] p-5 space-y-1">
            <p className="text-xs text-emerald-700 dark:text-emerald-400">{form.canonicalUrl || 'https://noteorbit.store'}</p>
            <p className="text-lg font-medium text-[#1a0dab] dark:text-blue-400">{form.metaTitle || 'NOTEORBIT'}</p>
            <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">{form.metaDescription}</p>
          </div>
        </Panel>
      </div>
    </div>
  );
}

// ---------- REVISION HISTORY ----------

export function RevisionsView({ onToast }: { onToast: (t: 'success' | 'error', m: string) => void }) {
  const [rows, setRows] = useState<{ id: number; entityType: string; entityId: string; action: string; adminName: string; adminEmail: string; previousValue: Record<string, unknown> | null; updatedValue: Record<string, unknown> | null; createdAt: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const load = async () => { setLoading(true); try { const r = await adminApi<{ revisions: typeof rows }>('/revisions'); setRows(r.revisions); } finally { setLoading(false); } };
  useEffect(() => { load(); }, []);
  return (
    <div className="space-y-6">
      <PageHeader title="Revision History" description="Audit edits across settings, branding, homepage, pages, eBooks, and themes with version restore." />
      <Panel>
        {loading ? <LoadingBlock /> : (
          <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
            {rows.map((r) => (
              <div key={r.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">{r.action}</p>
                  <p className="text-xs text-[#64748B]">{r.adminName} · {r.entityType} · {formatDateTime(r.createdAt)}</p>
                </div>
                {r.previousValue && (r.entityType === 'branding' || r.entityType === 'theme' || r.entityType === 'settings') && (
                  <Button size="sm" variant="secondary" onClick={async () => { await adminApi(`/revisions/${r.id}/restore`, { method: 'POST' }); onToast('success', 'Previous snapshot restored.'); load(); }}>
                    <RotateCcw className="w-3.5 h-3.5" />Restore
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
