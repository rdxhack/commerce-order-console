import { useEffect, useState } from 'react';

interface Props { id: string; label: string; value: number; max: number; disabled?: boolean; onChange: (value: number) => void }

/**
 * Number input that lets the user clear and retype freely (draft text), while
 * always reporting a valid integer within [1, max] to the parent.
 */
export default function QuantityInput({ id, label, value, max, disabled, onChange }: Props) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const clamp = (n: number) => Math.max(1, Math.min(Math.floor(n) || 1, max));

  return (
    <>
      <label htmlFor={id} className="sr-only">{label}</label>
      <input
        id={id} type="number" inputMode="numeric" min={1} max={max} value={disabled && max === 0 ? 0 : draft} disabled={disabled}
        onChange={(e) => { setDraft(e.target.value); if (e.target.value !== '') onChange(clamp(Number(e.target.value))); }}
        onBlur={() => setDraft(String(clamp(Number(draft))))}
        className="input !w-16 !px-2 text-center"
      />
    </>
  );
}
