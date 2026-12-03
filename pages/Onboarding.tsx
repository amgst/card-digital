import React, { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import { CardPreview, SocialIcon } from '../components/CardPreview';
import { useToast } from '../components/Toast';
import { useAuth } from '../contexts/AuthContext';
import { DEFAULT_CARD_DATA, THEMES } from '../constants';
import { sanitizeSlug, SLUG_HINTS, useSlugStatus } from '../hooks/useSlugStatus';
import { saveCard, saveUserProfile, userHasCard } from '../services/cards';
import { CardData, CardLayout, CustomLink } from '../types';
import { SOCIAL_PRESETS, toSocialUrl } from '../utils/social';

const STEPS = [
  { id: 'link', title: 'Claim your link', subtitle: 'This is the link you’ll put in your Instagram bio.' },
  { id: 'about', title: 'Tell people who you are', subtitle: 'Your name and what you do appear at the top of your card.' },
  { id: 'contact', title: 'How can people reach you?', subtitle: 'Visitors can call, email or save you to their phone in one tap. All optional.' },
  { id: 'links', title: 'Where should they go next?', subtitle: 'Add your socials and up to 3 big buttons, like your shop or booking page.' },
  { id: 'style', title: 'Make it yours', subtitle: 'Pick colours and a layout. You can change these any time.' },
  { id: 'done', title: 'You’re live!', subtitle: '' },
] as const;

type StepId = (typeof STEPS)[number]['id'];

const PALETTES = [
  { id: 'indigo', name: 'Indigo Night', primary: '#4F46E5', secondary: '#111827' },
  ...THEMES.map(t => ({ id: t.id, name: t.name, primary: t.primary, secondary: t.secondary })),
  { id: 'rose', name: 'Rose Bloom', primary: '#E11D48', secondary: '#4C0519' },
  { id: 'ocean', name: 'Ocean Breeze', primary: '#0891B2', secondary: '#164E63' },
  { id: 'gold', name: 'Golden Hour', primary: '#D97706', secondary: '#451A03' },
];

const CONFETTI_COLORS = ['#4F46E5', '#A855F7', '#EC4899', '#F59E0B', '#10B981', '#06B6D4'];
const newId = () => Math.random().toString(36).slice(2, 11);
const inputClass =
  'w-full rounded-2xl border border-gray-200 bg-white px-4 py-3.5 text-base font-medium text-gray-900 shadow-sm outline-none transition placeholder:text-gray-300 focus:border-transparent focus:ring-2 focus:ring-indigo-500';
const labelClass = 'mb-1.5 block text-xs font-bold uppercase tracking-wider text-gray-500';

const Confetti: React.FC = () => {
  const pieces = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.8,
        drift: (Math.random() - 0.5) * 240,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        rotate: Math.random() * 360,
        round: Math.random() > 0.6,
      })),
    []
  );
  return (
    <div aria-hidden="true">
      {pieces.map((p, i) => (
        <span
          key={i}
          className="wiz-confetti"
          style={{
            left: `${p.left}vw`,
            background: p.color,
            animationDelay: `${p.delay}s`,
            borderRadius: p.round ? '999px' : undefined,
            transform: `rotate(${p.rotate}deg)`,
            ['--drift' as string]: `${p.drift}px`,
          }}
        />
      ))}
    </div>
  );
};

const Onboarding: React.FC = () => {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const host = typeof window !== 'undefined' ? window.location.host : '';

  const [stepIndex, setStepIndex] = useState(0);
  const [direction, setDirection] = useState<'fwd' | 'back'>('fwd');
  const [isPublishing, setIsPublishing] = useState(false);
  const [qrSrc, setQrSrc] = useState('');
  const [handles, setHandles] = useState<Record<string, string>>({});
  const [card, setCard] = useState<CardData>(DEFAULT_CARD_DATA);

  const step: StepId = STEPS[stepIndex].id;
  const slugStatus = useSlugStatus(card.slug, user);

  // Prefill from the account; send people who already have a card to the editor.
  useEffect(() => {
    if (loading || !user) return;
    let active = true;
    setCard(prev => ({
      ...prev,
      email: prev.email || user.email || '',
      name: prev.name || user.displayName || '',
      slug: prev.slug || sanitizeSlug(user.email?.split('@')[0] ?? '').replace(/^-+|-+$/g, ''),
    }));
    // Runs in the background so a slow network never blocks the wizard.
    userHasCard(user)
      .then(hasCard => {
        if (active && hasCard) navigate('/', { replace: true });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [loading, user, navigate]);

  useEffect(() => {
    if (step !== 'done' || !card.slug) return;
    QRCode.toDataURL(`${origin}/card/${card.slug}`, { width: 360, margin: 1, color: { dark: '#111827', light: '#ffffff' } })
      .then(setQrSrc)
      .catch(() => setQrSrc(''));
  }, [step, card.slug, origin]);

  if (!loading && !user) return <Navigate to="/login" replace />;

  const update = <K extends keyof CardData>(field: K, value: CardData[K]) =>
    setCard(prev => ({ ...prev, [field]: value }));

  const setHandle = (platform: string, value: string) => {
    const next = { ...handles, [platform]: value };
    setHandles(next);
    update(
      'socialLinks',
      SOCIAL_PRESETS.filter(p => next[p.platform]?.trim()).map(p => ({
        id: p.platform.toLowerCase(),
        platform: p.platform,
        url: toSocialUrl(p, next[p.platform]),
      }))
    );
  };

  const setCustomLink = (id: string, field: 'title' | 'url', value: string) =>
    update('customLinks', card.customLinks.map(l => (l.id === id ? { ...l, [field]: value } : l)));

  const validationError = (): string | null => {
    if (step === 'link') {
      if (slugStatus === 'taken') return 'That link is taken — try another.';
      if (slugStatus === 'invalid' || !card.slug) return SLUG_HINTS.invalid.text;
      if (slugStatus === 'checking') return 'Still checking that link…';
    }
    if (step === 'about' && !card.name.trim()) return 'Please add your name.';
    if (step === 'contact' && card.email && !/^\S+@\S+\.\S+$/.test(card.email)) return 'That email doesn’t look right.';
    if (step === 'links' && card.customLinks.some(l => !l.title.trim() !== !l.url.trim()))
      return 'Each button needs both a label and a link (or leave both empty).';
    return null;
  };

  const goTo = (index: number) => {
    setDirection(index > stepIndex ? 'fwd' : 'back');
    setStepIndex(index);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const publish = async () => {
    if (!user) return;
    setIsPublishing(true);
    const cleaned: CardData = {
      ...card,
      customLinks: card.customLinks.filter(l => l.title.trim() && l.url.trim()),
    };
    try {
      await saveCard(user, cleaned);
      setCard(cleaned);
      try {
        await saveUserProfile(user, { displayName: cleaned.name, cardSlug: cleaned.slug, onboarded: true });
      } catch (error) {
        console.warn('Could not save user profile', error);
      }
      goTo(STEPS.length - 1);
    } catch (error) {
      console.error(error);
      toast(
        (error as { code?: string })?.code === 'permission-denied'
          ? 'Could not publish — that link may belong to someone else.'
          : 'Could not publish. Check your connection and try again.',
        'error'
      );
    } finally {
      setIsPublishing(false);
    }
  };

  const handleContinue = (event?: React.FormEvent) => {
    event?.preventDefault();
    const error = validationError();
    if (error) {
      toast(error, 'error');
      return;
    }
    if (step === 'style') {
      void publish();
      return;
    }
    goTo(stepIndex + 1);
  };

  const skip = () => {
    if (user) {
      try {
        localStorage.setItem(`onboarding-skipped:${user.uid}`, '1');
      } catch {
        // ignore
      }
    }
    navigate('/');
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${origin}/card/${card.slug}`);
      toast('Link copied — paste it in your Instagram bio!');
    } catch {
      toast('Could not copy. Select the link and copy it manually.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-indigo-100 border-t-indigo-600" />
      </div>
    );
  }

  const previewData: CardData = { ...card, name: card.name || 'Your Name' };
  const progress = Math.min(100, (stepIndex / (STEPS.length - 1)) * 100);
  const isDone = step === 'done';
  const slugOk = slugStatus === 'available' || slugStatus === 'yours';

  const phone = (
    <div className="wiz-float">
      <CardPreview data={previewData} />
    </div>
  );

  return (
    <div className="relative min-h-screen overflow-hidden bg-gradient-to-br from-indigo-50 via-white to-fuchsia-50">
      {/* Drifting background blobs */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="wiz-blob absolute -left-24 -top-24 h-80 w-80 rounded-full bg-indigo-300/30 blur-3xl" />
        <div className="wiz-blob absolute -bottom-32 -right-16 h-96 w-96 rounded-full bg-fuchsia-300/25 blur-3xl" style={{ animationDelay: '-6s' }} />
        <div className="wiz-blob absolute left-1/2 top-1/3 h-64 w-64 rounded-full bg-cyan-200/25 blur-3xl" style={{ animationDelay: '-12s' }} />
      </div>

      {isDone && <Confetti />}

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 pt-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">TC</div>
          <span className="text-lg font-bold font-outfit text-gray-900">TheCard</span>
        </Link>
        {!isDone && (
          <button onClick={skip} className="text-sm font-semibold text-gray-400 transition hover:text-gray-700">
            Skip for now
          </button>
        )}
      </header>

      {!isDone && (
        <div className="relative z-10 mx-auto mt-4 max-w-6xl px-4 sm:px-6">
          <div className="flex items-center justify-between text-xs font-bold text-gray-400">
            <span>
              Step {stepIndex + 1} of {STEPS.length - 1}
            </span>
            <span>{Math.round(progress)}%</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/80 shadow-inner">
            <div
              className="wiz-shimmer h-full rounded-full transition-all duration-700 ease-out"
              style={{ width: `${Math.max(progress, 4)}%` }}
            />
          </div>
        </div>
      )}

      <main className="relative z-10 mx-auto grid max-w-6xl items-start gap-10 px-4 pb-16 pt-6 sm:px-6 sm:pt-10 lg:grid-cols-[1fr_360px] lg:gap-16">
        <div key={step} className={direction === 'fwd' ? 'wiz-in-right' : 'wiz-in-left'}>
          {isDone ? (
            <div className="mx-auto max-w-lg text-center lg:mx-0 lg:text-left">
              <div className="wiz-pop mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-green-400 to-emerald-600 text-white shadow-xl shadow-emerald-200 lg:mx-0">
                <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
              </div>
              <h1 className="wiz-rise mt-6 text-4xl font-bold text-gray-900 font-outfit sm:text-5xl" style={{ animationDelay: '0.15s' }}>
                You’re live{card.name ? `, ${card.name.split(' ')[0]}` : ''}! 🎉
              </h1>
              <p className="wiz-rise mt-3 text-gray-600" style={{ animationDelay: '0.25s' }}>
                Your card is published. Add this link to your Instagram bio:
              </p>

              <div className="wiz-rise mt-5 flex flex-col gap-2 sm:flex-row" style={{ animationDelay: '0.35s' }}>
                <div className="min-w-0 flex-1 truncate rounded-2xl border border-indigo-100 bg-white px-4 py-3.5 font-bold text-indigo-600 shadow-sm">
                  {host}/card/{card.slug}
                </div>
                <button
                  onClick={copyLink}
                  className="rounded-2xl bg-indigo-600 px-6 py-3.5 font-bold text-white shadow-lg shadow-indigo-200 transition hover:bg-indigo-700 active:scale-95"
                >
                  Copy link
                </button>
              </div>

              <div className="wiz-rise mt-6 grid gap-4 sm:grid-cols-[auto_1fr]" style={{ animationDelay: '0.45s' }}>
                {qrSrc && (
                  <img src={qrSrc} alt="QR code for your card" className="mx-auto h-36 w-36 rounded-2xl border border-gray-100 bg-white p-2 shadow-sm" />
                )}
                <ol className="space-y-2 rounded-2xl bg-white/80 p-4 text-left text-sm text-gray-600 shadow-sm">
                  <li><b className="text-gray-900">1.</b> Open Instagram → your profile → <b>Edit profile</b></li>
                  <li><b className="text-gray-900">2.</b> Tap <b>Links</b> → <b>Add external link</b></li>
                  <li><b className="text-gray-900">3.</b> Paste your link and save. Done!</li>
                </ol>
              </div>

              <div className="wiz-rise mt-6 flex flex-col gap-3 sm:flex-row" style={{ animationDelay: '0.55s' }}>
                <button
                  onClick={() => navigate('/')}
                  className="flex-1 rounded-2xl bg-gray-900 px-6 py-3.5 font-bold text-white transition hover:bg-black"
                >
                  Go to my editor
                </button>
                <a
                  href={`/card/${card.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 rounded-2xl border border-gray-200 bg-white px-6 py-3.5 text-center font-bold text-gray-700 transition hover:bg-gray-50"
                >
                  View my card ↗
                </a>
              </div>
              <p className="wiz-rise mt-4 text-sm text-gray-500" style={{ animationDelay: '0.65s' }}>
                Tip: in the editor you can also make a printable <b>visiting card</b> with your QR code.
              </p>
            </div>
          ) : (
            <form onSubmit={handleContinue} className="mx-auto max-w-lg lg:mx-0">
              <h1 className="text-3xl font-bold leading-tight text-gray-900 font-outfit sm:text-4xl">{STEPS[stepIndex].title}</h1>
              <p className="mt-2 text-gray-500">{STEPS[stepIndex].subtitle}</p>

              <div className="mt-8 space-y-5">
                {step === 'link' && (
                  <div className="wiz-rise">
                    <div
                      className={`flex items-stretch overflow-hidden rounded-2xl border-2 bg-white shadow-sm transition focus-within:ring-4 ${slugStatus === 'taken' || slugStatus === 'invalid' ? 'border-red-300 focus-within:ring-red-100' : slugOk ? 'border-green-400 focus-within:ring-green-100' : 'border-gray-200 focus-within:ring-indigo-100'}`}
                    >
                      <span className="flex items-center bg-gray-50 pl-4 pr-1 text-sm font-semibold text-gray-400 sm:text-base">
                        {host}/card/
                      </span>
                      <input
                        autoFocus
                        value={card.slug}
                        onChange={e => update('slug', sanitizeSlug(e.target.value))}
                        className="min-w-0 flex-1 bg-white py-4 pr-4 text-lg font-bold text-indigo-600 outline-none"
                        placeholder="yourname"
                        aria-label="Your link"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                      />
                    </div>
                    <p aria-live="polite" className={`mt-2 px-1 text-sm font-semibold ${SLUG_HINTS[slugStatus].className}`}>
                      {SLUG_HINTS[slugStatus].text}
                    </p>
                  </div>
                )}

                {step === 'about' && (
                  <>
                    <div className="wiz-rise">
                      <label className={labelClass} htmlFor="ob-name">Your name *</label>
                      <input id="ob-name" autoFocus value={card.name} onChange={e => update('name', e.target.value)} className={inputClass} placeholder="e.g. Sara Ahmed" />
                    </div>
                    <div className="wiz-rise grid gap-4 sm:grid-cols-2" style={{ animationDelay: '0.06s' }}>
                      <div>
                        <label className={labelClass} htmlFor="ob-title">What you do</label>
                        <input id="ob-title" value={card.title} onChange={e => update('title', e.target.value)} className={inputClass} placeholder="e.g. Makeup Artist" />
                      </div>
                      <div>
                        <label className={labelClass} htmlFor="ob-company">Business / brand</label>
                        <input id="ob-company" value={card.company} onChange={e => update('company', e.target.value)} className={inputClass} placeholder="e.g. Glow Studio" />
                      </div>
                    </div>
                    <div className="wiz-rise" style={{ animationDelay: '0.12s' }}>
                      <label className={labelClass} htmlFor="ob-bio">Short bio</label>
                      <textarea
                        id="ob-bio"
                        rows={3}
                        maxLength={160}
                        value={card.bio}
                        onChange={e => update('bio', e.target.value)}
                        className={`${inputClass} resize-none`}
                        placeholder="One or two lines about you or your business."
                      />
                      <p className="mt-1 text-right text-xs text-gray-400">{card.bio.length}/160</p>
                    </div>
                  </>
                )}

                {step === 'contact' && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {([
                      { field: 'phone', label: 'Phone', type: 'tel', placeholder: '+92 300 1234567' },
                      { field: 'email', label: 'Email', type: 'email', placeholder: 'you@example.com' },
                      { field: 'website', label: 'Website', type: 'text', placeholder: 'www.yourbrand.com' },
                      { field: 'location', label: 'City', type: 'text', placeholder: 'e.g. Lahore' },
                    ] as const).map((item, i) => (
                      <div key={item.field} className="wiz-rise" style={{ animationDelay: `${i * 0.05}s` }}>
                        <label className={labelClass} htmlFor={`ob-${item.field}`}>{item.label}</label>
                        <input
                          id={`ob-${item.field}`}
                          type={item.type}
                          autoFocus={i === 0}
                          value={card[item.field]}
                          onChange={e => update(item.field, e.target.value)}
                          className={inputClass}
                          placeholder={item.placeholder}
                        />
                      </div>
                    ))}
                  </div>
                )}

                {step === 'links' && (
                  <>
                    <div className="space-y-2.5">
                      {SOCIAL_PRESETS.map((preset, i) => {
                        const filled = !!handles[preset.platform]?.trim();
                        return (
                          <div
                            key={preset.platform}
                            className={`wiz-rise flex items-center gap-3 rounded-2xl border bg-white p-2 pl-3 shadow-sm transition ${filled ? 'border-indigo-300 ring-2 ring-indigo-50' : 'border-gray-200'}`}
                            style={{ animationDelay: `${i * 0.04}s` }}
                          >
                            <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl transition ${filled ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
                              <SocialIcon platform={preset.platform} />
                            </span>
                            <input
                              value={handles[preset.platform] ?? ''}
                              onChange={e => setHandle(preset.platform, e.target.value)}
                              className="min-w-0 flex-1 bg-transparent py-2 text-base font-medium outline-none placeholder:text-gray-300"
                              placeholder={`${preset.platform === 'Twitter' ? 'X' : preset.platform} ${preset.placeholder}`}
                              aria-label={`${preset.platform} ${preset.placeholder}`}
                              autoCapitalize="none"
                              autoCorrect="off"
                            />
                          </div>
                        );
                      })}
                    </div>

                    <div className="wiz-rise pt-2" style={{ animationDelay: '0.3s' }}>
                      <div className="mb-2 flex items-center justify-between">
                        <p className={labelClass}>Big buttons</p>
                        {card.customLinks.length < 3 && (
                          <button
                            type="button"
                            onClick={() => update('customLinks', [...card.customLinks, { id: newId(), title: '', url: '' } as CustomLink])}
                            className="text-sm font-bold text-indigo-600 hover:text-indigo-800"
                          >
                            + Add button
                          </button>
                        )}
                      </div>
                      {card.customLinks.length === 0 && (
                        <button
                          type="button"
                          onClick={() => update('customLinks', [{ id: newId(), title: '', url: '' }])}
                          className="w-full rounded-2xl border-2 border-dashed border-gray-200 bg-white/60 px-4 py-4 text-sm font-semibold text-gray-400 transition hover:border-indigo-300 hover:text-indigo-600"
                        >
                          + Add a button like “Shop now” or “Book a call”
                        </button>
                      )}
                      <div className="space-y-3">
                        {card.customLinks.map(link => (
                          <div key={link.id} className="wiz-pop flex gap-2 rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
                            <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                              <input
                                value={link.title}
                                maxLength={60}
                                onChange={e => setCustomLink(link.id, 'title', e.target.value)}
                                className="rounded-xl border border-gray-100 bg-gray-50 px-3 py-2.5 text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500"
                                placeholder="Label, e.g. Shop now"
                                aria-label="Button label"
                              />
                              <input
                                type="url"
                                value={link.url}
                                onChange={e => setCustomLink(link.id, 'url', e.target.value.trim())}
                                className="rounded-xl border border-gray-100 bg-gray-50 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                                placeholder="https://…"
                                aria-label="Button link"
                                autoCapitalize="none"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => update('customLinks', card.customLinks.filter(l => l.id !== link.id))}
                              aria-label="Remove button"
                              className="px-1 text-gray-300 transition hover:text-red-500"
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                {step === 'style' && (
                  <>
                    <div>
                      <p className={labelClass}>Colours</p>
                      <div className="grid grid-cols-5 gap-2.5 sm:gap-3">
                        {PALETTES.map((palette, i) => {
                          const selected = card.themeColor === palette.primary && card.secondaryColor === palette.secondary;
                          return (
                            <button
                              key={palette.id}
                              type="button"
                              onClick={() => setCard(prev => ({ ...prev, themeColor: palette.primary, secondaryColor: palette.secondary }))}
                              title={palette.name}
                              aria-label={palette.name}
                              aria-pressed={selected}
                              className={`wiz-pop aspect-square rounded-2xl shadow-sm transition hover:scale-105 ${selected ? 'ring-4 ring-indigo-500 ring-offset-2' : ''}`}
                              style={{ background: `linear-gradient(135deg, ${palette.primary}, ${palette.secondary})`, animationDelay: `${i * 0.04}s` }}
                            >
                              {selected && <span className="text-xl font-black text-white">✓</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="wiz-rise" style={{ animationDelay: '0.2s' }}>
                      <p className={labelClass}>Layout</p>
                      <div className="grid grid-cols-2 gap-3">
                        {([
                          { id: 'standard', name: 'Standard', hint: 'Big photo, spacious' },
                          { id: 'compact', name: 'Compact', hint: 'More on one screen' },
                        ] as { id: CardLayout; name: string; hint: string }[]).map(option => {
                          const selected = (card.layout ?? 'standard') === option.id;
                          return (
                            <button
                              key={option.id}
                              type="button"
                              onClick={() => update('layout', option.id)}
                              aria-pressed={selected}
                              className={`rounded-2xl border-2 bg-white p-4 text-left transition ${selected ? 'border-indigo-600 shadow-md' : 'border-gray-100 hover:border-indigo-200'}`}
                            >
                              <p className="font-bold text-gray-900">{option.name}</p>
                              <p className="text-xs text-gray-500">{option.hint}</p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="flex justify-center pt-2 lg:hidden">{phone}</div>
                  </>
                )}
              </div>

              <div className="mt-10 flex items-center gap-3">
                {stepIndex > 0 && (
                  <button
                    type="button"
                    onClick={() => goTo(stepIndex - 1)}
                    className="rounded-2xl border border-gray-200 bg-white px-5 py-4 font-bold text-gray-600 transition hover:bg-gray-50"
                  >
                    Back
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isPublishing || (step === 'link' && slugStatus === 'checking')}
                  className="group flex flex-1 items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 py-4 text-lg font-bold text-white shadow-xl shadow-indigo-200 transition hover:bg-indigo-700 active:scale-[0.98] disabled:opacity-60"
                >
                  {isPublishing ? (
                    <>
                      <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                      Publishing…
                    </>
                  ) : step === 'style' ? (
                    'Publish my card 🚀'
                  ) : (
                    <>
                      Continue
                      <span className="transition group-hover:translate-x-1">→</span>
                    </>
                  )}
                </button>
              </div>
              {step !== 'link' && step !== 'about' && step !== 'style' && (
                <button type="button" onClick={() => goTo(stepIndex + 1)} className="mt-3 w-full text-center text-sm font-semibold text-gray-400 hover:text-gray-600">
                  Skip this step
                </button>
              )}
            </form>
          )}
        </div>

        <aside className="sticky top-8 hidden flex-col items-center lg:flex">
          <p className="mb-4 text-[10px] font-black uppercase tracking-[0.3em] text-indigo-400">Live preview</p>
          {phone}
        </aside>
      </main>
    </div>
  );
};

export default Onboarding;
