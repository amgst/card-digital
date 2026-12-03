/**
 * Draws a standard 3.5" × 2" visiting card (front + back) on canvas at 300 dpi,
 * so the result is sharp enough for print shops and small enough to share.
 */
import QRCode from 'qrcode';
import { BusinessCardStyle, CardData } from '../types';

export const CARD_WIDTH = 1050; // 3.5in @ 300dpi
export const CARD_HEIGHT = 600; // 2in @ 300dpi

export const BUSINESS_CARD_STYLES: { id: BusinessCardStyle; name: string; hint: string }[] = [
  { id: 'classic', name: 'Classic', hint: 'Clean white with colour accent' },
  { id: 'bold', name: 'Bold', hint: 'Full colour, white text' },
  { id: 'minimal', name: 'Minimal', hint: 'Centered, elegant' },
];

// Lucide-style 24×24 stroke icons, drawn with Path2D.
const ICONS = {
  phone:
    'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z',
  email: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M22 7l-10 6L2 7',
  website:
    'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z M2 12h20 M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z',
  location: 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z M12 7a3 3 0 1 0 0 6a3 3 0 1 0 0-6z',
} as const;

type IconKey = keyof typeof ICONS;
type Ctx = CanvasRenderingContext2D;
interface ContactLine {
  icon: IconKey;
  text: string;
}

const contactLines = (d: CardData): ContactLine[] =>
  [
    { icon: 'phone' as const, text: d.phone },
    { icon: 'email' as const, text: d.email },
    { icon: 'website' as const, text: d.website.replace(/^https?:\/\//i, '').replace(/\/$/, '') },
    { icon: 'location' as const, text: d.location },
  ].filter(line => line.text?.trim());

const initialsOf = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('') || 'TC';

const setFont = (ctx: Ctx, weight: number, size: number, family: 'Outfit' | 'Inter') => {
  ctx.font = `${weight} ${size}px ${family}, system-ui, sans-serif`;
};

/** Shrink the font until text fits; returns the size used. */
const fitFont = (
  ctx: Ctx,
  text: string,
  weight: number,
  family: 'Outfit' | 'Inter',
  maxSize: number,
  minSize: number,
  maxWidth: number
) => {
  let size = maxSize;
  setFont(ctx, weight, size, family);
  while (size > minSize && ctx.measureText(text).width > maxWidth) {
    size -= 2;
    setFont(ctx, weight, size, family);
  }
  return size;
};

const ellipsize = (ctx: Ctx, text: string, maxWidth: number) => {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
};

const drawIcon = (ctx: Ctx, key: IconKey, x: number, y: number, size: number, color: string) => {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(ICONS[key]));
  ctx.restore();
};

const diagonalGradient = (ctx: Ctx, from: string, to: string) => {
  const g = ctx.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
  g.addColorStop(0, from);
  g.addColorStop(1, to);
  return g;
};

const roundRect = (ctx: Ctx, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

/** Left-aligned contact list ending at yBottom. */
const drawContactList = (
  ctx: Ctx,
  lines: ContactLine[],
  x: number,
  yBottom: number,
  maxWidth: number,
  textColor: string,
  iconColor: string
) => {
  const lineHeight = 48;
  let y = yBottom - lines.length * lineHeight + lineHeight / 2;
  setFont(ctx, 500, 25, 'Inter');
  ctx.textBaseline = 'middle';
  for (const line of lines) {
    drawIcon(ctx, line.icon, x, y - 13, 26, iconColor);
    ctx.fillStyle = textColor;
    ctx.fillText(ellipsize(ctx, line.text, maxWidth - 46), x + 46, y + 1);
    y += lineHeight;
  }
  ctx.textBaseline = 'alphabetic';
};

function drawFront(ctx: Ctx, d: CardData, style: BusinessCardStyle) {
  const name = d.name.trim() || 'Your Name';
  const lines = contactLines(d);
  ctx.textAlign = 'left';

  if (style === 'classic') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
    const bar = ctx.createLinearGradient(0, 0, 0, CARD_HEIGHT);
    bar.addColorStop(0, d.themeColor);
    bar.addColorStop(1, d.secondaryColor);
    ctx.fillStyle = bar;
    ctx.fillRect(0, 0, 28, CARD_HEIGHT);

    // Monogram
    const cx = CARD_WIDTH - 140;
    const cy = 140;
    ctx.fillStyle = diagonalGradient(ctx, d.themeColor, d.secondaryColor);
    ctx.beginPath();
    ctx.arc(cx, cy, 66, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setFont(ctx, 700, 50, 'Outfit');
    ctx.fillText(initialsOf(name), cx, cy + 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    const left = 90;
    const textWidth = CARD_WIDTH - left - 260;
    fitFont(ctx, name, 700, 'Outfit', 62, 34, textWidth);
    ctx.fillStyle = '#111827';
    ctx.fillText(name, left, 145);
    if (d.title) {
      setFont(ctx, 600, 28, 'Inter');
      ctx.fillStyle = d.themeColor;
      ctx.fillText(ellipsize(ctx, d.title, textWidth), left, 195);
    }
    if (d.company) {
      setFont(ctx, 500, 25, 'Inter');
      ctx.fillStyle = '#6b7280';
      ctx.fillText(ellipsize(ctx, d.company, textWidth), left, d.title ? 235 : 195);
    }
    ctx.fillStyle = d.themeColor;
    ctx.fillRect(left, 280, 80, 5);
    drawContactList(ctx, lines, left, CARD_HEIGHT - 55, CARD_WIDTH - left - 70, '#374151', d.themeColor);
    return;
  }

  if (style === 'bold') {
    ctx.fillStyle = diagonalGradient(ctx, d.themeColor, d.secondaryColor);
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
    // Soft decorative shapes
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.arc(CARD_WIDTH - 60, -40, 300, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(CARD_WIDTH - 20, CARD_HEIGHT + 60, 180, 0, Math.PI * 2);
    ctx.fill();

    // Monogram outline
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 4;
    roundRect(ctx, CARD_WIDTH - 200, 70, 120, 120, 28);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setFont(ctx, 700, 46, 'Outfit');
    ctx.fillText(initialsOf(name), CARD_WIDTH - 140, 132);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    const left = 80;
    const textWidth = CARD_WIDTH - left - 260;
    fitFont(ctx, name, 700, 'Outfit', 66, 34, textWidth);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(name, left, 145);
    const role = [d.title, d.company].filter(Boolean).join('  ·  ');
    if (role) {
      setFont(ctx, 500, 27, 'Inter');
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.fillText(ellipsize(ctx, role, textWidth), left, 195);
    }
    drawContactList(ctx, lines, left, CARD_HEIGHT - 55, CARD_WIDTH - left - 80, '#ffffff', 'rgba(255,255,255,0.85)');
    return;
  }

  // minimal
  ctx.fillStyle = '#fafaf9';
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.strokeStyle = 'rgba(17,24,39,0.10)';
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 28, CARD_WIDTH - 56, CARD_HEIGHT - 56);
  ctx.textAlign = 'center';
  const mid = CARD_WIDTH / 2;
  const hasContacts = lines.length > 0;
  const baseY = hasContacts ? 215 : 270;

  fitFont(ctx, name, 600, 'Outfit', 60, 32, CARD_WIDTH - 200);
  ctx.fillStyle = '#111827';
  ctx.fillText(name, mid, baseY);
  if (d.title) {
    setFont(ctx, 600, 21, 'Inter');
    if ('letterSpacing' in ctx) (ctx as Ctx & { letterSpacing: string }).letterSpacing = '5px';
    ctx.fillStyle = d.themeColor;
    ctx.fillText(ellipsize(ctx, d.title.toUpperCase(), CARD_WIDTH - 220), mid, baseY + 50);
    if ('letterSpacing' in ctx) (ctx as Ctx & { letterSpacing: string }).letterSpacing = '0px';
  }
  if (d.company) {
    setFont(ctx, 500, 23, 'Inter');
    ctx.fillStyle = '#6b7280';
    ctx.fillText(ellipsize(ctx, d.company, CARD_WIDTH - 220), mid, baseY + (d.title ? 88 : 50));
  }
  ctx.fillStyle = d.themeColor;
  ctx.fillRect(mid - 30, baseY + 120, 60, 3);

  if (hasContacts) {
    setFont(ctx, 500, 22, 'Inter');
    ctx.fillStyle = '#4b5563';
    const rows = [lines.slice(0, 2), lines.slice(2, 4)].filter(row => row.length);
    rows.forEach((row, i) => {
      const text = row.map(line => line.text).join('   ·   ');
      ctx.fillText(ellipsize(ctx, text, CARD_WIDTH - 160), mid, baseY + 185 + i * 40);
    });
  }
  ctx.textAlign = 'left';
}

function drawBack(ctx: Ctx, d: CardData, style: BusinessCardStyle, qr: HTMLImageElement, url: string) {
  const dark = style === 'minimal';
  if (dark) {
    ctx.fillStyle = '#fafaf9';
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
    ctx.strokeStyle = 'rgba(17,24,39,0.10)';
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 28, CARD_WIDTH - 56, CARD_HEIGHT - 56);
  } else {
    ctx.fillStyle = diagonalGradient(ctx, d.themeColor, d.secondaryColor);
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  }

  // QR on a white tile
  const size = 330;
  const qx = 100;
  const qy = (CARD_HEIGHT - size) / 2;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, qx, qy, size, size, 28);
  ctx.fill();
  if (dark) {
    ctx.strokeStyle = 'rgba(17,24,39,0.12)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.drawImage(qr, qx + 22, qy + 22, size - 44, size - 44);

  const left = qx + size + 60;
  const maxWidth = CARD_WIDTH - left - 70;
  ctx.textAlign = 'left';
  fitFont(ctx, 'Scan to connect', 700, 'Outfit', 50, 30, maxWidth);
  ctx.fillStyle = dark ? '#111827' : '#ffffff';
  ctx.fillText('Scan to connect', left, 250);

  setFont(ctx, 500, 24, 'Inter');
  ctx.fillStyle = dark ? '#6b7280' : 'rgba(255,255,255,0.82)';
  ctx.fillText(ellipsize(ctx, 'Save my contact & see all my links', maxWidth), left, 298);

  const shortUrl = url.replace(/^https?:\/\//, '');
  fitFont(ctx, shortUrl, 600, 'Inter', 26, 15, maxWidth);
  ctx.fillStyle = dark ? d.themeColor : '#ffffff';
  ctx.fillText(shortUrl, left, 370);
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

const ensureFonts = async () => {
  try {
    await Promise.all([
      document.fonts.load('700 40px Outfit'),
      document.fonts.load('600 40px Outfit'),
      document.fonts.load('500 20px Inter'),
      document.fonts.load('600 20px Inter'),
    ]);
  } catch {
    // Fall back to system fonts.
  }
};

const newCanvas = (w = CARD_WIDTH, h = CARD_HEIGHT) => {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');
  return { canvas, ctx };
};

export interface RenderedBusinessCard {
  front: string;
  back: string;
}

export async function renderBusinessCard(
  data: CardData,
  style: BusinessCardStyle,
  url: string
): Promise<RenderedBusinessCard> {
  await ensureFonts();
  const qrSrc = await QRCode.toDataURL(url, {
    width: 600,
    margin: 0,
    errorCorrectionLevel: 'M',
    color: { dark: '#111827', light: '#ffffff' },
  });
  const qr = await loadImage(qrSrc);

  const front = newCanvas();
  drawFront(front.ctx, data, style);
  const back = newCanvas();
  drawBack(back.ctx, data, style, qr, url);

  return { front: front.canvas.toDataURL('image/png'), back: back.canvas.toDataURL('image/png') };
}

/** Front above back on one image, ready to share in chats. */
export async function combineSides(card: RenderedBusinessCard): Promise<Blob> {
  const pad = 60;
  const { canvas, ctx } = newCanvas(CARD_WIDTH + pad * 2, CARD_HEIGHT * 2 + pad * 3);
  ctx.fillStyle = '#eef0f4';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const [front, back] = await Promise.all([loadImage(card.front), loadImage(card.back)]);
  for (const [img, y] of [
    [front, pad],
    [back, pad * 2 + CARD_HEIGHT],
  ] as const) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.18)';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, pad, y, CARD_WIDTH, CARD_HEIGHT, 24);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
    ctx.save();
    roundRect(ctx, pad, y, CARD_WIDTH, CARD_HEIGHT, 24);
    ctx.clip();
    ctx.drawImage(img, pad, y);
    ctx.restore();
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Export failed'))), 'image/png')
  );
}
