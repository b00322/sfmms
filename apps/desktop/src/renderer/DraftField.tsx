import { useEffect, useState, type ReactNode } from 'react';

import { ScrubNumberInput } from './ScrubNumberInput';

export function FieldHelp({ text }: { text: string }) {
  return <span className="field-help" title={text} aria-hidden="true">?</span>;
}

export function DraftField({ label, labelContent, value, multiline, validate, commit, numeric, min, hint, placeholder, ariaLabel, rows = 3, className }: {
  label: string; labelContent?: ReactNode; value: string; multiline?: boolean; numeric?: boolean; min?: number; hint?: string; placeholder?: string; ariaLabel?: string; rows?: number; className?: string; validate?(value: string): string; commit(value: string): void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const error = validate?.(draft);
  const props = {
    value: draft, 'aria-invalid': !!error, placeholder, 'aria-label': ariaLabel ?? label,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(event.target.value),
    onBlur: () => { if (!error && draft !== value) commit(draft); },
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.key === 'Escape') setDraft(value);
      if (!multiline && event.key === 'Enter') event.currentTarget.blur();
    },
  };
  if (numeric) return <ScrubNumberInput {...{ label, value, validate, commit, min, hint }} />;
  return <label className={className}>{labelContent ?? <span>{label}{hint && <FieldHelp text={hint} />}</span>}{multiline ? <textarea {...props} rows={rows} /> : <input {...props} />}
    {error && <small className="zone-invalid" role="alert">{error}</small>}</label>;
}

