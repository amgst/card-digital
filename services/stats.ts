import { doc, getDoc, increment, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { CardStats } from '../types';

const EMPTY_STATS: CardStats = { views: 0, clicks: 0, linkClicks: {} };

const sessionKey = (slug: string) => `viewed:${slug}`;

/** Count one view per browser session. Failures are ignored so tracking never breaks the card. */
export const recordView = async (slug: string) => {
  try {
    if (sessionStorage.getItem(sessionKey(slug))) return;
    sessionStorage.setItem(sessionKey(slug), '1');
  } catch {
    // Storage unavailable (private mode etc.) — still count the view.
  }

  try {
    await setDoc(doc(db, 'stats', slug), { views: increment(1) }, { merge: true });
  } catch (error) {
    console.warn('Could not record view', error);
  }
};

export const recordClick = async (slug: string, linkId: string) => {
  try {
    await setDoc(
      doc(db, 'stats', slug),
      { clicks: increment(1), linkClicks: { [linkId]: increment(1) } },
      { merge: true }
    );
  } catch (error) {
    console.warn('Could not record click', error);
  }
};

export const fetchStats = async (slug: string): Promise<CardStats> => {
  const snap = await getDoc(doc(db, 'stats', slug));
  if (!snap.exists()) return EMPTY_STATS;
  const data = snap.data() as Partial<CardStats>;
  return {
    views: data.views ?? 0,
    clicks: data.clicks ?? 0,
    linkClicks: data.linkClicks ?? {},
  };
};
