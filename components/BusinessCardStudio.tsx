import React, { useEffect, useState } from 'react';
import { BusinessCardStyle, CardData } from '../types';
import {
  BUSINESS_CARD_STYLES,
  combineSides,
  renderBusinessCard,
  RenderedBusinessCard,
} from '../utils/businessCard';
import { useToast } from './Toast';

interface Props {
  data: CardData;
  cardUrl: string;
  isPublished: boolean;
  onStyleChange: (style: BusinessCardStyle) => void;
}

const fileBase = (name: string) => (name.trim() || 'business-card').replace(/[^a-z0-9]+/gi, '-').toLowerCase();

const triggerDownload = (href: string, filename: string) => {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
};

export const BusinessCardStudio: React.FC<Props> = ({ data, cardUrl, isPublished, onStyleChange }) => {
  const toast = useToast();
  const style = data.businessCardStyle ?? 'classic';
  const [rendered, setRendered] = useState<RenderedBusinessCard | null>(null);
  const [showBack, setShowBack] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const { name, title, company, phone, email, website, location, themeColor, secondaryColor } = data;

  // Re-draw shortly after edits stop.
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      renderBusinessCard(data, style, cardUrl)
        .then(result => active && setRendered(result))
        .catch(error => console.error('Business card render failed', error));
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, title, company, phone, email, website, location, themeColor, secondaryColor, style, cardUrl]);

  const base = fileBase(name);

  const handleShare = async () => {
    if (!rendered) return;
    setIsBusy(true);
    try {
      const blob = await combineSides(rendered);
      const file = new File([blob], `${base}-visiting-card.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `${name}'s visiting card`, text: cardUrl });
      } else {
        const url = URL.createObjectURL(blob);
        triggerDownload(url, file.name);
        window.setTimeout(() => URL.revokeObjectURL(url), 2000);
        toast('Image downloaded — attach it in WhatsApp, Instagram or email.');
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        toast('Could not share the card. Try downloading instead.', 'error');
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handlePrint = () => {
    if (!rendered) return;
    const win = window.open('', '_blank');
    if (!win) {
      toast('Allow pop-ups for this site to print your card.', 'error');
      return;
    }
    win.document.write(`<!doctype html><html><head><title>${base} — print</title>
<style>
  @page { margin: 12mm; }
  body { margin: 0; font-family: system-ui, sans-serif; color: #374151; }
  .hint { font-size: 12px; margin-bottom: 10mm; }
  .sheet { display: flex; flex-wrap: wrap; gap: 8mm; }
  img { width: 3.5in; height: 2in; outline: 1px dashed #9ca3af; outline-offset: 0; }
  @media print { .hint { display: none; } }
</style></head><body>
<p class="hint">Printed at real size (3.5 × 2 in). Cut along the dashed lines. For a print shop, use the Front/Back PNG downloads instead.</p>
<div class="sheet"><img src="${rendered.front}" alt="Front"><img src="${rendered.back}" alt="Back"></div>
<script>window.onload = () => setTimeout(() => window.print(), 200);<\/script>
</body></html>`);
    win.document.close();
  };

  return (
    <div className="overflow-hidden rounded-[2rem] border border-gray-200 bg-white shadow-xl sm:rounded-[2.5rem]">
      <div className="flex flex-col gap-1 border-b border-gray-100 p-5 sm:p-8">
        <p className="text-[10px] font-black uppercase tracking-widest text-indigo-600">New</p>
        <h2 className="text-2xl font-bold text-gray-900 font-outfit sm:text-3xl">Visiting Card</h2>
        <p className="text-sm text-gray-500">
          A standard 3.5 × 2 in (85 × 55 mm) card made from your details. Share it as an image or print it — the QR on the
          back opens your online card.
        </p>
      </div>

      <div className="grid gap-8 p-5 sm:p-8 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-2">
          <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Design</p>
          <div className="grid grid-cols-3 gap-3 lg:grid-cols-1" role="radiogroup" aria-label="Visiting card design">
            {BUSINESS_CARD_STYLES.map(option => {
              const selected = style === option.id;
              return (
                <button
                  key={option.id}
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onStyleChange(option.id)}
                  className={`rounded-2xl border-2 p-3 text-left transition sm:p-4 ${selected ? 'border-indigo-600 bg-indigo-50' : 'border-gray-100 hover:border-indigo-100'}`}
                >
                  <p className="text-sm font-bold text-gray-800">{option.name}</p>
                  <p className="hidden text-xs text-gray-500 sm:block">{option.hint}</p>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-gray-400">Colours come from your Theme tab.</p>
        </div>

        <div className="space-y-4 lg:col-span-3">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Preview</p>
            <div className="flex rounded-full bg-gray-100 p-1 text-xs font-bold">
              {(['Front', 'Back'] as const).map(side => {
                const active = (side === 'Back') === showBack;
                return (
                  <button
                    key={side}
                    onClick={() => setShowBack(side === 'Back')}
                    aria-pressed={active}
                    className={`rounded-full px-4 py-1.5 transition ${active ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}
                  >
                    {side}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="aspect-[1050/600] w-full overflow-hidden rounded-2xl bg-gray-100 shadow-lg ring-1 ring-black/5">
            {rendered ? (
              <img
                src={showBack ? rendered.back : rendered.front}
                alt={`Visiting card ${showBack ? 'back' : 'front'}`}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full items-center justify-center text-xs font-bold uppercase tracking-widest text-gray-300">
                Drawing card…
              </div>
            )}
          </div>

          {!isPublished && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700">
              Publish your card so the QR code on the back opens a live page.
            </p>
          )}

          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={handleShare}
              disabled={!rendered || isBusy}
              className="col-span-2 rounded-2xl bg-indigo-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-100 transition hover:bg-indigo-700 disabled:opacity-50 sm:col-span-1"
            >
              {isBusy ? 'Preparing…' : 'Share Card Image'}
            </button>
            <button
              onClick={handlePrint}
              disabled={!rendered}
              className="col-span-2 rounded-2xl border border-gray-200 py-3.5 text-sm font-bold text-gray-700 transition hover:bg-gray-50 disabled:opacity-50 sm:col-span-1"
            >
              Print (real size)
            </button>
          </div>
          {rendered && (
            <p className="text-center text-xs text-gray-400">
              For a print shop:{' '}
              <button onClick={() => triggerDownload(rendered.front, `${base}-front.png`)} className="font-bold text-indigo-600 hover:underline">
                Front PNG
              </button>{' '}
              ·{' '}
              <button onClick={() => triggerDownload(rendered.back, `${base}-back.png`)} className="font-bold text-indigo-600 hover:underline">
                Back PNG
              </button>{' '}
              (300 dpi)
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
