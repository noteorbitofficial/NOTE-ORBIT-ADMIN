import React, { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { ExternalLink, Menu, Moon, Sun } from 'lucide-react';
import { auth, logOut } from './lib/firebase';
import { adminApi } from './utils/api';
import type { AdminUserInfo, SectionId, ToastMessage } from './types';
import { Sidebar, NAV_GROUPS } from './components/Sidebar';
import { AdminAuthGate } from './components/AdminAuthGate';
import { StorefrontView } from './components/StorefrontView';
import { Button, LoadingBlock, ToastStack } from './components/ui';
import { DashboardView } from './components/modules/DashboardView';
import { EbooksView } from './components/modules/EbooksView';
import { CategoriesView } from './components/modules/CategoriesView';
import { OrdersView } from './components/modules/OrdersView';
import { CustomersView } from './components/modules/CustomersView';
import { GatewaysView, PaymentsView, UpiQrView } from './components/modules/PaymentsView';
import { BannersView, CouponsView, PopupsView, ReviewsView } from './components/modules/PromotionsView';
import { DeliverySettingsView, EmailConfigView, EmailHistoryView, WhatsAppConfigView, WhatsAppHistoryView } from './components/modules/DeliveryView';
import {
  BrandingView,
  HeaderFooterView,
  HomepageBuilderView,
  LogoFaviconView,
  MediaLibraryView,
  PagesView,
  RevisionsView,
  SeoView,
  ThemeCustomizerView,
  WebsiteManagementView,
} from './components/modules/CmsView';
import {
  AdminProfileView,
  AdminUsersView,
  ReportsView,
  SecurityView,
  WebsiteSettingsHubView,
} from './components/modules/SystemView';

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('noteorbit-theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [mode, setMode] = useState<'admin' | 'storefront'>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('view') === 'storefront' ? 'storefront' : 'admin';
  });
  const [activeSection, setActiveSection] = useState<SectionId>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [authReady, setAuthReady] = useState(false);
  const [adminUser, setAdminUser] = useState<AdminUserInfo | null>(null);
  const [authError, setAuthError] = useState('');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('noteorbit-theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  const pushToast = (type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  const fetchAdminProfile = async () => {
    try {
      const res = await adminApi<{ admin: AdminUserInfo }>('/me');
      setAdminUser(res.admin);
      setAuthError('');
    } catch (err) {
      setAdminUser(null);
      setAuthError(err instanceof Error ? err.message : 'Unable to verify administrator access.');
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (user) {
        await fetchAdminProfile();
      } else {
        setAdminUser(null);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const handleSelectSection = (id: SectionId) => {
    if (id === 'storefront') {
      setMode('storefront');
      return;
    }
    setActiveSection(id);
  };

  const handleLogout = async () => {
    await logOut();
    setAdminUser(null);
    pushToast('info', 'Signed out cleanly.');
  };

  if (mode === 'storefront') {
    return (
      <>
        <StorefrontView
          onOpenAdmin={() => setMode('admin')}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
        />
        <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120] p-6">
        <div className="w-full max-w-md">
          <LoadingBlock label="Verifying NOTEORBIT session..." />
        </div>
      </div>
    );
  }

  if (!adminUser) {
    return (
      <>
        <AdminAuthGate
          onViewStorefront={() => setMode('storefront')}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
          authError={authError}
        />
        <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  const allItems = NAV_GROUPS.flatMap((g) => g.items);
  const currentTitle = allItems.find((i) => i.id === activeSection)?.label ?? 'Dashboard';

  const renderModule = () => {
    switch (activeSection) {
      case 'dashboard': return <DashboardView onNavigate={handleSelectSection} onToast={pushToast} />;
      case 'ebooks': return <EbooksView onToast={pushToast} />;
      case 'categories': return <CategoriesView onToast={pushToast} />;
      case 'orders': return <OrdersView onToast={pushToast} />;
      case 'customers': return <CustomersView onToast={pushToast} />;
      case 'payments': return <PaymentsView onToast={pushToast} />;
      case 'gateways': return <GatewaysView onToast={pushToast} />;
      case 'upi-qr': return <UpiQrView onToast={pushToast} />;
      case 'coupons': return <CouponsView onToast={pushToast} />;
      case 'banners': return <BannersView onToast={pushToast} />;
      case 'popups': return <PopupsView onToast={pushToast} />;
      case 'reviews': return <ReviewsView onToast={pushToast} />;
      case 'email-config': return <EmailConfigView onToast={pushToast} />;
      case 'email-history': return <EmailHistoryView onToast={pushToast} />;
      case 'whatsapp-config': return <WhatsAppConfigView onToast={pushToast} />;
      case 'whatsapp-history': return <WhatsAppHistoryView onToast={pushToast} />;
      case 'delivery-settings': return <DeliverySettingsView onToast={pushToast} />;
      case 'website-management': return <WebsiteManagementView onToast={pushToast} />;
      case 'branding': return <BrandingView onToast={pushToast} />;
      case 'logo-favicon': return <LogoFaviconView onToast={pushToast} />;
      case 'homepage-builder': return <HomepageBuilderView onToast={pushToast} />;
      case 'header-footer': return <HeaderFooterView onToast={pushToast} />;
      case 'pages': return <PagesView onToast={pushToast} />;
      case 'theme': return <ThemeCustomizerView onToast={pushToast} darkMode={darkMode} onToggleDark={() => setDarkMode((d) => !d)} />;
      case 'media': return <MediaLibraryView onToast={pushToast} />;
      case 'seo': return <SeoView onToast={pushToast} />;
      case 'revisions': return <RevisionsView onToast={pushToast} />;
      case 'reports': return <ReportsView onToast={pushToast} />;
      case 'website-settings': return <WebsiteSettingsHubView onNavigate={handleSelectSection} />;
      case 'admin-users': return <AdminUsersView onToast={pushToast} />;
      case 'admin-profile': return <AdminProfileView admin={adminUser} onUpdated={fetchAdminProfile} onToast={pushToast} />;
      case 'security': return <SecurityView onToast={pushToast} />;
      default: return <DashboardView onNavigate={handleSelectSection} onToast={pushToast} />;
    }
  };

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-[#0B1120] text-[#0F172A] dark:text-[#F8FAFC]">
      <Sidebar
        active={activeSection}
        onSelect={handleSelectSection}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onLogout={handleLogout}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-16 bg-white dark:bg-[#111827] border-b border-[#E2E8F0] dark:border-[#1E293B] px-4 lg:px-8 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-[#475569] hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-[#64748B] hidden sm:inline">NOTEORBIT</span>
              <span className="text-[#CBD5E1] hidden sm:inline">/</span>
              <span className="font-semibold text-[#0F172A] dark:text-white truncate">{currentTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle light or dark mode"
              className="p-2 rounded-lg text-[#64748B] hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Button size="sm" variant="secondary" onClick={() => setMode('storefront')}>
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">View Storefront</span>
            </Button>
            <button
              type="button"
              onClick={() => setActiveSection('admin-profile')}
              className="flex items-center gap-2 pl-2 border-l border-[#E2E8F0] dark:border-[#1E293B]"
              aria-label="Open admin profile"
            >
              <img
                src={adminUser.avatarUrl || '/src/assets/images/avatar_admin_profile_1797837478660.jpg'}
                alt={adminUser.name}
                className="w-8 h-8 rounded-full object-cover"
              />
              <div className="hidden md:block text-left leading-tight">
                <p className="text-xs font-semibold">{adminUser.name}</p>
                <p className="text-[11px] text-[#64748B]">{adminUser.roleName}</p>
              </div>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-[1480px] w-full mx-auto">{renderModule()}</main>
      </div>

      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </div>
  );
}
