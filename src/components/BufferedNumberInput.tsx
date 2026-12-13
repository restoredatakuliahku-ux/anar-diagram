import React, { useEffect, useState } from 'react';

export interface BufferedNumberInputProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  roundDisplay?: boolean;
  onChange: (next: number) => void;
  className?: string;
  list?: string;
  ariaLabel?: string;
  title?: string;
}

/**
 * Ergonomic numeric input (Figma / Visio pattern):
 * - Allows freely clearing and typing multi-digit numbers (e.g., typing "2" then "0" for 20)
 *   without forcing/clamping to `min` mid-keystroke.
 * - Live-applies immediately whenever the typed number is already inside `[min, max]`.
 * - Clamps to `[min, max]` (or reverts to `value` if empty/NaN) only on Enter or Blur.
 * - Pressing Escape reverts cleanly to the last committed value.
 */
export const BufferedNumberInput: React.FC<BufferedNumberInputProps> = ({
  value,
  min,
  max,
  step = 1,
  roundDisplay = false,
  onChange,
  className,
  list,
  ariaLabel,
  title,
}) => {
  const formatVal = (v: number) => String(roundDisplay ? Math.round(v) : v);
  const [draft, setDraft] = useState<string>(() => formatVal(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatVal(value));
    }
  }, [value, focused, roundDisplay]);

  const clampValue = (n: number): number => {
    let out = n;
    if (min !== undefined) out = Math.max(min, out);
    if (max !== undefined) out = Math.min(max, out);
    return out;
  };

  const commitDraft = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setDraft(formatVal(value));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setDraft(formatVal(value));
      return;
    }
    const clamped = clampValue(parsed);
    setDraft(formatVal(clamped));
    if (clamped !== value) {
      onChange(clamped);
    }
  };

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      list={list}
      aria-label={ariaLabel}
      title={title}
      value={draft}
      onFocus={(e) => {
        setFocused(true);
        e.currentTarget.select();
      }}
      onChange={(e) => {
        const nextRaw = e.target.value;
        setDraft(nextRaw);
        const trimmed = nextRaw.trim();
        if (!trimmed) return;
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed)) return;
        const inMin = min === undefined || parsed >= min;
        const inMax = max === undefined || parsed <= max;
        if (inMin && inMax && parsed !== value) {
          onChange(parsed);
        }
      }}
      onBlur={(e) => {
        setFocused(false);
        commitDraft(e.currentTarget.value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitDraft(e.currentTarget.value);
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setDraft(formatVal(value));
          setFocused(false);
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
};
