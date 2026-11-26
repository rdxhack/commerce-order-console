/** Sizes the server can produce (`?w=`). Keep in sync with VARIANT_WIDTHS in backend/src/utils/images.ts. */
export const VARIANT_WIDTHS = [160, 320, 640, 1280] as const;

/** URL of the image resized to `width` px (GIFs are served unchanged by the server). */
export const resized = (url: string, width: number) => `${url}?w=${width}`;
export const srcSet = (url: string, widths: readonly number[]) => widths.map((w) => `${resized(url, w)} ${w}w`).join(', ');

/** Recommended upload size: 4:3 so it fills product cards and the gallery without cropping. */
export const RECOMMENDED = { width: 1200, height: 900, ratio: 4 / 3 };
export const MIN_SIZE = { width: 600, height: 450 };

/** Non-blocking advice about an image's dimensions; an empty list means it is a good fit. */
export function assessDimensions(width: number, height: number): string[] {
  const advice: string[] = [];
  if (width < MIN_SIZE.width || height < MIN_SIZE.height) {
    advice.push(`is small (${width} × ${height}px) and may look blurry; use at least ${MIN_SIZE.width} × ${MIN_SIZE.height}px`);
  }
  const ratio = width / height;
  if (Math.abs(ratio - RECOMMENDED.ratio) / RECOMMENDED.ratio > 0.25) {
    advice.push(`has a ${ratio > RECOMMENDED.ratio ? 'wide' : 'tall'} shape (${width} × ${height}px); catalogue cards show a centred 4:3 crop`);
  }
  return advice;
}

/** Reads an image file's pixel size in the browser (null if it can't be decoded). */
export function readDimensions(file: File): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve({ width: img.naturalWidth, height: img.naturalHeight }); URL.revokeObjectURL(url); };
    img.onerror = () => { resolve(null); URL.revokeObjectURL(url); };
    img.src = url;
  });
}
