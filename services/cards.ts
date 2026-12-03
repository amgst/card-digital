import type { User } from 'firebase/auth';
import { collection, doc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { CardData } from '../types';

export const saveCard = async (user: User, card: CardData) => {
  await setDoc(doc(db, 'cards', card.slug), {
    ...card,
    ownerUid: user.uid,
    ownerEmail: user.email ?? '',
    updatedAt: new Date().toISOString(),
  });
};

export const userHasCard = async (user: User) => {
  const snap = await getDocs(query(collection(db, 'cards'), where('ownerUid', '==', user.uid)));
  return !snap.empty;
};

/** Profile record in `users/{uid}` so the user base lives in our own database. */
export const saveUserProfile = async (
  user: User,
  fields: { displayName?: string; cardSlug?: string; onboarded?: boolean }
) => {
  const provider = user.providerData[0]?.providerId ?? 'password';
  await setDoc(
    doc(db, 'users', user.uid),
    {
      email: user.email ?? '',
      signInMethod: provider === 'google.com' ? 'google' : 'password',
      createdAt: user.metadata.creationTime ?? new Date().toISOString(),
      lastLoginAt: new Date().toISOString(),
      plan: 'free',
      ...(fields.displayName !== undefined && { displayName: fields.displayName }),
      ...(fields.cardSlug !== undefined && { cardSlug: fields.cardSlug }),
      ...(fields.onboarded && { onboardedAt: serverTimestamp() }),
    },
    { merge: true }
  );
};
