import React from 'react';
import {
  BarChart3,
  BookOpen,
  CreditCard,
  ExternalLink,
  FileClock,
  FileText,
  FolderTree,
  Globe,
  History,
  Image as ImageIcon,
  Layers,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Mail,
  Megaphone,
  MessageSquare,
  PackageCheck,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  TicketPercent,
  UserCircle,
  Users,
  UserCog,
  Wallet,
  X,
} from 'lucide-react';
import type { SectionId } from '../types';

export interface NavItem {
  id: SectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  external?: boolean;
}

export const NAV_GROUPS: { group: string; items: NavItem[] }[] = [
  {
    group: 'Core',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'ebooks', label: 'eBook Management', icon: BookOpen },
      { id: 'categories', label: 'Categories', icon: FolderTree },
      { id: 'orders', label: 'Orders', icon: ShoppingBag },
      { id: 'customers', label: 'Customers', icon: Users },
    ],
  },
  {
    group: 'Payments',
    items: [
      { id: 'payments', label: 'Payment Management', icon: CreditCard },
      { id: 'gateways', label: 'Gateway Settings', icon: Wallet },
      { id: 'upi-qr', label: 'UPI QR Config', icon: QrCode },
    ],
  },
  {
    group: 'Promotions',
    items: [
      { id: 'coupons', label: 'Discount Coupons', icon: TicketPercent },
      { id: 'banners', label: 'Banner Management', icon: Megaphone },
      { id: 'popups', label: 'Pop-up Management', icon: Sparkles },
      { id: 'reviews', label: 'Reviews Management', icon: Star },
    ],
  },
  {
    group: 'Delivery & Channels',
    items: [
      { id: 'email-config', label: 'Email Configuration', icon: Mail },
      { id: 'email-history', label: 'Email History', icon: History },
      { id: 'whatsapp-config', label: 'WhatsApp Config', icon: MessageSquare },
      { id: 'whatsapp-history', label: 'WhatsApp History', icon: FileClock },
      { id: 'delivery-settings', label: 'Delivery Settings', icon: PackageCheck },
    ],
  },
  {
    group: 'Website CMS',
    items: [
      { id: 'website-management', label: 'Website Management', icon: Globe },
      { id: 'branding', label: 'Website Branding', icon: Palette },
      { id: 'logo-favicon', label: 'Logo & Favicon', icon: ImageIcon },
      { id: 'homepage-builder', label: 'Homepage Builder', icon: LayoutTemplate },
      { id: 'header-footer', label: 'Header & Footer', icon: Layers },
      { id: 'pages', label: 'Page Management', icon: FileText },
      { id: 'theme', label: 'Theme Customizer', icon: Palette },
      { id: 'media', label: 'Media Library', icon: ImageIcon },
      { id: 'seo', label: 'SEO Management', icon: Search },
      { id: 'revisions', label: 'Revision History', icon: History },
    ],
  },
  {
    group: 'Reports & System',
    items: [
      { id: 'reports', label: 'Sales Reports', icon: BarChart3 },
      { id: 'website-settings', label: 'Website Settings', icon: Settings },
      { id: 'admin-users', label: 'Admin Users', icon: UserCog },
      { id: 'admin-profile', label: 'Admin Profile', icon: UserCircle },
      { id: 'security', label: 'Security Settings', icon: ShieldCheck },
      { id: 'storefront', label: 'View Storefront', icon: ExternalLink, external: true },
    ],
  },
];

export function Sidebar({
  active,
  onSelect,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  onLogout,
}: {
  active: SectionId;
  onSelect: (id: SectionId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onLogout: () => void;
}) {
  const content = (
    <div className="flex h-full flex-col bg-[#172554] text-slate-200 border-r border-white/10">
      <div className="flex items-center justify-between gap-2 px-4 h-16 border-b border-white/10 shrink-0">
        {!collapsed && (
          <button
            type="button"
            onClick={() => onSelect('dashboard')}
            className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            NOTEORBIT
          </button>
        )}
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
        >
          {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5" aria-label="Admin Navigation">
        {NAV_GROUPS.map((grp) => (
          <div key={grp.group}>
            {!collapsed && (
              <p className="px-2.5 mb-1.5 text-[11px] font-semibold tracking-wider text-slate-400">
                {grp.group}
              </p>
            )}
            <ul className="space-y-0.5">
              {grp.items.map((item) => {
                const Icon = item.icon;
                const isActive = active === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(item.id);
                        onCloseMobile();
                      }}
                      title={collapsed ? item.label : undefined}
                      className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-[#2563EB] text-white'
                          : 'text-slate-300 hover:bg-white/8 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="p-2.5 border-t border-white/10 shrink-0">
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Logout</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop rail */}
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 h-screen sticky top-0 ${
          collapsed ? 'w-[68px]' : 'w-[252px]'
        }`}
      >
        {content}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={onCloseMobile} />
          <aside className="relative w-[264px] max-w-[85vw] h-full z-10">{content}</aside>
        </div>
      )}
    </>
  );
}
