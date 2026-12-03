import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { Navbar, Footer } from '../components/Layout';
import { CardPreview } from '../components/CardPreview';
import { ShareModal } from '../components/ShareModal';
import { useAuth } from '../contexts/AuthContext';
import { CardData, CardStats, CustomLink, SocialLink } from '../types';
import { DEFAULT_CARD_DATA, normalizeCard, RESERVED_SLUGS, SOCIAL_PLATFORMS, THEMES } from '../constants';
import { generateBio } from '../services/geminiService';
import { db } from '../services/firebase';
import { fetchStats } from '../services/stats';
import { useToast } from '../components/Toast';
import { BusinessCardStudio } from '../components/BusinessCardStudio';

type SlugStatus = 'idle' | 'checking' | 'available' | 'yours' | 'taken' | 'invalid';

const MAX_CUSTOM_LINKS = 20;
const newId = () => Math.random().toString(36).slice(2, 11);

const SLUG_HINTS: Record<SlugStatus, { text: string; className: string }> = {
  idle: { text: 'Choose the link you want to place in your Instagram bio.', className: 'text-gray-400' },
  checking: { text: 'Checking availability…', className: 'text-gray-400' },
  available: { text: '✓ This link is available', className: 'text-green-600' },
  yours: { text: '✓ This is your link', className: 'text-green-600' },
  taken: { text: '✕ This link is already taken — try another', className: 'text-red-500' },
  invalid: { text: 'Use at least 3 letters or numbers (no leading/trailing dash, not a reserved word).', className: 'text-amber-600' },
};

const CardBuilder: React.FC = () => {
  const hasGeminiKey = !!process.env.GEMINI_API_KEY;
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const baseHost = typeof window !== 'undefined' ? window.location.host : 'your-domain.com';
  const [cardData, setCardData] = useState<CardData>(DEFAULT_CARD_DATA);
  const [isGeneratingBio, setIsGeneratingBio] = useState(false);
  const [activeTab, setActiveTab] = useState<'content' | 'links' | 'design' | 'social'>('content');
  const [showShareModal, setShowShareModal] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [viewMode, setViewMode] = useState<'builder' | 'public'>('builder');
  const [showMobilePreview, setShowMobilePreview] = useState(false);
  const [isLoadingOwnedCard, setIsLoadingOwnedCard] = useState(false);
  const [hasLoadedOwnedCard, setHasLoadedOwnedCard] = useState(false);
  const [publishedSlug, setPublishedSlug] = useState<string | null>(null);
  const [slugStatus, setSlugStatus] = useState<SlugStatus>('idle');
  const [stats, setStats] = useState<CardStats | null>(null);
  const [isLoadingStats, setIsLoadingStats] = useState(false);
  const toast = useToast();

  const updateField = (field: keyof CardData, value: any) => {
    if (field === 'slug') {
      value = value.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');
    }
    setCardData(prev => ({ ...prev, [field]: value }));
  };

  useEffect(() => {
    const loadOwnedCard = async () => {
      if (loading) {
        return;
      }

      if (!user) {
        setHasLoadedOwnedCard(false);
        setIsLoadingOwnedCard(false);
        setPublishedSlug(null);
        setStats(null);
        setCardData(DEFAULT_CARD_DATA);
        return;
      }

      setIsLoadingOwnedCard(true);

      try {
        const cardsRef = collection(db, 'cards');
        let snapshot = await getDocs(query(cardsRef, where('ownerUid', '==', user.uid)));

        if (snapshot.empty && user.email) {
          snapshot = await getDocs(query(cardsRef, where('ownerEmail', '==', user.email)));
        }

        if (!snapshot.empty) {
          // If several exist (older renames), use the most recently updated one.
          const latest = [...snapshot.docs].sort((a, b) =>
            String(b.data().updatedAt ?? '').localeCompare(String(a.data().updatedAt ?? ''))
          )[0];
          const { ownerUid: _uid, ownerEmail: _email, updatedAt: _updated, ...nextCard } = latest.data();
          setCardData(normalizeCard({ ...(nextCard as Partial<CardData>), slug: latest.id }));
          setPublishedSlug(latest.id);
        } else {
          setPublishedSlug(null);
          setCardData({
            ...DEFAULT_CARD_DATA,
            email: user.email ?? DEFAULT_CARD_DATA.email,
            slug: (user.email?.split('@')[0] ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '-'),
          });
        }
      } catch (error) {
        console.error('Error loading owned card:', error);
        toast('Could not load your saved card. Check your connection and refresh.', 'error');
      } finally {
        setIsLoadingOwnedCard(false);
        setHasLoadedOwnedCard(true);
      }
    };

    if (!hasLoadedOwnedCard || user) {
      void loadOwnedCard();
    }
  }, [hasLoadedOwnedCard, loading, user]);

  const loadStats = async (slug: string) => {
    setIsLoadingStats(true);
    try {
      setStats(await fetchStats(slug));
    } catch (error) {
      console.error('Error loading stats:', error);
      setStats(null);
    } finally {
      setIsLoadingStats(false);
    }
  };

  useEffect(() => {
    if (user && publishedSlug) {
      void loadStats(publishedSlug);
    } else {
      setStats(null);
    }
  }, [user, publishedSlug]);

  // Live check whether the chosen link is free.
  useEffect(() => {
    const slug = cardData.slug;
    if (!slug) {
      setSlugStatus('idle');
      return;
    }
    if (slug.length < 3 || /^-|-$/.test(slug) || RESERVED_SLUGS.includes(slug)) {
      setSlugStatus('invalid');
      return;
    }
    if (slug === publishedSlug) {
      setSlugStatus('yours');
      return;
    }

    setSlugStatus('checking');
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const snap = await getDoc(doc(db, 'cards', slug));
        if (!active) return;
        if (!snap.exists()) {
          setSlugStatus('available');
          return;
        }
        const owner = snap.data();
        const isMine =
          !!user &&
          (owner.ownerUid === user.uid || (!owner.ownerUid && !!user.email && owner.ownerEmail === user.email));
        setSlugStatus(isMine ? 'yours' : 'taken');
      } catch {
        if (active) setSlugStatus('idle');
      }
    }, 400);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [cardData.slug, publishedSlug, user]);

  const handleAiBio = async () => {
    if (!hasGeminiKey) {
      return;
    }

    setIsGeneratingBio(true);
    const newBio = await generateBio(
      cardData.name,
      cardData.title,
      cardData.company,
      'Professional, minimalist, friendly'
    );
    updateField('bio', newBio);
    setIsGeneratingBio(false);
  };

  const addCustomLink = () => {
    if (cardData.customLinks.length >= MAX_CUSTOM_LINKS) {
      toast(`You can add up to ${MAX_CUSTOM_LINKS} buttons.`, 'info');
      return;
    }
    const link: CustomLink = { id: newId(), title: '', url: '' };
    updateField('customLinks', [...cardData.customLinks, link]);
  };

  const updateCustomLink = (id: string, field: 'title' | 'url', value: string) => {
    updateField(
      'customLinks',
      cardData.customLinks.map(link => (link.id === id ? { ...link, [field]: value } : link))
    );
  };

  const removeCustomLink = (id: string) => {
    updateField('customLinks', cardData.customLinks.filter(link => link.id !== id));
  };

  const moveCustomLink = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= cardData.customLinks.length) return;
    const next = [...cardData.customLinks];
    [next[index], next[target]] = [next[target], next[index]];
    updateField('customLinks', next);
  };

  const addSocialLink = () => {
    const newLink: SocialLink = {
      id: newId(),
      platform: SOCIAL_PLATFORMS[0],
      url: '',
    };
    updateField('socialLinks', [...cardData.socialLinks, newLink]);
  };

  const updateSocialLink = (id: string, field: 'platform' | 'url', value: string) => {
    const updatedLinks = cardData.socialLinks.map(link =>
      link.id === id ? { ...link, [field]: value } : link
    );
    updateField('socialLinks', updatedLinks);
  };

  const removeSocialLink = (id: string) => {
    updateField('socialLinks', cardData.socialLinks.filter(link => link.id !== id));
  };

  const handlePublish = async () => {
    if (!user) {
      navigate('/login');
      return;
    }

    const slug = cardData.slug;
    if (!slug) {
      setActiveTab('content');
      toast('Choose your custom link first.', 'info');
      return;
    }
    if (slugStatus === 'invalid') {
      setActiveTab('content');
      toast(SLUG_HINTS.invalid.text, 'error');
      return;
    }
    if (slugStatus === 'taken') {
      setActiveTab('content');
      toast(`"${slug}" is already taken. Please choose another link.`, 'error');
      return;
    }
    const incompleteLink = cardData.customLinks.find(link => !link.title.trim() || !link.url.trim());
    if (incompleteLink) {
      setActiveTab('links');
      toast('Each button needs both a label and a URL.', 'error');
      return;
    }

    setIsSaving(true);
    try {
      await setDoc(doc(db, 'cards', slug), {
        ...cardData,
        ownerUid: user.uid,
        ownerEmail: user.email ?? '',
        updatedAt: new Date().toISOString(),
      });

      // Link was renamed: free up the old one so it doesn't linger.
      if (publishedSlug && publishedSlug !== slug) {
        try {
          await deleteDoc(doc(db, 'stats', publishedSlug));
          await deleteDoc(doc(db, 'cards', publishedSlug));
        } catch (cleanupError) {
          console.warn('Could not remove old link', cleanupError);
        }
      }

      setPublishedSlug(slug);
      setSlugStatus('yours');
      void loadStats(slug);
      setShowShareModal(true);
    } catch (error) {
      console.error('Error saving card: ', error);
      const code = (error as { code?: string })?.code;
      toast(
        code === 'permission-denied'
          ? 'This link belongs to someone else, or your session expired. Try another link or log in again.'
          : 'Failed to publish card. Please try again.',
        'error'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const labelForLink = (linkId: string) => {
    const fixed: Record<string, string> = {
      'save-contact': 'Save Contact',
      phone: 'Phone',
      email: 'Email',
      website: 'Website',
    };
    if (fixed[linkId]) return fixed[linkId];
    const custom = cardData.customLinks.find(link => link.id === linkId);
    if (custom) return custom.title || 'Untitled button';
    const social = cardData.socialLinks.find(link => link.id === linkId);
    if (social) return social.platform;
    return 'Removed link';
  };

  const topLinks = stats
    ? (Object.entries(stats.linkClicks) as [string, number][])
        .filter(([, count]) => count > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
    : [];
  const clickRate = stats && stats.views > 0 ? Math.round((stats.clicks / stats.views) * 100) : 0;

  const handleViewPublic = () => {
    if (!publishedSlug) {
      toast('Publish your card first, then you can open the public page.', 'info');
      return;
    }
    navigate(`/card/${publishedSlug}`);
  };

  if (viewMode === 'public') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 p-0 md:p-8">
        <div className="relative min-h-screen w-full max-w-md overflow-hidden border border-gray-100 bg-white shadow-2xl md:min-h-[auto] md:rounded-[3rem]">
          <button
            onClick={() => setViewMode('builder')}
            className="fixed right-4 top-4 z-50 rounded-full border border-gray-200 bg-white/90 px-4 py-2 text-[11px] font-bold text-gray-900 shadow-lg backdrop-blur-md transition hover:bg-black hover:text-white md:right-6 md:top-6 md:px-6 md:py-2.5 md:text-xs"
          >
            Back to Editor
          </button>
          <CardPreview data={cardData} isStandalone={true} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <Navbar />

      <main className="flex-grow">
        <section className="border-b border-gray-100 bg-gradient-to-b from-indigo-50/60 to-transparent py-5 md:py-7">
          <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight text-gray-900 font-outfit sm:text-3xl md:text-4xl">
                {user ? 'Edit your ' : 'Your Instagram '}
                <span className="text-indigo-600">{user ? 'Instagram card' : 'Link in Bio Card'}</span>
              </h1>
              <p className="mt-1 text-sm text-gray-600 sm:text-base">
                {!loading && user && isLoadingOwnedCard ? (
                  'Loading your saved card details…'
                ) : (
                  <>
                    One link at <span className="font-bold text-indigo-600">{baseHost}/card/</span> for calls, clicks and saved contacts.
                  </>
                )}
              </p>
            </div>
            <div className="grid flex-shrink-0 grid-cols-2 gap-2 sm:flex sm:gap-3">
              {!loading && !user && (
                <button
                  onClick={() => navigate('/login')}
                  className="flex items-center justify-center rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 sm:px-6"
                >
                  Login to Save
                </button>
              )}
              <button
                onClick={handleViewPublic}
                className={`flex items-center justify-center gap-2 rounded-xl border-2 border-indigo-600 bg-white px-4 py-2 text-sm font-bold text-indigo-600 transition hover:bg-indigo-50 sm:px-6 ${!loading && !user ? '' : 'col-span-2'}`}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
                View Public Card
              </button>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-4 py-5 sm:px-6 md:py-8 lg:px-8">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:gap-12">
            <div className="order-2 w-full space-y-5 lg:order-1 lg:w-7/12">
              {user && publishedSlug && (
                <div className="rounded-[2rem] border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Your Card Stats</p>
                      <p className="text-xs text-gray-400">All time · {baseHost}/card/{publishedSlug}</p>
                    </div>
                    <button
                      onClick={() => loadStats(publishedSlug)}
                      disabled={isLoadingStats}
                      className="rounded-full border border-gray-200 px-3 py-1.5 text-xs font-bold text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
                    >
                      {isLoadingStats ? 'Loading…' : 'Refresh'}
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { label: 'Views', value: stats?.views ?? 0 },
                      { label: 'Clicks', value: stats?.clicks ?? 0 },
                      { label: 'Click rate', value: `${clickRate}%` },
                    ].map(item => (
                      <div key={item.label} className="rounded-2xl bg-gray-50 p-3 text-center sm:p-4">
                        <p className="text-2xl font-black text-gray-900 font-outfit tabular-nums sm:text-3xl">{item.value}</p>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400">{item.label}</p>
                      </div>
                    ))}
                  </div>
                  {topLinks.length > 0 ? (
                    <div className="mt-4 space-y-2">
                      <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Top Links</p>
                      {topLinks.map(([linkId, count]) => (
                        <div key={linkId} className="flex items-center gap-3 text-sm">
                          <span className="min-w-0 flex-1 truncate font-semibold text-gray-700">{labelForLink(linkId)}</span>
                          <div className="h-2 w-24 overflow-hidden rounded-full bg-gray-100 sm:w-40">
                            <div
                              className="h-full rounded-full bg-indigo-500"
                              style={{ width: `${Math.max(6, (count / topLinks[0][1]) * 100)}%` }}
                            />
                          </div>
                          <span className="w-8 text-right font-bold tabular-nums text-gray-900">{count}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-4 text-xs text-gray-400">
                      Put your link in your Instagram bio. Clicks on your buttons will show up here. Your own visits aren't counted.
                    </p>
                  )}
                </div>
              )}

              <div className="overflow-hidden rounded-[2rem] border border-gray-200 bg-white shadow-xl sm:rounded-[2.5rem]">
                <div className="grid grid-cols-4 gap-1 border-b border-gray-100 bg-gray-50/50 p-2">
                  <button
                    onClick={() => setActiveTab('content')}
                    className={`rounded-xl px-1 py-3 text-[11px] font-bold transition sm:rounded-2xl sm:px-3 sm:py-4 sm:text-sm ${activeTab === 'content' ? 'bg-indigo-600 text-white shadow-lg' : 'text-gray-500 hover:bg-gray-100'}`}
                  >
                    1. Profile
                  </button>
                  <button
                    onClick={() => setActiveTab('links')}
                    className={`rounded-xl px-1 py-3 text-[11px] font-bold transition sm:rounded-2xl sm:px-3 sm:py-4 sm:text-sm ${activeTab === 'links' ? 'bg-indigo-600 text-white shadow-lg' : 'text-gray-500 hover:bg-gray-100'}`}
                  >
                    2. Links
                  </button>
                  <button
                    onClick={() => setActiveTab('social')}
                    className={`rounded-xl px-1 py-3 text-[11px] font-bold transition sm:rounded-2xl sm:px-3 sm:py-4 sm:text-sm ${activeTab === 'social' ? 'bg-indigo-600 text-white shadow-lg' : 'text-gray-500 hover:bg-gray-100'}`}
                  >
                    3. Socials
                  </button>
                  <button
                    onClick={() => setActiveTab('design')}
                    className={`rounded-xl px-1 py-3 text-[11px] font-bold transition sm:rounded-2xl sm:px-3 sm:py-4 sm:text-sm ${activeTab === 'design' ? 'bg-indigo-600 text-white shadow-lg' : 'text-gray-500 hover:bg-gray-100'}`}
                  >
                    4. Theme
                  </button>
                </div>

                <div className="p-4 sm:p-6">
                  {activeTab === 'content' && (
                    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-2 duration-300">
                      <div className="space-y-3">
                        <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">Instagram Bio Link</label>
                        <div className="flex flex-col items-stretch shadow-sm sm:flex-row">
                          <div className="flex items-center rounded-t-2xl border border-gray-200 bg-gray-100 px-4 py-3 text-sm font-bold text-gray-500 select-none sm:rounded-l-2xl sm:rounded-tr-none sm:border-r-0 sm:py-0">
                            {baseHost}/card/
                          </div>
                          <input
                            type="text"
                            value={cardData.slug}
                            onChange={e => updateField('slug', e.target.value)}
                            aria-label="Custom link"
                            className={`flex-1 rounded-b-2xl border bg-white p-4 font-bold text-indigo-600 ${slugStatus === 'taken' || slugStatus === 'invalid' ? 'border-red-300' : 'border-gray-200'} outline-none transition focus:border-transparent focus:ring-2 focus:ring-indigo-500 sm:rounded-b-none sm:rounded-r-2xl`}
                            placeholder="your-name"
                          />
                        </div>
                        <p aria-live="polite" className={`px-1 text-xs font-semibold ${SLUG_HINTS[slugStatus].className}`}>
                          {SLUG_HINTS[slugStatus].text}
                        </p>
                      </div>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">Full Name</label>
                          <input
                            type="text"
                            value={cardData.name}
                            onChange={e => updateField('name', e.target.value)}
                            className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 font-medium outline-none transition focus:border-transparent focus:ring-2 focus:ring-indigo-500"
                            placeholder="e.g. John Smith"
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">Job Title</label>
                          <input
                            type="text"
                            value={cardData.title}
                            onChange={e => updateField('title', e.target.value)}
                            className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 font-medium outline-none transition focus:border-transparent focus:ring-2 focus:ring-indigo-500"
                            placeholder="e.g. Design Lead"
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">Company</label>
                          <input
                            type="text"
                            value={cardData.company}
                            onChange={e => updateField('company', e.target.value)}
                            className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 font-medium outline-none transition focus:border-transparent focus:ring-2 focus:ring-indigo-500"
                            placeholder="e.g. Tech Corp"
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">Location</label>
                          <input
                            type="text"
                            value={cardData.location}
                            onChange={e => updateField('location', e.target.value)}
                            className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 font-medium outline-none transition focus:border-transparent focus:ring-2 focus:ring-indigo-500"
                            placeholder="e.g. New York, NY"
                          />
                        </div>
                      </div>

                      <div className="space-y-4">
                        <div>
                          <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">Contact Details</label>
                          <p className="mt-1 text-xs font-medium text-gray-400">
                            Add the details people can tap from your digital card.
                          </p>
                        </div>
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">Phone Number</label>
                            <input
                              type="tel"
                              value={cardData.phone}
                              onChange={e => updateField('phone', e.target.value)}
                              className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 font-medium outline-none transition focus:border-transparent focus:ring-2 focus:ring-indigo-500"
                              placeholder="e.g. +1 555 123 4567"
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">Email Address</label>
                            <input
                              type="email"
                              value={cardData.email}
                              onChange={e => updateField('email', e.target.value)}
                              className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 font-medium outline-none transition focus:border-transparent focus:ring-2 focus:ring-indigo-500"
                              placeholder="e.g. hello@yourbrand.com"
                            />
                          </div>
                          <div className="space-y-2 md:col-span-2">
                            <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">Website</label>
                            <input
                              type="text"
                              value={cardData.website}
                              onChange={e => updateField('website', e.target.value)}
                              className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 font-medium outline-none transition focus:border-transparent focus:ring-2 focus:ring-indigo-500"
                              placeholder="e.g. www.yourbrand.com"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="relative space-y-2">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">Instagram Bio Summary</label>
                          {hasGeminiKey ? (
                            <button
                              onClick={handleAiBio}
                              disabled={isGeneratingBio}
                              className="flex self-start items-center gap-1.5 rounded-full bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-600 transition hover:text-indigo-700 disabled:opacity-50"
                            >
                              <svg className={`h-3.5 w-3.5 ${isGeneratingBio ? 'animate-spin' : ''}`} xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" /></svg>
                              Refine with AI
                            </button>
                          ) : (
                            <span className="text-[10px] font-bold italic text-gray-300">AI bio helper disabled (no Gemini API key)</span>
                          )}
                        </div>
                        <textarea
                          rows={3}
                          value={cardData.bio}
                          onChange={e => updateField('bio', e.target.value)}
                          className="w-full resize-none rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 font-medium outline-none transition focus:border-transparent focus:ring-2 focus:ring-indigo-500"
                          placeholder="Tell your story..."
                        />
                      </div>
                    </div>
                  )}

                  {activeTab === 'links' && (
                    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <h3 className="text-xl font-bold text-gray-900 font-outfit sm:text-2xl">Link Buttons</h3>
                          <p className="mt-1 text-sm text-gray-500">
                            Big buttons at the top of your card, like your shop, booking page or latest video.
                          </p>
                        </div>
                        <button
                          onClick={addCustomLink}
                          className="flex-shrink-0 rounded-2xl bg-indigo-50 px-5 py-3 text-sm font-bold text-indigo-600 shadow-sm transition hover:bg-indigo-100"
                        >
                          + Add Button
                        </button>
                      </div>

                      <div className="grid gap-4">
                        {cardData.customLinks.map((link, index) => (
                          <div key={link.id} className="flex gap-3 rounded-[1.5rem] border border-gray-100 bg-gray-50 p-4 transition hover:bg-white hover:shadow-lg sm:p-5">
                            <div className="flex flex-col justify-center gap-1">
                              <button
                                onClick={() => moveCustomLink(index, -1)}
                                disabled={index === 0}
                                aria-label="Move up"
                                className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30"
                              >
                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m18 15-6-6-6 6" /></svg>
                              </button>
                              <button
                                onClick={() => moveCustomLink(index, 1)}
                                disabled={index === cardData.customLinks.length - 1}
                                aria-label="Move down"
                                className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30"
                              >
                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
                              </button>
                            </div>
                            <div className="flex min-w-0 flex-1 flex-col gap-2">
                              <input
                                type="text"
                                value={link.title}
                                maxLength={60}
                                onChange={e => updateCustomLink(link.id, 'title', e.target.value)}
                                className="w-full rounded-xl border border-gray-200 bg-white p-3 text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500"
                                placeholder="Button label, e.g. Shop my store"
                                aria-label="Button label"
                              />
                              <input
                                type="url"
                                inputMode="url"
                                value={link.url}
                                onChange={e => updateCustomLink(link.id, 'url', e.target.value.trim())}
                                className="w-full rounded-xl border border-gray-200 bg-white p-3 text-sm font-medium outline-none focus:ring-2 focus:ring-indigo-500"
                                placeholder="https://..."
                                aria-label="Button URL"
                              />
                            </div>
                            <button
                              onClick={() => removeCustomLink(link.id)}
                              aria-label="Remove button"
                              className="self-center p-2 text-gray-300 transition hover:text-red-500"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /></svg>
                            </button>
                          </div>
                        ))}
                      </div>

                      {cardData.customLinks.length === 0 && (
                        <div className="rounded-[2.5rem] border-2 border-dashed border-gray-100 bg-gray-50/30 px-6 py-16 text-center">
                          <p className="font-medium text-gray-400">No buttons yet. Add the places you want Instagram visitors to go.</p>
                        </div>
                      )}
                    </div>
                  )}

                  {activeTab === 'social' && (
                    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
                      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <h3 className="text-xl font-bold text-gray-900 font-outfit sm:text-2xl">Instagram Link Targets</h3>
                        <button
                          onClick={addSocialLink}
                          className="rounded-2xl bg-indigo-50 px-5 py-3 text-sm font-bold text-indigo-600 shadow-sm transition hover:bg-indigo-100"
                        >
                          + Add Link
                        </button>
                      </div>

                      <div className="grid gap-4">
                        {cardData.socialLinks.map(link => (
                          <div key={link.id} className="group flex flex-col gap-4 rounded-[2rem] border border-gray-100 bg-gray-50 p-4 transition-all hover:bg-white hover:shadow-lg sm:p-5 md:flex-row">
                            <div className="w-full md:w-48">
                              <select
                                value={link.platform}
                                onChange={e => updateSocialLink(link.id, 'platform', e.target.value)}
                                className="w-full cursor-pointer rounded-xl border border-gray-200 bg-white p-3 text-sm font-bold outline-none"
                              >
                                {SOCIAL_PLATFORMS.map(platform => (
                                  <option key={platform} value={platform}>
                                    {platform}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="relative flex-1">
                              <input
                                type="text"
                                value={link.url}
                                onChange={e => updateSocialLink(link.id, 'url', e.target.value)}
                                className="w-full rounded-xl border border-gray-200 bg-white p-3 pr-10 text-sm font-medium outline-none"
                                placeholder="Profile link or username..."
                              />
                            </div>
                            <button
                              onClick={() => removeSocialLink(link.id)}
                              className="self-end p-2 text-gray-300 transition hover:text-red-500 md:self-center"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /></svg>
                            </button>
                          </div>
                        ))}
                      </div>

                      {cardData.socialLinks.length === 0 && (
                        <div className="rounded-[2.5rem] border-2 border-dashed border-gray-100 bg-gray-50/30 py-16 text-center sm:py-20">
                          <p className="font-medium text-gray-400">No links added yet. Add the destinations you want Instagram visitors to open.</p>
                        </div>
                      )}
                    </div>
                  )}

                  {activeTab === 'design' && (
                    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-2 duration-300 sm:space-y-10">
                      <div>
                        <label className="mb-4 block text-[10px] font-black uppercase tracking-widest text-gray-400">Layout</label>
                        <div className="grid grid-cols-2 gap-4" role="radiogroup" aria-label="Card layout">
                          {([
                            { id: 'standard', name: 'Standard', hint: 'Big photo, spacious' },
                            { id: 'compact', name: 'Compact', hint: 'More fits on one screen' },
                          ] as const).map(option => {
                            const selected = (cardData.layout ?? 'standard') === option.id;
                            return (
                              <button
                                key={option.id}
                                role="radio"
                                aria-checked={selected}
                                onClick={() => updateField('layout', option.id)}
                                className={`flex items-center gap-4 rounded-[1.5rem] border-2 p-4 text-left transition ${selected ? 'border-indigo-600 bg-indigo-50' : 'border-gray-100 bg-white hover:border-indigo-100'}`}
                              >
                                {/* Mini wireframe of the layout */}
                                <div className="flex h-16 w-10 flex-shrink-0 flex-col overflow-hidden rounded-md border border-gray-200 bg-white">
                                  {option.id === 'standard' ? (
                                    <>
                                      <div className="h-4 bg-indigo-400" />
                                      <div className="mx-auto -mt-1.5 h-3 w-3 rounded-full border border-white bg-gray-700" />
                                      <div className="mx-auto mt-1 h-0.5 w-5 rounded bg-gray-300" />
                                      <div className="mx-1 mt-1.5 h-1.5 rounded-sm bg-indigo-300" />
                                      <div className="mx-1 mt-1 h-1.5 rounded-sm bg-gray-200" />
                                    </>
                                  ) : (
                                    <>
                                      <div className="h-2 bg-indigo-400" />
                                      <div className="mx-1 -mt-1 flex items-end gap-0.5">
                                        <div className="h-2.5 w-2.5 rounded-sm border border-white bg-gray-700" />
                                        <div className="mb-0.5 h-0.5 w-4 rounded bg-gray-300" />
                                      </div>
                                      <div className="mx-1 mt-1 flex gap-0.5">
                                        <div className="h-1.5 flex-1 rounded-sm bg-indigo-400" />
                                        <div className="h-1.5 w-1.5 rounded-sm bg-gray-200" />
                                        <div className="h-1.5 w-1.5 rounded-sm bg-gray-200" />
                                      </div>
                                      {[0, 1, 2, 3].map(i => (
                                        <div key={i} className="mx-1 mt-0.5 h-1.5 rounded-sm bg-indigo-300" />
                                      ))}
                                    </>
                                  )}
                                </div>
                                <div>
                                  <p className="text-sm font-bold text-gray-800">{option.name}</p>
                                  <p className="text-xs text-gray-500">{option.hint}</p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <label className="mb-6 block text-[10px] font-black uppercase tracking-widest text-gray-400">Choose Color Palette</label>
                        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-6">
                          {THEMES.map(theme => (
                            <button
                              key={theme.id}
                              onClick={() => {
                                updateField('themeColor', theme.primary);
                                updateField('secondaryColor', theme.secondary);
                              }}
                              className={`space-y-4 rounded-[1.5rem] border-2 p-4 text-left transition sm:rounded-[2rem] sm:p-6 ${cardData.themeColor === theme.primary ? 'border-indigo-600 bg-indigo-50 ring-4 ring-indigo-50 sm:ring-8' : 'border-gray-100 bg-white hover:border-indigo-100'}`}
                            >
                              <div className="flex gap-2">
                                <div className="h-8 w-8 rounded-full shadow-md" style={{ backgroundColor: theme.primary }} />
                                <div className="h-8 w-8 rounded-full shadow-md" style={{ backgroundColor: theme.secondary }} />
                              </div>
                              <p className="text-sm font-bold text-gray-800">{theme.name}</p>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="rounded-[2rem] border border-gray-100 bg-gray-50/80 p-5 sm:p-6">
                        <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Card Style</p>
                        <p className="mt-3 text-sm font-medium leading-relaxed text-gray-600">
                          This card now uses solid theme colors for the header and avatar instead of photo and banner URLs.
                          Pick a palette above to change the look.
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-col items-stretch justify-between gap-3 border-t border-gray-100 bg-gray-50 p-4 sm:p-5 md:flex-row md:items-center">
                  <div className="flex items-center gap-2 text-sm font-bold tracking-tight text-gray-400">
                    <div className="h-2.5 w-2.5 rounded-full bg-green-500 shadow-sm shadow-green-200" />
                    {user ? `SIGNED IN AS ${user.email ?? 'ACCOUNT OWNER'}` : 'LOGIN REQUIRED TO PUBLISH'}
                  </div>
                  <button
                    onClick={handlePublish}
                    disabled={isSaving}
                    className="flex w-full items-center justify-center gap-3 rounded-2xl bg-indigo-600 px-8 py-3.5 text-base font-black text-white shadow-xl shadow-indigo-100 transition active:scale-95 hover:bg-indigo-700 disabled:opacity-50 md:w-auto md:px-10"
                  >
                    {isSaving ? (
                      <svg className="h-5 w-5 animate-spin text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                      </svg>
                    ) : (
                      <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" /><polyline points="16 6 12 2 8 6" /><line x1="12" y1="2" x2="12" y2="15" /></svg>
                    )}
                    {isSaving ? 'Publishing...' : 'Publish My Instagram Card'}
                  </button>
                </div>
              </div>
            </div>

            <div className="order-1 w-full lg:order-2 lg:w-5/12 lg:sticky lg:top-20">
              {/* On mobile the preview folds away so the editor is reachable without scrolling. */}
              <button
                type="button"
                onClick={() => setShowMobilePreview(open => !open)}
                aria-expanded={showMobilePreview}
                aria-controls="live-preview"
                className="flex w-full items-center justify-between rounded-2xl border border-indigo-100 bg-indigo-50/70 px-4 py-3 text-sm font-bold text-indigo-700 transition hover:bg-indigo-50 lg:hidden"
              >
                <span className="flex items-center gap-2">
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2" /><path d="M12 18h.01" /></svg>
                  {showMobilePreview ? 'Hide live preview' : 'Show live preview'}
                </span>
                <svg className={`transition-transform ${showMobilePreview ? 'rotate-180' : ''}`} xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              <div
                id="live-preview"
                className={`${showMobilePreview ? 'mt-3 flex' : 'hidden'} flex-col items-center rounded-[2rem] border border-gray-100 bg-gradient-to-b from-indigo-50/70 to-white p-3 sm:p-5 lg:mt-0 lg:flex lg:border-0 lg:bg-transparent lg:p-0`}
              >
                <div className="mb-3 hidden rounded-full bg-indigo-600 px-5 py-1.5 text-[10px] font-black uppercase tracking-[0.3em] text-white shadow-lg shadow-indigo-100 lg:mb-5 lg:block">
                  Live View
                </div>
                <CardPreview data={cardData} />
                <p className="mt-3 max-w-xs text-center text-xs font-semibold leading-relaxed text-gray-400 sm:mt-4">
                  The preview above shows exactly what Instagram visitors will see at <br />
                  <span className="break-all text-indigo-600">{baseHost}/card/{cardData.slug}</span>
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="visiting-card" className="mx-auto max-w-7xl px-4 pb-10 sm:px-6 lg:px-8">
          <BusinessCardStudio
            data={cardData}
            cardUrl={`${typeof window !== 'undefined' ? window.location.origin : ''}/card/${publishedSlug ?? cardData.slug}`}
            isPublished={!!publishedSlug}
            onStyleChange={style => updateField('businessCardStyle', style)}
          />
          <p className="mt-3 px-2 text-center text-xs text-gray-400">
            Your design choice is saved when you publish.
          </p>
        </section>
      </main>

      <Footer />
      <ShareModal isOpen={showShareModal} onClose={() => setShowShareModal(false)} slug={cardData.slug} />
    </div>
  );
};

export default CardBuilder;
