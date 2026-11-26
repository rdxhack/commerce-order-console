import { ImagePlus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { assessDimensions, MIN_SIZE, readDimensions, RECOMMENDED } from '../../utils/images';

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_PER_UPLOAD = 5;

/** Client-side pre-checks for a better UX; the server re-validates everything (magic bytes, size, limits). */
export function checkFiles(files: File[], slotsLeft: number): { ok: File[]; problems: string[] } {
  const problems: string[] = [];
  const ok: File[] = [];
  for (const f of files) {
    if (!ALLOWED_IMAGE_TYPES.includes(f.type)) problems.push(`"${f.name}" is not a JPEG, PNG, WebP or GIF image`);
    else if (f.size > MAX_IMAGE_BYTES) problems.push(`"${f.name}" is larger than 5 MB`);
    else ok.push(f);
  }
  const limit = Math.min(MAX_PER_UPLOAD, slotsLeft);
  if (ok.length > limit) {
    problems.push(`Only ${limit} more image${limit === 1 ? '' : 's'} can be added right now; extra files were ignored`);
    ok.length = limit;
  }
  return { ok, problems };
}

interface Props { files: File[]; onChange: (files: File[]) => void; slotsLeft?: number; disabled?: boolean; label?: string }

export default function ImagePicker({ files, onChange, slotsLeft = 8, disabled, label = 'Images' }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [advice, setAdvice] = useState<Record<string, string[]>>({}); // file key -> non-blocking size advice
  const key = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;
  const previews = useMemo(() => files.map((f) => ({ file: f, url: URL.createObjectURL(f) })), [files]);
  useEffect(() => () => previews.forEach((p) => URL.revokeObjectURL(p.url)), [previews]);

  // Read pixel sizes of the selected files and show advice (never blocks the upload).
  useEffect(() => {
    let cancelled = false;
    files.filter((f) => !(key(f) in advice)).forEach(async (f) => {
      const dims = await readDimensions(f);
      if (!cancelled && dims) setAdvice((a) => ({ ...a, [key(f)]: assessDimensions(dims.width, dims.height) }));
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);

  const pick = (picked: FileList | null) => {
    if (!picked) return;
    const { ok, problems: found } = checkFiles([...files, ...picked], slotsLeft);
    setProblems(found);
    onChange(ok);
    if (input.current) input.current.value = '';
  };

  return (
    <div>
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <button type="button" className="btn-secondary" disabled={disabled || slotsLeft <= 0} onClick={() => input.current?.click()}>
        <ImagePlus size={16} aria-hidden /> Choose images
      </button>
      <input ref={input} type="file" multiple accept={ALLOWED_IMAGE_TYPES.join(',')} className="sr-only" aria-label={`${label} file input`} onChange={(e) => pick(e.target.files)} />
      <p className="mt-1 text-xs text-slate-500">JPEG, PNG, WebP or GIF · up to 5 MB each · {slotsLeft} slot{slotsLeft === 1 ? '' : 's'} left</p>
      <p className="text-xs text-slate-500" data-testid="image-size-guide">Best size: <strong>{RECOMMENDED.width} × {RECOMMENDED.height} px</strong> (4:3 landscape), at least {MIN_SIZE.width} × {MIN_SIZE.height} px. Images are resized automatically for each screen.</p>
      {problems.length > 0 && <ul role="alert" className="mt-2 list-disc pl-5 text-xs text-red-600">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {files.some((f) => advice[key(f)]?.length) && (
        <ul aria-label="Image size advice" className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-amber-700">
          {files.flatMap((f) => (advice[key(f)] ?? []).map((a) => <li key={`${key(f)}-${a}`}>“{f.name}” {a}.</li>))}
        </ul>
      )}
      {previews.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Selected images">
          {previews.map(({ file, url }, i) => (
            <li key={`${file.name}-${i}`} className="relative">
              <img src={url} alt={file.name} className="h-16 w-16 rounded-lg border border-slate-200 object-cover" />
              <button type="button" className="absolute -right-1.5 -top-1.5 rounded-full bg-slate-800 p-0.5 text-white" aria-label={`Remove ${file.name}`} disabled={disabled}
                onClick={() => { onChange(files.filter((_, j) => j !== i)); setProblems([]); }}><X size={12} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
