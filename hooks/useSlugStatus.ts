import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../services/firebase';
import { RESERVED_SLUGS } from '../constants';

export type SlugStatus = 'idle' | 'checking' | 'available' | 'yours' | 'taken' | 'invalid';

export const SLUG_HINTS: Record<SlugStatus, { text: string; className: string }> = {
  idle: { text: 'Choose the link you want to place in your Instagram bio.', className: 'text-gray-400' },
  checking: { text: 'Checking availability…', className: 'text-gray-400' },
  available: { text: '✓ This link is available', className: 'text-green-600' },
  yours: { text: '✓ This is your link', className: 'text-green-600' },
  taken: { text: '✕ This link is already taken — try another', className: 'text-red-500' },
  invalid: { text: 'Use at least 3 letters or numbers (no leading/trailing dash, not a reserved word).', className: 'text-amber-600' },
};

export const sanitizeSlug = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');

/** Debounced check of whether `slug` is free, already the user's, or taken. */
export const useSlugStatus = (slug: string, user: User | null, ownSlug: string | null = null): SlugStatus => {
  const [status, setStatus] = useState<SlugStatus>('idle');

  useEffect(() => {
    if (!slug) {
      setStatus('idle');
      return;
    }
    if (slug.length < 3 || /^-|-$/.test(slug) || RESERVED_SLUGS.includes(slug)) {
      setStatus('invalid');
      return;
    }
    if (slug === ownSlug) {
      setStatus('yours');
      return;
    }

    setStatus('checking');
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const snap = await getDoc(doc(db, 'cards', slug));
        if (!active) return;
        if (!snap.exists()) {
          setStatus('available');
          return;
        }
        const owner = snap.data();
        const isMine =
          !!user &&
          (owner.ownerUid === user.uid || (!owner.ownerUid && !!user.email && owner.ownerEmail === user.email));
        setStatus(isMine ? 'yours' : 'taken');
      } catch {
        if (active) setStatus('idle');
      }
    }, 400);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [slug, ownSlug, user]);

  return status;
};
