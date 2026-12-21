export type SectionId =
  | 'dashboard'
  | 'ebooks'
  | 'categories'
  | 'orders'
  | 'customers'
  | 'payments'
  | 'gateways'
  | 'upi-qr'
  | 'coupons'
  | 'banners'
  | 'popups'
  | 'reviews'
  | 'email-config'
  | 'email-history'
  | 'whatsapp-config'
  | 'whatsapp-history'
  | 'delivery-settings'
  | 'website-management'
  | 'branding'
  | 'logo-favicon'
  | 'homepage-builder'
  | 'header-footer'
  | 'pages'
  | 'theme'
  | 'media'
  | 'seo'
  | 'revisions'
  | 'reports'
  | 'website-settings'
  | 'admin-users'
  | 'admin-profile'
  | 'security'
  | 'storefront';

export interface AdminUserInfo {
  id: number;
  uid: string;
  email: string;
  name: string;
  roleKey: string;
  roleName: string;
  permissions: string[];
  avatarUrl: string;
  phone: string;
}

export interface ChannelStatus {
  razorpay: boolean;
  cashfree: boolean;
  phonepe: boolean;
  custom: boolean;
  email: boolean;
  whatsapp: boolean;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

export interface StorefrontPayload {
  ebooks: Array<{
    id: number;
    title: string;
    slug: string;
    subtitle: string;
    description: string;
    authorName: string;
    authorBio: string;
    isbn: string;
    categoryId: number | null;
    regularPriceCents: number;
    discountPriceCents: number | null;
    coverUrl: string;
    sampleExcerpt: string;
    pageCount: number;
    tags: string[];
    isFeatured: boolean;
    isBestseller: boolean;
    isAvailable: boolean;
    ratingAvg: string;
    ratingCount: number;
    totalSales: number;
  }>;
  categories: Array<{
    id: number;
    name: string;
    slug: string;
    description: string;
    imageUrl: string;
    sortOrder: number;
    isVisible: boolean;
  }>;
  banners: Array<{
    id: number;
    title: string;
    subtitle: string;
    ctaLabel: string;
    ctaLink: string;
    desktopImageUrl: string;
  }>;
  popups: Array<{
    id: number;
    title: string;
    message: string;
    ctaLabel: string;
    ctaLink: string;
    isActive: boolean;
  }>;
  reviews: Array<{
    id: number;
    ebookId: number;
    authorName: string;
    rating: number;
    title: string;
    body: string;
    isFeatured: boolean;
  }>;
  pages: Array<{
    id: number;
    title: string;
    slug: string;
    content: string;
  }>;
  homepageSections: Array<{
    id: number;
    sectionKey: string;
    type: string;
    title: string;
    subtitle: string;
    sortOrder: number;
    isEnabled: boolean;
  }>;
  settings: Record<string, Record<string, unknown>>;
  upiQr: {
    id: number;
    label: string;
    upiId: string;
    merchantName: string;
    qrImageUrl: string;
    instructions: string;
  } | null;
}
