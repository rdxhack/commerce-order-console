import { Undo2, X } from 'lucide-react';
import type { ProductImage as ProductImageData } from '../../types';
import ImagePicker from './ImagePicker';
import ProductImage from './ProductImage';

export const MAX_IMAGES = 8;

export interface ImageChanges { files: File[]; removeIds: string[]; primaryId: string | null }
export const NO_IMAGE_CHANGES: ImageChanges = { files: [], removeIds: [], primaryId: null };

interface Props {
  existing: ProductImageData[];
  value: { files: File[]; removeIds: string[]; primaryId: string };
  onChange: (next: { files: File[]; removeIds: string[]; primaryId: string }) => void;
  disabled?: boolean;
}

/**
 * Edit-mode image control: shows the product's current images (choose the primary, mark for removal)
 * and lets new files be added. Nothing is sent until the form is saved.
 */
export default function ImageManager({ existing, value, onChange, disabled }: Props) {
  const kept = existing.filter((i) => !value.removeIds.includes(i.id));
  const slotsLeft = MAX_IMAGES - kept.length;

  const toggleRemove = (id: string) => {
    const removing = !value.removeIds.includes(id);
    const removeIds = removing ? [...value.removeIds, id] : value.removeIds.filter((r) => r !== id);
    const remaining = existing.filter((i) => !removeIds.includes(i.id));
    const primaryId = remaining.some((i) => i.id === value.primaryId) ? value.primaryId : (remaining[0]?.id ?? '');
    const files = value.files.slice(0, Math.max(0, MAX_IMAGES - remaining.length)); // keep total within the limit
    onChange({ files, removeIds, primaryId });
  };

  return (
    <div className="space-y-3">
      {existing.length > 0 && (
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-slate-700">Current images</legend>
          <ul className="flex flex-wrap gap-3">
            {existing.map((img, i) => {
              const removed = value.removeIds.includes(img.id);
              return (
                <li key={img.id} className="w-20 text-center" data-testid="existing-image">
                  <div className="relative">
                    <ProductImage src={img.url} alt={`Current image ${i + 1}`} variant="thumb" displayPx={80} className={`h-20 w-20 border border-slate-200 ${removed ? 'opacity-30' : ''}`} />
                    <button type="button" disabled={disabled} onClick={() => toggleRemove(img.id)}
                      className="absolute -right-1.5 -top-1.5 rounded-full bg-slate-800 p-0.5 text-white" aria-label={removed ? `Keep image ${i + 1}` : `Remove image ${i + 1}`}>
                      {removed ? <Undo2 size={12} /> : <X size={12} />}
                    </button>
                  </div>
                  {!removed ? (
                    <label className="mt-1 flex items-center justify-center gap-1 text-xs text-slate-600">
                      <input type="radio" name="primary-image" checked={value.primaryId === img.id} disabled={disabled} onChange={() => onChange({ ...value, primaryId: img.id })} aria-label={`Make image ${i + 1} primary`} />
                      Primary
                    </label>
                  ) : <p className="mt-1 text-xs text-red-600">Will be removed</p>}
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}
      <ImagePicker files={value.files} onChange={(files) => onChange({ ...value, files })} slotsLeft={slotsLeft} disabled={disabled} label={existing.length ? 'Add more images' : 'Images (optional)'} />
    </div>
  );
}
