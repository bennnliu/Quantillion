import { formatGain } from '@quantillion/shared';
import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import './strip.css';
import { isBlank } from '../state/blank';
import { EnterIcon } from './icons';

/** Matches MAX_ANSWER_CHARS in @quantillion/shared. */
const MAX_CHARS = 60;

export type StripMode =
  /** Landing: the whole strip is the Start button. */
  | 'start'
  /** Countdown: accepts typing, Enter does nothing yet. */
  | 'ready'
  /** Round: Enter submits. */
  | 'live'
  /** Clock at zero or attempt limit reached: read-only. */
  | 'closed'
  /** Reveal: shows the stamped answer. */
  | 'stamped';

export interface StripStamp {
  /** Canonical answer; shown in capitals. */
  text: string;
  profit: number;
}

/** A one-shot reaction. Change `token` to play it. nudge: small shake. reject: shake, and the prompt glyph shows a cross. */
export interface StripSignal {
  token: number;
  kind: 'nudge' | 'reject';
}

export interface CommandStripHandle {
  /** Focuses the Start button in start mode, otherwise the input. */
  focus(): void;
  /** Always the input. Call synchronously in a tap handler so iOS opens the keyboard. */
  focusInput(): void;
  selectAll(): void;
  caretToEnd(): void;
  blur(): void;
  readonly input: HTMLInputElement | null;
}

export interface CommandStripProps {
  mode: StripMode;
  value: string;
  onChange: (value: string) => void;
  /** Called with the typed text, only in live mode and only when it is not blank or `confirms` is set. */
  onSubmit: (value: string) => void;
  onEscape?: () => void;
  onStart?: () => void;
  /** Enter confirms something that is on screen, so it works with an empty box too. */
  confirms?: boolean;
  /** A start or answer request is in flight: the keycap dims and ignores presses. */
  busy?: boolean;
  placeholder?: string;
  /** Accessible name of the input: the prompt text. */
  label: string;
  /** Id of the status line. */
  describedBy?: string;
  stamp?: StripStamp | null;
  signal?: StripSignal | null;
  id?: string;
  ref?: Ref<CommandStripHandle>;
}

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * The one input of the game. The <input> is mounted once and stays mounted in every mode;
 * the start button and the stamp are layers above it.
 */
export function CommandStrip({
  mode,
  value,
  onChange,
  onSubmit,
  onEscape,
  onStart,
  confirms = false,
  busy = false,
  placeholder = 'Type one answer',
  label,
  describedBy,
  stamp,
  signal,
  id,
  ref,
}: CommandStripProps) {
  const body = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const [crossed, setCrossed] = useState(false);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => (start.current ?? input.current)?.focus({ preventScroll: true }),
      focusInput: () => input.current?.focus({ preventScroll: true }),
      selectAll: () => input.current?.select(),
      caretToEnd: () => {
        const el = input.current;
        el?.setSelectionRange(el.value.length, el.value.length);
      },
      blur: () => input.current?.blur(),
      get input() {
        return input.current;
      },
    }),
    [],
  );

  const shake = () => {
    if (reduced()) return;
    body.current?.animate?.(
      [0, -5, 4, -2, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      { duration: 120, easing: 'ease-out' },
    );
  };

  const token = signal?.token;
  const kind = signal?.kind;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a signal plays once per token.
  useEffect(() => {
    if (token === undefined) return;
    shake();
    if (kind !== 'reject') return;
    setCrossed(true);
    const t = setTimeout(() => setCrossed(false), 600);
    return () => {
      clearTimeout(t);
      setCrossed(false);
    };
  }, [token]);

  // A start request borrows the focus for the phone keyboard. When it fails, the button gets it back.
  const wasBusy = useRef(false);
  useEffect(() => {
    const failed = wasBusy.current && !busy && mode === 'start';
    wasBusy.current = busy;
    if (!failed) return;
    const at = document.activeElement;
    if (at === input.current || at === document.body) start.current?.focus({ preventScroll: true });
  }, [busy, mode]);

  const covered = mode === 'start' || mode === 'stamped';
  const ready = confirms || !isBlank(value);
  const armed = mode === 'live' && ready && !busy;

  const submit = () => {
    if (mode !== 'live' || busy) return;
    if (ready) onSubmit(value);
    else shake();
  };
  const left = MAX_CHARS - value.length;

  return (
    <form
      id={id}
      className="q-strip"
      data-mode={mode}
      data-armed={armed || undefined}
      data-busy={busy || undefined}
      noValidate
      // Only a fallback: a frame sandboxed without allow-forms never sends this event, so Enter and the keycap
      // do their own work and cancel it.
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onMouseDown={(e) => {
        // A press anywhere on the strip keeps or moves focus to the input, so the phone keyboard never drops.
        if (covered || e.target === input.current) return;
        e.preventDefault();
        input.current?.focus({ preventScroll: true });
      }}
    >
      <div className="q-strip__body" ref={body}>
        <span className="q-strip__glyph" data-crossed={crossed || undefined} aria-hidden="true">
          {crossed ? '×' : '>'}
        </span>
        <input
          ref={input}
          className="q-strip__input"
          type="text"
          name="q-answer"
          value={value}
          placeholder={covered ? '' : placeholder}
          aria-label={label}
          aria-describedby={describedBy}
          aria-hidden={covered || undefined}
          tabIndex={covered ? -1 : undefined}
          // Never read-only while covered: iOS opens no keyboard for a read-only input.
          readOnly={mode === 'closed'}
          maxLength={MAX_CHARS}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          data-1p-ignore=""
          data-lpignore="true"
          data-form-type="other"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            // 229: Safari has already ended the composition when it reports the Enter that ended it.
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Escape') onEscape?.();
            if (e.key !== 'Enter') return;
            e.preventDefault();
            // A held Enter key must not fire a burst of orders.
            if (!e.repeat) submit();
          }}
        />
        {!covered && left <= 10 ? (
          <span className="q-strip__count" aria-hidden="true">
            {left}
          </span>
        ) : null}
        {mode === 'ready' || mode === 'live' ? (
          <button
            type="button"
            className="q-strip__key"
            aria-disabled={mode !== 'live' || busy || undefined}
            onClick={submit}
          >
            <span className="visually-hidden">Submit answer</span>
            <span className="only-keys">ENTER</span>
            <EnterIcon size={16} />
          </button>
        ) : null}

        {mode === 'start' ? (
          <button
            ref={start}
            type="button"
            className="q-strip__start"
            aria-disabled={busy || undefined}
            onClick={() => {
              if (!busy) onStart?.();
            }}
          >
            <span className="q-strip__glyph" aria-hidden="true">
              &gt;
            </span>
            <span className="q-strip__cta">
              <span className="only-keys">
                Press <kbd>ENTER</kbd> to break ground
              </span>
              <span className="only-touch">Break ground</span>
              <span className="visually-hidden">: start today's sheet</span>
              <i className="q-strip__cursor" />
            </span>
            <span className="q-strip__key" aria-hidden="true">
              START
              <EnterIcon size={16} />
            </span>
          </button>
        ) : null}

        {mode === 'stamped' && stamp ? (
          <div className="q-strip__stamp" key={stamp.text}>
            <span className="q-strip__glyph" aria-hidden="true">
              &gt;
            </span>
            <StampedAnswer text={stamp.text} />
            <span className="q-strip__profit">{formatGain(stamp.profit)}</span>
          </div>
        ) : null}
      </div>
    </form>
  );
}

/** Sizes in the ladder of `.q-strip__answer[data-fit]` in strip.css. */
const FIT_STEPS = 4;

/** The answer in the largest size in which it is whole and no word is broken. */
function StampedAnswer({ text }: { text: string }) {
  const answer = useRef<HTMLSpanElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another text is measured again.
  useLayoutEffect(() => {
    const el = answer.current;
    if (!el) return;
    const measure = () => {
      let step = 0;
      do el.dataset.fit = String(step);
      while ((el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) && ++step < FIT_STEPS);
    };
    measure();
    // The slab and the figure beside it change width with the window; the web font may arrive late.
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    watch?.observe(el);
    let live = true;
    document.fonts?.ready.then(() => live && measure());
    return () => {
      live = false;
      watch?.disconnect();
    };
  }, [text]);
  return (
    <span className="q-strip__answer" ref={answer} title={text}>
      {text}
    </span>
  );
}
