/** Quick-add social platforms for onboarding: users type a username, we build the URL. */
export interface SocialPreset {
  platform: string; // must match SOCIAL_PLATFORMS / SocialIcon names
  placeholder: string;
  build: (handle: string) => string;
}

const clean = (value: string) => value.trim().replace(/^@/, '');

export const SOCIAL_PRESETS: SocialPreset[] = [
  { platform: 'Instagram', placeholder: 'username', build: h => `https://instagram.com/${clean(h)}` },
  { platform: 'WhatsApp', placeholder: 'number with country code', build: h => `https://wa.me/${h.replace(/\D/g, '')}` },
  { platform: 'TikTok', placeholder: 'username', build: h => `https://tiktok.com/@${clean(h)}` },
  { platform: 'YouTube', placeholder: 'channel handle', build: h => `https://youtube.com/@${clean(h)}` },
  { platform: 'Facebook', placeholder: 'page or username', build: h => `https://facebook.com/${clean(h)}` },
  { platform: 'LinkedIn', placeholder: 'profile id', build: h => `https://linkedin.com/in/${clean(h)}` },
  { platform: 'Twitter', placeholder: 'username', build: h => `https://x.com/${clean(h)}` },
];

const looksLikeUrl = (value: string) => /^https?:\/\//i.test(value) || /\.[a-z]{2,}\//i.test(value);

/** Accepts a full URL or a bare handle and returns a URL. */
export const toSocialUrl = (preset: SocialPreset, input: string) => {
  const value = input.trim();
  if (!value) return '';
  if (looksLikeUrl(value)) return /^https?:\/\//i.test(value) ? value : `https://${value}`;
  return preset.build(value);
};
