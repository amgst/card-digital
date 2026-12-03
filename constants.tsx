
import { CardData, Theme } from './types';

/** A blank card: every new card starts empty (no demo data). */
export const DEFAULT_CARD_DATA: CardData = {
  name: '',
  title: '',
  company: '',
  bio: '',
  phone: '',
  email: '',
  website: '',
  location: '',
  themeColor: '#4F46E5',
  secondaryColor: '#111827',
  profileImage: '',
  bannerImage: '',
  socialLinks: [],
  customLinks: [],
  layout: 'standard',
  businessCardStyle: 'classic',
  slug: '',
};

/** Fill in fields that older saved cards may be missing. */
export const normalizeCard = (data: Partial<CardData>): CardData => ({
  ...DEFAULT_CARD_DATA,
  ...data,
  socialLinks: Array.isArray(data.socialLinks) ? data.socialLinks : [],
  customLinks: Array.isArray(data.customLinks) ? data.customLinks : [],
});

export const RESERVED_SLUGS = ['api', 'login', 'card', 'admin', 'about', 'help', 'support', 'settings', 'dashboard'];

export const THEMES: Theme[] = [
  { id: 'midnight', name: 'Midnight Blue', primary: '#1E40AF', secondary: '#1e1b4b', bg: '#f8fafc' },
  { id: 'emerald', name: 'Emerald Forest', primary: '#059669', secondary: '#064e3b', bg: '#f0fdf4' },
  { id: 'sunset', name: 'Sunset Glow', primary: '#EA580C', secondary: '#7c2d12', bg: '#fffaf5' },
  { id: 'royal', name: 'Royal Purple', primary: '#7C3AED', secondary: '#4c1d95', bg: '#f5f3ff' },
  { id: 'monochrome', name: 'Sleek Onyx', primary: '#27272a', secondary: '#09090b', bg: '#ffffff' },
];

export const SOCIAL_PLATFORMS = [
  'LinkedIn', 'Twitter', 'Instagram', 'GitHub', 'YouTube', 'Facebook', 'TikTok', 'WhatsApp'
];
