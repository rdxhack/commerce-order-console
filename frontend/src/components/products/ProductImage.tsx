import { ImageOff } from 'lucide-react';

export default function ProductImage({ src, alt, className = 'h-32' }: { src: string | null; alt: string; className?: string }) {
  if (!src) {
    return <div role="img" aria-label={`${alt} (no image)`} className={`flex items-center justify-center rounded-lg bg-slate-100 text-slate-300 ${className}`}><ImageOff size={28} aria-hidden /></div>;
  }
  return <img src={src} alt={alt} loading="lazy" className={`w-full rounded-lg bg-slate-100 object-cover ${className}`} />;
}
