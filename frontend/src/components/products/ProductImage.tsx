import { ImageOff } from 'lucide-react';
import { resized, srcSet } from '../../utils/images';

/**
 * Each block asks for the size it actually displays, so the browser never downloads a 4 MB original
 * into a 64px thumbnail (the server resizes on demand; see GET /uploads/<file>?w=).
 *  - card:  4:3 box, centre-cropped to a uniform grid        (~280px wide, 2x for retina)
 *  - main:  4:3 box, whole image visible (letterboxed)       (~440px wide, 2x for retina)
 *  - thumb: small fixed square, cropped; size it via className and tell the browser its CSS width with `displayPx`
 *    (without a `sizes` hint browsers assume 100vw and pick a larger file than needed)
 */
const VARIANTS = {
  card: { box: 'aspect-[4/3] w-full', fit: 'object-cover', src: 640, widths: [320, 640, 1280], sizes: '(min-width: 1024px) 280px, (min-width: 640px) 45vw, 90vw' },
  main: { box: 'aspect-[4/3] w-full', fit: 'object-contain', src: 1280, widths: [640, 1280], sizes: '(min-width: 1024px) 440px, 90vw' },
  thumb: { box: '', fit: 'object-cover', src: 160, widths: [160, 320], sizes: undefined },
} as const;

interface Props { src: string | null; alt: string; variant?: keyof typeof VARIANTS; className?: string; displayPx?: number }

export default function ProductImage({ src, alt, variant = 'card', className = '', displayPx = 64 }: Props) {
  const v = VARIANTS[variant];
  const box = `${v.box} ${className}`.trim();
  if (!src) {
    return <div role="img" aria-label={`${alt} (no image)`} className={`flex items-center justify-center rounded-lg bg-slate-100 text-slate-300 ${box}`}><ImageOff size={variant === 'thumb' ? 16 : 28} aria-hidden /></div>;
  }
  return (
    <img
      src={resized(src, v.src)} srcSet={srcSet(src, v.widths)} sizes={variant === 'thumb' ? `${displayPx}px` : v.sizes} alt={alt} loading="lazy" decoding="async"
      className={`rounded-lg bg-slate-100 ${v.fit} ${box}`}
    />
  );
}
