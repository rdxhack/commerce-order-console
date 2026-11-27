const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 });
export const formatMoney = (value: string | number) => inr.format(Number(value));
export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** Display-only paise arithmetic (avoids float drift). The server computes the authoritative total. */
export const toPaise = (value: string | number) => Math.round(Number(value) * 100);
export const fromPaise = (paise: number) => (paise / 100).toFixed(2);

/** Joins the non-empty parts of an address into display lines. */
export function addressLines(a: { addressLine1?: string | null; addressLine2?: string | null; city?: string | null; state?: string | null; postalCode?: string | null; country?: string | null }): string[] {
  const cityLine = [a.city, [a.state, a.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [a.addressLine1, a.addressLine2, cityLine, a.country].filter((l): l is string => Boolean(l && l.trim()));
}

// ---- local-day helpers (used by the order export) ----
const pad = (n: number) => String(n).padStart(2, '0');
/** YYYY-MM-DD in the user's LOCAL time zone (toISOString would give the UTC day). */
export const toDateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** ISO instant of the first / last millisecond of a local calendar day, so "today" means the user's day, not UTC's. */
export const startOfLocalDayISO = (date: string) => new Date(`${date}T00:00:00.000`).toISOString();
export const endOfLocalDayISO = (date: string) => new Date(`${date}T23:59:59.999`).toISOString();
