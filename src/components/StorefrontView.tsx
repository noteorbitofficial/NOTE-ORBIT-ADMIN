import React, { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, Moon, ShoppingCart, Star, Sun, X } from 'lucide-react';
import type { StorefrontPayload } from '../types';
import { formatMoneyClient } from '../utils/api';
import { Button, Input, Modal, NoticeBox, SafeCover, Select, Textarea } from './ui';

export function StorefrontView({
  onOpenAdmin,
  darkMode,
  onToggleDark,
}: {
  onOpenAdmin: () => void;
  darkMode: boolean;
  onToggleDark: () => void;
}) {
  const [data, setData] = useState<StorefrontPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<number[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [previewBook, setPreviewBook] = useState<StorefrontPayload['ebooks'][number] | null>(null);
  const [activePage, setActivePage] = useState<StorefrontPayload['pages'][number] | null>(null);

  const [couponCode, setCouponCode] = useState('');
  const [couponState, setCouponState] = useState<{ valid: boolean; discountCents: number; reason?: string } | null>(null);
  const [checkoutForm, setCheckoutForm] = useState({ name: '', email: '', phone: '', paymentMethod: 'razorpay', utrReference: '', whatsappOptIn: true });
  const [checkoutResult, setCheckoutResult] = useState<{ orderNumber: string; message: string; status: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch('/api/storefront')
      .then(async (r) => {
        if (!r.ok) throw new Error('Unable to load catalog');
        return r.json() as Promise<StorefrontPayload>;
      })
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Load error'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120] text-sm text-[#64748B]">
        Loading NOTEORBIT storefront...
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#F8FAFC] dark:bg-[#0B1120] p-6 text-center">
        <p className="text-sm text-red-600">{error || 'Storefront unavailable'}</p>
        <Button onClick={onOpenAdmin}>Open Admin Panel</Button>
      </div>
    );
  }

  const general = data.settings.general ?? {};
  const branding = data.settings.branding ?? {};
  const hf = data.settings.header_footer ?? {};
  const logos = data.settings.logos ?? {};

  const siteName = String(branding.siteName || general.siteName || 'NOTEORBIT');
  const tagline = String(branding.tagline || 'Ideas engineered to stay on your desk.');
  const primaryColor = String(branding.primaryColor || '#172554');
  const secondaryColor = String(branding.secondaryColor || '#2563EB');
  const accentColor = String(branding.accentColor || '#14B8A6');
  const currency = String(general.currency || 'INR');
  const announcement = String(general.announcement || '');
  const mainLogo = String((darkMode ? logos.darkLogoUrl : logos.lightLogoUrl) || logos.mainLogoUrl || '');
  const maintenanceMode = Boolean(general.maintenanceMode);

  const heroBanner = data.banners[0];
  const filteredBooks = data.ebooks.filter((b) => {
    const matchCat = selectedCategory === null || b.categoryId === selectedCategory;
    const matchSearch =
      !search.trim() ||
      b.title.toLowerCase().includes(search.toLowerCase()) ||
      b.authorName.toLowerCase().includes(search.toLowerCase());
    return matchCat && matchSearch;
  });

  const cartBooks = data.ebooks.filter((b) => cart.includes(b.id));
  const cartSubtotal = cartBooks.reduce((s, b) => s + (b.discountPriceCents ?? b.regularPriceCents), 0);
  const discountCents = couponState?.valid ? couponState.discountCents : 0;
  const taxPercent = Number(general.taxPercent ?? 18);
  const taxCents = Math.round(((cartSubtotal - discountCents) * taxPercent) / 100);
  const cartTotal = Math.max(0, cartSubtotal - discountCents) + taxCents;

  const toggleCart = (id: number) => {
    setCart((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setCheckoutResult(null);
  };

  const applyCoupon = async () => {
    if (!couponCode.trim() || cart.length === 0) return;
    const res = await fetch('/api/storefront/coupons/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: couponCode.trim(), ebookIds: cart }),
    });
    const json = await res.json();
    setCouponState(json);
  };

  const submitCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/storefront/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...checkoutForm, ebookIds: cart, couponCode }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Checkout failed');
      setCheckoutResult(json);
      setCart([]);
      setCouponState(null);
    } catch (err) {
      setCouponState({ valid: false, discountCents: 0, reason: err instanceof Error ? err.message : 'Checkout error' });
    } finally {
      setSubmitting(false);
    }
  };

  const navLinks = (Array.isArray(hf.headerLinks) ? hf.headerLinks : [
    { label: 'Catalog', href: '#catalog' },
    { label: 'Categories', href: '#categories' },
    { label: 'Reviews', href: '#reviews' },
  ]) as { label: string; href: string }[];

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-[#0F172A] dark:text-[#F8FAFC]">
      {/* Announcement Strip */}
      {Boolean(hf.showAnnouncement) && announcement && (
        <div className="text-center text-xs font-medium text-white py-2 px-4" style={{ backgroundColor: primaryColor }}>
          {announcement}
        </div>
      )}

      {/* Clean Top Bar Contract: Brand — Nav Links — Primary Action */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#111827]/95 backdrop-blur border-b border-[#E2E8F0] dark:border-[#1E293B]">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a href="#top" className="flex items-center gap-2 shrink-0 whitespace-nowrap font-bold text-lg tracking-tight" style={{ color: darkMode ? '#FFFFFF' : primaryColor }}>
            {mainLogo ? <img src={mainLogo} alt={siteName} className="h-7 object-contain" /> : siteName}
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#475569] dark:text-[#CBD5E1]">
            {navLinks.slice(0, 4).map((l) => (
              <a key={l.label} href={l.href} className="hover:text-[#0F172A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
                {l.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label="Toggle light or dark mode"
              className="p-2 rounded-lg text-[#64748B] hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Button size="sm" variant="secondary" onClick={() => setCartOpen(true)} aria-label="Open shopping cart">
              <ShoppingCart className="w-4 h-4" />
              <span className="tabular-nums">{cart.length}</span>
            </Button>
            <Button size="sm" onClick={onOpenAdmin}>
              <ArrowLeft className="w-3.5 h-3.5" />
              Admin Panel
            </Button>
          </div>
        </div>
      </header>

      {maintenanceMode ? (
        <main className="max-w-xl mx-auto py-28 px-6 text-center space-y-4">
          <h1 className="text-3xl font-bold tracking-tight">Scheduled Maintenance</h1>
          <p className="text-sm text-[#64748B]">Our storefront is temporarily updating editions. Please check back shortly.</p>
        </main>
      ) : (
        <main id="top">
          {/* Hero Section */}
          <section className="max-w-7xl mx-auto px-6 py-12 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
                <p className="text-xs font-semibold tracking-wide" style={{ color: accentColor }}>
                  {siteName} Digital Library
                </p>
                <h1 className="text-4xl lg:text-5xl font-bold tracking-tight leading-[1.1] text-balance">
                  {heroBanner?.title || tagline}
                </h1>
                <p className="text-base text-[#475569] dark:text-[#CBD5E1] max-w-xl leading-relaxed">
                  {heroBanner?.subtitle || String(branding.description || '')}
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <a
                    href={heroBanner?.ctaLink || '#catalog'}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium text-white transition-opacity hover:opacity-90"
                    style={{ backgroundColor: secondaryColor }}
                  >
                    <BookOpen className="w-4 h-4" />
                    {heroBanner?.ctaLabel || 'Explore Catalog'}
                  </a>
                  <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    Instant delivery after verified payment
                  </span>
                </div>
              </div>
              <div className="lg:col-span-6">
                <div className="rounded-2xl overflow-hidden border border-[#E2E8F0] dark:border-[#1E293B] h-[300px] lg:h-[380px] bg-slate-100 dark:bg-slate-900">
                  <img
                    src={heroBanner?.desktopImageUrl || '/src/assets/images/banner_hero_storefront_1797837478972.jpg'}
                    alt="NOTEORBIT digital library desk"
                    className="w-full h-full object-cover object-left scale-[1.52] origin-left translate-y-[4%]"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Categories Filter Bar */}
          <section id="categories" className="max-w-7xl mx-auto px-6 py-8 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCategory(null)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                    selectedCategory === null
                      ? 'text-white'
                      : 'bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] text-[#475569] dark:text-[#CBD5E1]'
                  }`}
                  style={selectedCategory === null ? { backgroundColor: primaryColor } : undefined}
                >
                  All Editions
                </button>
                {data.categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                      selectedCategory === cat.id
                        ? 'text-white'
                        : 'bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] text-[#475569] dark:text-[#CBD5E1]'
                    }`}
                    style={selectedCategory === cat.id ? { backgroundColor: primaryColor } : undefined}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search titles or authors..."
                aria-label="Search eBooks"
                className="w-full md:w-64 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#111827] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
              />
            </div>
          </section>

          {/* Catalog Grid */}
          <section id="catalog" className="max-w-7xl mx-auto px-6 pb-16">
            <div id="bestsellers" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 scroll-mt-24">
              {filteredBooks.map((book) => {
                const inCart = cart.includes(book.id);
                const price = book.discountPriceCents ?? book.regularPriceCents;
                return (
                  <article
                    key={book.id}
                    className="flex flex-col bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewBook(book)}
                      className="block w-full aspect-[3/4] overflow-hidden bg-slate-100 dark:bg-slate-800 text-left"
                    >
                      <SafeCover src={book.coverUrl} title={book.title} className="w-full h-full hover:scale-[1.02] transition-transform" />
                    </button>
                    <div className="p-4 flex flex-col flex-1 justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          {book.authorName} · {book.pageCount} pages
                        </p>
                        <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white leading-snug">
                          {book.title}
                        </h3>
                        <p className="text-xs text-[#64748B] line-clamp-2">{book.subtitle}</p>
                      </div>
                      <div className="flex items-center justify-between pt-3 border-t border-[#E2E8F0]/70 dark:border-[#1E293B]">
                        <div className="tabular-nums">
                          <span className="text-base font-bold text-[#0F172A] dark:text-white">
                            {formatMoneyClient(price, currency)}
                          </span>
                          {book.discountPriceCents !== null && (
                            <span className="ml-1.5 text-xs line-through text-[#94A3B8]">
                              {formatMoneyClient(book.regularPriceCents, currency)}
                            </span>
                          )}
                        </div>
                        <Button size="sm" variant={inCart ? 'teal' : 'primary'} onClick={() => toggleCart(book.id)}>
                          {inCart ? 'Added' : 'Add to Cart'}
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Verified Reviews */}
          <section id="reviews" className="max-w-7xl mx-auto px-6 py-12 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <h2 className="text-2xl font-bold tracking-tight mb-6">Reader Reviews</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {data.reviews.map((r) => (
                <div key={r.id} className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5 space-y-2">
                  <div className="flex items-center gap-1 text-amber-500 text-xs font-semibold">
                    {Array.from({ length: r.rating }).map((_, i) => <Star key={i} className="w-3.5 h-3.5 fill-amber-500" />)}
                  </div>
                  {r.title && <p className="text-sm font-semibold">{r.title}</p>}
                  <p className="text-xs text-[#475569] dark:text-[#CBD5E1] leading-relaxed">{r.body}</p>
                  <p className="text-xs font-medium text-[#64748B] pt-1">— {r.authorName}</p>
                </div>
              ))}
            </div>
          </section>
        </main>
      )}

      {/* Footer */}
      <footer className="border-t border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#111827]">
        <div className="max-w-7xl mx-auto px-6 py-10 grid grid-cols-1 md:grid-cols-3 gap-8 text-xs">
          <div className="space-y-2">
            <p className="text-base font-bold" style={{ color: darkMode ? '#FFFFFF' : primaryColor }}>{siteName}</p>
            <p className="text-[#64748B] leading-relaxed">{String(hf.footerAbout || '')}</p>
          </div>
          <div className="space-y-2">
            <p className="font-semibold text-[#0F172A] dark:text-white">Policies & Pages</p>
            <div className="flex flex-wrap gap-x-4 gap-y-2 text-[#64748B]">
              {data.pages.map((p) => (
                <button key={p.id} type="button" onClick={() => setActivePage(p)} className="hover:text-[#0F172A] dark:hover:text-white underline-offset-2 hover:underline">
                  {p.title}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2 md:text-right text-[#64748B]">
            <p>{String(general.supportEmail || 'noteorbit.official@gmail.com')}</p>
            <p>{String(general.phone || '')}</p>
            <p className="pt-2">{String(hf.footerCopyright || `© ${new Date().getFullYear()} ${siteName}`)}</p>
          </div>
        </div>
      </footer>

      {/* Book Preview Modal */}
      <Modal open={Boolean(previewBook)} title={previewBook?.title ?? ''} onClose={() => setPreviewBook(null)} wide>
        {previewBook && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <SafeCover src={previewBook.coverUrl} title={previewBook.title} className="w-full aspect-[3/4] rounded-lg" />
            <div className="md:col-span-2 space-y-4">
              <p className="text-xs text-[#64748B]">{previewBook.authorName} · ISBN {previewBook.isbn || 'N/A'} · {previewBook.pageCount} pages</p>
              <p className="text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed">{previewBook.description}</p>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-900 border border-[#E2E8F0] dark:border-[#1E293B] p-4">
                <p className="text-xs font-semibold mb-1">Sample Excerpt</p>
                <p className="text-xs text-[#475569] dark:text-[#CBD5E1] italic">"{previewBook.sampleExcerpt}"</p>
              </div>
              <Button onClick={() => { if (!cart.includes(previewBook.id)) toggleCart(previewBook.id); setPreviewBook(null); setCartOpen(true); }}>
                Add to Cart · {formatMoneyClient(previewBook.discountPriceCents ?? previewBook.regularPriceCents, currency)}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Policy / CMS Page Reader */}
      <Modal open={Boolean(activePage)} title={activePage?.title ?? ''} onClose={() => setActivePage(null)}>
        <p className="text-sm text-[#334155] dark:text-[#CBD5E1] whitespace-pre-wrap leading-relaxed">{activePage?.content}</p>
      </Modal>

      {/* Cart & Verified Pending Checkout Modal */}
      <Modal open={cartOpen} title="Checkout" onClose={() => setCartOpen(false)}>
        {checkoutResult ? (
          <div className="space-y-4 py-2">
            <NoticeBox tone="info">
              <p className="font-semibold text-sm">Order {checkoutResult.orderNumber} recorded</p>
              <p className="mt-1">{checkoutResult.message}</p>
              <p className="mt-2 font-mono text-xs">Status: {checkoutResult.status.toUpperCase()}</p>
            </NoticeBox>
            <Button onClick={() => { setCheckoutResult(null); setCartOpen(false); }}>Back to Storefront</Button>
          </div>
        ) : cartBooks.length === 0 ? (
          <div className="py-8 text-center text-sm text-[#64748B]">Your cart is empty. Select an eBook to begin.</div>
        ) : (
          <form onSubmit={submitCheckout} className="space-y-4">
            <div className="space-y-2 pb-3 border-b border-[#E2E8F0] dark:border-[#1E293B]">
              {cartBooks.map((b) => (
                <div key={b.id} className="flex items-center justify-between text-xs">
                  <span className="font-medium">{b.title}</span>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums">{formatMoneyClient(b.discountPriceCents ?? b.regularPriceCents, currency)}</span>
                    <button type="button" onClick={() => toggleCart(b.id)} aria-label={`Remove ${b.title}`} className="text-slate-400 hover:text-red-500">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex gap-2">
              <Input placeholder="Coupon code (e.g. LAUNCH20)" value={couponCode} onChange={(e) => setCouponCode(e.target.value)} className="flex-1" />
              <Button type="button" variant="secondary" size="sm" onClick={applyCoupon}>Apply</Button>
            </div>
            {couponState && (
              <p className={`text-xs ${couponState.valid ? 'text-emerald-600' : 'text-red-600'}`}>
                {couponState.valid ? `Discount applied: -${formatMoneyClient(couponState.discountCents, currency)}` : couponState.reason}
              </p>
            )}

            <div className="text-xs space-y-1 py-2 border-y border-[#E2E8F0] dark:border-[#1E293B] tabular-nums">
              <div className="flex justify-between"><span>Subtotal</span><span>{formatMoneyClient(cartSubtotal, currency)}</span></div>
              {discountCents > 0 && <div className="flex justify-between text-emerald-600"><span>Discount</span><span>-{formatMoneyClient(discountCents, currency)}</span></div>}
              <div className="flex justify-between"><span>Tax ({taxPercent}%)</span><span>{formatMoneyClient(taxCents, currency)}</span></div>
              <div className="flex justify-between font-bold text-sm pt-1"><span>Total</span><span>{formatMoneyClient(cartTotal, currency)}</span></div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Full Name" required value={checkoutForm.name} onChange={(e) => setCheckoutForm({ ...checkoutForm, name: e.target.value })} />
              <Input label="Email Address" type="email" required value={checkoutForm.email} onChange={(e) => setCheckoutForm({ ...checkoutForm, email: e.target.value })} />
              <Input label="Phone (optional)" value={checkoutForm.phone} onChange={(e) => setCheckoutForm({ ...checkoutForm, phone: e.target.value })} />
              <Select
                label="Payment Method"
                value={checkoutForm.paymentMethod}
                onChange={(e) => setCheckoutForm({ ...checkoutForm, paymentMethod: e.target.value })}
                options={[
                  { value: 'razorpay', label: 'Razorpay' },
                  { value: 'cashfree', label: 'Cashfree' },
                  { value: 'phonepe', label: 'PhonePe' },
                  { value: 'upi_qr', label: 'Manual UPI QR' },
                ]}
              />
            </div>

            {checkoutForm.paymentMethod === 'upi_qr' && data.upiQr && (
              <NoticeBox tone="warning">
                <p className="font-medium">UPI ID: <span className="font-mono">{data.upiQr.upiId}</span> ({data.upiQr.merchantName})</p>
                <p className="mt-1">{data.upiQr.instructions}</p>
                <Input label="Reference / UTR (optional)" value={checkoutForm.utrReference} onChange={(e) => setCheckoutForm({ ...checkoutForm, utrReference: e.target.value })} className="mt-2" />
              </NoticeBox>
            )}

            <Button type="submit" loading={submitting} className="w-full">
              Create Order ({formatMoneyClient(cartTotal, currency)})
            </Button>
          </form>
        )}
      </Modal>
    </div>
  );
}
