import { useI18n } from './i18n';
import { useEffect, useRef, useState, type PointerEvent } from 'react';


export function computeScrubValue(start: number, deltaY: number, step: number,
  modifiers: { shiftKey?: boolean; altKey?: boolean; ctrlKey?: boolean }, min = -Infinity, max = Infinity) {
  const increment = step * (modifiers.shiftKey ? 0.1 : modifiers.altKey || modifiers.ctrlKey ? 10 : 1);
  return Math.min(max, Math.max(min, Number((start - deltaY * increment).toPrecision(15))));
}

export function acceptsProjectUndo(editing: Element | null) {
  return !editing || editing.matches('input[data-undo-ready="true"]');
}

export function ScrubNumberInput({ label, value, nativeNumber, step = 0.01, min, max, validate, commit,
  onDragStart, onPreview, onDragEnd, immediate = false, hint }: {
  label: string; value: string; nativeNumber?: boolean; step?: number; min?: number; max?: number;
  validate?(value: string): string; commit(value: string): void; immediate?: boolean; hint?: string;
  onDragStart?(): void; onPreview?(value: number): void; onDragEnd?(commit: boolean): void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const gesture = useRef<{ id: number; y: number; start: number; latest: number; active: boolean; finish?: typeof onDragEnd } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const typing = useRef(false);
  useEffect(() => { setDraft(null); }, [value]);
  useEffect(() => () => {
    if (gesture.current?.active) gesture.current.finish?.(false);
  }, []);
  const error = validate?.(draft ?? value);

  function save(next: string) {
    if (validate?.(next)) return false;
    const numeric = Number(next);
    if (nativeNumber && (!next.trim() || !Number.isFinite(numeric) ||
      numeric < (min ?? -Infinity) || numeric > (max ?? Infinity))) return false;
    if (next !== value) commit(next);
    return true;
  }

  function down(event: PointerEvent<HTMLLabelElement>) {
    if (event.button !== 0 || gesture.current || !(event.target instanceof Element)) return;
    if (nativeNumber && event.target instanceof HTMLInputElement &&
      event.clientX >= event.target.getBoundingClientRect().right - 20) {
      typing.current = false;
      return;
    }
    const current = Number(draft ?? value);
    const start = Number.isFinite(current) ? current : Number(value) || 0;
    gesture.current = { id: event.pointerId, y: event.clientY, start, latest: start, active: false, finish: onDragEnd };
    event.target.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLLabelElement>) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    if (!(event.buttons & 1)) { finish(event, false); return; }
    const delta = event.clientY - drag.y;
    if (!drag.active) {
      if (Math.abs(delta) <= 3) return;
      drag.active = true;
      input.current?.focus({ preventScroll: true });
      onDragStart?.();
    }
    event.preventDefault();
    drag.latest = computeScrubValue(drag.start, delta, step, event, min, max);
    setPreview(String(drag.latest));
    onPreview?.(drag.latest);
  }

  function finish(event: PointerEvent<HTMLLabelElement>, accepted: boolean) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    gesture.current = null;
    if (!drag.active) return;
    event.preventDefault();
    setPreview(null);
    if (accepted) {
      if (!onPreview) save(String(drag.latest));
      setDraft(null);
    }
    drag.finish?.(accepted);
  }

  return <label className="scrub-number" title={t('scrubNumberHelp')} onPointerDown={down} onPointerMove={move}
    onPointerUp={event => finish(event, true)} onPointerCancel={event => finish(event, false)}
    onLostPointerCapture={event => finish(event, false)}>
    <span className="scrub-caption">{label}{hint && <span className="field-help" title={hint} aria-hidden="true">?</span>}</span>
    <input ref={input} aria-label={label} aria-invalid={!!error}
      type={nativeNumber ? 'number' : 'text'} inputMode="decimal" step={nativeNumber ? step : undefined}
      min={min} max={max} value={preview ?? draft ?? value} data-undo-ready={draft === null && preview === null && !immediate}
      onChange={event => {
        const { value: next, validity } = event.currentTarget;
        const textEdit = typing.current || !!(event.nativeEvent as InputEvent).inputType;
        if (immediate) commit(next);
        else if (nativeNumber && !textEdit && !validity.badInput && save(next)) setDraft(null);
        else setDraft(next);
      }}
      onPaste={() => { typing.current = true; }}
      onCut={() => { typing.current = true; }}
      onBlur={() => {
        if (gesture.current?.active) return;
        if (draft === null || save(draft) || nativeNumber) setDraft(null);
        typing.current = false;
      }}
      onKeyUp={() => { typing.current = false; }}
      onKeyDown={event => {
        if (event.key === 'Enter' && !immediate) {
          if (draft === null || save(draft)) setDraft(null);
        } else if (event.key === 'Escape' && !immediate) setDraft(null);
        else typing.current = !['ArrowUp', 'ArrowDown', 'Tab'].includes(event.key) &&
          (draft !== null || event.key.length === 1 || ['Backspace', 'Delete'].includes(event.key));
      }} />
    {error && <small className="zone-invalid" role="alert">{error}</small>}
  </label>;
}
