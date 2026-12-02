/**
 * Serves /card/:slug with per-card <title> and Open Graph tags, so links shared on
 * WhatsApp, Instagram DMs, X, etc. show the person's name and bio instead of the
 * generic site preview. The React app then boots from the same HTML as usual.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const PROJECT_ID = process.env.VITE_FIREBASE_PROJECT_ID;
const SLUG_PATTERN = /^[a-z0-9-]{1,64}$/;

type FirestoreFields = Record<string, { stringValue?: string }>;

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const truncate = (value: string, max: number) =>
  value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;

let cachedShell: string | null = null;

async function loadShell(origin: string): Promise<string> {
  if (cachedShell) return cachedShell;
  try {
    cachedShell = await readFile(path.join(process.cwd(), 'dist', 'index.html'), 'utf8');
  } catch {
    const res = await fetch(`${origin}/index.html`);
    if (!res.ok) throw new Error(`Shell fetch failed: ${res.status}`);
    cachedShell = await res.text();
  }
  return cachedShell;
}

async function loadCard(slug: string): Promise<FirestoreFields | null> {
  if (!PROJECT_ID) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/cards/${encodeURIComponent(slug)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const json = (await res.json()) as { fields?: FirestoreFields };
  return json.fields ?? null;
}

function injectMeta(shell: string, tags: string): string {
  const stripped = shell
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+(?:name|property)="(?:description|og:[^"]+|twitter:[^"]+)"[\s\S]*?>/gi, '');
  return stripped.replace('</head>', `${tags}\n  </head>`);
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const slug = (url.searchParams.get('slug') ?? '').toLowerCase();
  const pageUrl = `${url.origin}/card/${slug}`;

  let shell: string;
  try {
    shell = await loadShell(url.origin);
  } catch (error) {
    console.error(error);
    return new Response('Temporarily unavailable', { status: 503 });
  }

  let fields: FirestoreFields | null = null;
  if (SLUG_PATTERN.test(slug)) {
    try {
      fields = await loadCard(slug);
    } catch (error) {
      console.error('Card lookup failed', error);
    }
  }

  if (!fields) {
    return new Response(shell, {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=60' },
    });
  }

  const get = (key: string) => (fields?.[key]?.stringValue ?? '').trim();
  const name = get('name') || slug;
  const role = [get('title'), get('company')].filter(Boolean).join(' at ');
  const title = truncate(role ? `${name} · ${role}` : name, 70);
  const description = truncate(
    get('bio') || `Tap to see ${name}'s links, contact details and socials.`,
    160
  );

  const tags = [
    `<title>${escapeHtml(title)} | TheCard</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${escapeHtml(pageUrl)}" />`,
    `<meta property="og:type" content="profile" />`,
    `<meta property="og:site_name" content="TheCard" />`,
    `<meta property="og:url" content="${escapeHtml(pageUrl)}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
  ].map(tag => `    ${tag}`).join('\n');

  return new Response(injectMeta(shell, tags), {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      // Cache at Vercel's edge for 5 min; serve stale while refreshing so edits show up quickly.
      'cache-control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400',
    },
  });
}
