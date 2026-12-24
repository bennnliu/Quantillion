import type { RoundResult, RunSnapshot, TierId } from '@quantillion/shared';
import { TIERS } from '@quantillion/shared';
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type GameState, initialState } from '../../state';
import { heroHeight, RevealPanel } from './RevealPanel';
import { aliasOf, beatsOf } from './verdict';

// jsdom has no layout: the strokes and towers are looked at in the browser.
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  },
);

const result = (tier: TierId, more: Partial<RoundResult> = {}): RoundResult => ({
  tier,
  profit: TIERS[tier].profit,
  reason: tier === 'none' ? 'timeout' : 'accepted',
  answer: tier === 'none' ? null : { display: 'Kyiv' },
  typed: tier === 'none' ? null : 'kyiv',
  viaSuggestion: false,
  elapsedMs: 5000,
  attempts: 1,
  seed: '0a1b2c3d',
  ...more,
});

function state(r: RoundResult, more: Partial<GameState> = {}, phase: RunSnapshot['phase'] = 'idle'): GameState {
  const run = {
    phase,
    total: 1140,
    rounds: [{ index: 0, status: 'done', prompt: null, result: r }],
  } as unknown as RunSnapshot;
  return { ...initialState, phase: 'reveal', run, round: 0, animating: true, ...more };
}

const actions = { advance: vi.fn(), revealDone: vi.fn() };
/** Rendered as if the reveal had started `ago` ms before the first press. */
const show = (g: GameState, ago = 1000) => {
  const now = performance.now();
  const clock = vi.spyOn(performance, 'now').mockReturnValue(now - ago);
  const view = render(<RevealPanel game={g} actions={actions} />);
  clock.mockRestore();
  return view;
};
const next = () => screen.getByRole('button', { name: /next prompt|see results/i });

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('keys and taps', () => {
  it('takes the focus at once', () => {
    show(state(result('edge')));
    expect(document.activeElement).toBe(next());
  });

  it.each(['Enter', ' ', 'a'])('one press of "%s" while building calls advance once', async (key) => {
    show(state(result('edge')));
    await userEvent.keyboard(key === ' ' ? '[Space]' : key === 'Enter' ? '{Enter}' : key);
    expect(actions.advance).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('a press that finished the build does not also move on when the key comes up', () => {
    const { rerender } = show(state(result('edge')));
    fireEvent.keyDown(next(), { key: ' ' });
    rerender(<RevealPanel game={state(result('edge'), { animating: false })} actions={actions} />);
    expect(fireEvent.keyUp(next(), { key: ' ' })).toBe(false);
    expect(actions.advance).toHaveBeenCalledTimes(1);
  });

  it('swallows a second Enter in the first 400 ms', () => {
    show(state(result('edge')), 0);
    const press = createEvent.keyDown(next(), { key: 'Enter' });
    Object.defineProperty(press, 'timeStamp', { value: performance.now() });
    expect(fireEvent(next(), press)).toBe(false);
    expect(actions.advance).not.toHaveBeenCalled();
  });

  it('reports a held Enter as a repeat and stops the native click', () => {
    show(state(result('edge')));
    expect(fireEvent.keyDown(next(), { key: 'Enter', repeat: true })).toBe(false);
    expect(actions.advance).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('once settled only Enter and Space move on, from anywhere on the page', () => {
    show(state(result('edge'), { animating: false }));
    fireEvent.keyDown(document.body, { key: 'x' });
    expect(actions.advance).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    fireEvent.keyDown(document.body, { key: ' ' });
    expect(actions.advance).toHaveBeenCalledTimes(2);
  });

  it('leaves Tab, ?, shortcuts, other controls and dialogs alone', () => {
    show(state(result('edge')));
    for (const init of [{ key: 'Tab' }, { key: '?' }, { key: 'Shift' }, { key: 'r', ctrlKey: true }])
      fireEvent.keyDown(document.body, init);
    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    document.body.append(dialog);
    fireEvent.keyDown(document.body, { key: 'Enter' });
    dialog.remove();
    cleanup();
    show(state(result('edge'), { animating: false }));
    const other = document.createElement('button');
    document.body.append(other);
    fireEvent.keyDown(other, { key: 'Enter' });
    expect(actions.advance).not.toHaveBeenCalled();
  });

  it('a tap on the paper finishes the build but never opens the next prompt', () => {
    const tap = () => {
      const e = new MouseEvent('pointerup', { bubbles: true, button: 0 });
      Object.defineProperty(e, 'isPrimary', { value: true });
      fireEvent(document.body, e);
    };
    const { rerender } = show(state(result('edge')));
    tap();
    expect(actions.advance).toHaveBeenCalledTimes(1);
    rerender(<RevealPanel game={state(result('edge'), { animating: false })} actions={actions} />);
    tap();
    expect(actions.advance).toHaveBeenCalledTimes(1);
  });

  it('the button gets the focus back after a tap on the paper finished the build', () => {
    const { rerender } = show(state(result('edge')));
    next().blur();
    expect(document.activeElement).toBe(document.body);
    rerender(<RevealPanel game={state(result('edge'), { animating: false })} actions={actions} />);
    expect(document.activeElement).toBe(next());
  });

  it('is deaf while the next prompt is opening, then gets the focus back after a failure', () => {
    const { rerender } = show(state(result('edge'), { animating: false }));
    const starting = state(result('edge'), { animating: false, phase: 'starting', startingFrom: 'reveal' });
    rerender(<RevealPanel game={starting} actions={actions} />);
    fireEvent.keyDown(next(), { key: 'Enter' });
    fireEvent.click(next());
    expect(actions.advance).not.toHaveBeenCalled();
    next().blur();
    rerender(<RevealPanel game={state(result('edge'), { animating: false, error: 'start' })} actions={actions} />);
    expect(document.activeElement).toBe(next());
    expect(screen.getByRole('alert').textContent).toBe("Couldn't open the prompt. Try again.");
  });
});

describe('verdict', () => {
  it('announces the result once', () => {
    vi.useFakeTimers();
    show(state(result('edge')));
    act(() => void vi.advanceTimersByTime(200));
    expect(screen.getByRole('status').textContent).toBe(
      'Kyiv. Edge. Few people think of this one. Plus 600 dollars. Total 1,140 dollars.',
    );
  });

  it('ends the build by itself when no drawing reports back', () => {
    vi.useFakeTimers();
    show(state(result('none')));
    act(() => void vi.advanceTimersByTime(1500));
    expect(actions.revealDone).toHaveBeenCalled();
  });

  it('shows alias, real counts and the fact, and the last button', () => {
    const r = result('fattail', {
      typed: 'Kiev',
      answer: { display: 'Kyiv', fact: 'It has a very deep metro.' },
      tally: { count: 12, total: 2400 },
    });
    const { container } = show(state(r, { animating: false }, 'finished'));
    expect(container.textContent).toContain('“Kiev” counts as Kyiv.');
    expect(container.textContent).toContain('Named by 12 of 2,400 daily players.');
    expect(container.textContent).toContain('It has a very deep metro.');
    expect(next().textContent).toContain('See results');
  });

  it('never cuts what the player typed', () => {
    const typed = 'michigan consumer sentiment';
    const r = result('offindex', { typed, answer: { display: 'University of Michigan Consumer Sentiment' } });
    const { container } = show(state(r, { animating: false }));
    const note = container.querySelector('.rv-alias')!;
    expect(note.textContent).toBe(`“${typed}” counts as University of Michigan Consumer Sentiment.`);
    expect(note.querySelector('.q-quoted__text')).toBeNull();
  });

  it('gives a hero the height its window allows, and never less than a tower needs', () => {
    expect(heroHeight(358, 400)).toBeGreaterThan(270);
    expect(heroHeight(288, 224)).toBeGreaterThan(150);
    expect(heroHeight(288, 60)).toBe(128);
    expect(heroHeight(0, 0)).toBe(0);
  });

  it('shows no figure before the tier is named', () => {
    for (const tier of ['consensus', 'edge', 'darkpool', 'fattail'] as const) {
      const { countA, countB, name, line, end } = beatsOf(tier);
      expect([countA, line]).toEqual([name, name]);
      expect(countB).toBeLessThan(end);
    }
  });

  it('never counts from a lonely $0', () => {
    const { container, rerender } = show(state(result('edge')));
    expect(container.querySelector('.rv-count')?.textContent).toBe('+$50');
    rerender(<RevealPanel game={state(result('edge'), { animating: false })} actions={actions} />);
    expect(container.querySelector('.rv-count')?.textContent).toBe('+$600');
  });

  it('marks $0, $1,000 and the score on the scale', () => {
    const { container } = show(state(result('edge'), { animating: false }));
    const scale = container.querySelector('.rv-reading')!;
    expect(scale.firstElementChild!.textContent).toBe('$0');
    expect(scale.lastElementChild!.textContent).toBe('$1,000');
    expect(scale.querySelector<HTMLElement>('[data-on]')!.style.getPropertyValue('--at')).toBe('0.6');
  });

  it('a miss is stated plainly', () => {
    const { container } = show(state(result('none'), { animating: false }));
    expect(container.textContent).toContain('The clock closed before an answer landed.');
    expect(container.textContent).not.toContain('counts as');
  });

  it('case, accents and spacing are not another name', () => {
    const alias = (typed: string, display: string) => aliasOf(result('edge', { typed, answer: { display } }));
    expect(alias('  asuncion ', 'Asunción')).toBeNull();
    expect(alias('hurdy gurdy', 'Hurdy-gurdy')).toBeNull();
    expect(alias('C', 'C++')).toBe('C');
    expect(alias('kiev', 'Kyiv')).toBe('kiev');
  });
});
