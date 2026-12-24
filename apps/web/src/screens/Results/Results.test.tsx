// @vitest-environment jsdom
import type { SheetAnswer, SheetResponse } from '@quantillion/shared';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FakeOptions, FakeServer } from '../../api/fake';
import { type GameActions, type GameState, useGame } from '../../state';
import { AnswersDialog, PAGE } from './AnswersDialog';
import { filterAnswers, indexAnswers } from './filterAnswers';
import { Results } from './Results';

const DONE: FakeOptions['done'] = ['offindex', 'consensus', 'edge', 'darkpool', 'crowded', 'none', 'fattail'];
let live: { game: GameState; actions: GameActions };

function Page({ options }: { options: FakeOptions }) {
  live = useGame({ transport: new FakeServer(options) });
  return live.game.phase === 'results' ? <Results {...live} /> : null;
}
async function open(options: FakeOptions = {}) {
  render(<Page options={{ done: DONE, ...options }} />);
  await screen.findByRole('heading', { level: 1 });
  return userEvent.setup();
}
function clipboard(writeText: unknown) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: writeText ? { writeText } : undefined });
}

beforeEach(() => {
  // No layout in jsdom: both the wide and the phone markup must work without it.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Results', () => {
  it('shows total, rank and seven rows, and puts the focus on the heading', async () => {
    await open();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: /Sheet No\. \d+ · Complete/ }));
    expect(screen.getByRole('heading', { name: 'Contrarian' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^View all answers/ })).toHaveLength(7);
    expect(screen.getByText('You have finished today’s sheet.')).toBeTruthy();
    expect(document.body.textContent).not.toContain('Higher than');
  });

  it('says how far the next rank is, and nothing at the top', async () => {
    await open();
    expect(document.body.textContent).toContain('$1,000 more to reach Alpha Hunter');
    cleanup();
    await open({ done: Array.from({ length: 7 }, () => 'fattail' as const) });
    expect(document.body.textContent).not.toMatch(/more to reach/);
  });

  it('shows the whole answer in the table', async () => {
    await open();
    expect(screen.getByTitle('Turk’s Head').textContent).toBe('Turk’s Head');
  });

  it('shows the percentile only when the server sends one', async () => {
    await open({ percentile: { below: 1034, sample: 1240 } });
    expect(document.body.textContent).toContain('Higher than 83% of 1,240 players today.');
  });

  it('copies the result and says so', async () => {
    const user = await open();
    const write = vi.fn().mockResolvedValue(undefined);
    clipboard(write);
    await user.click(screen.getByRole('button', { name: 'Copy result' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
    expect(write.mock.calls[0]![0]).toMatch(/^QUANTILLION No\. \d+\n\$3,000 profit · Contrarian\n▃▁▅▇▂·█\nhttp/);
  });

  it.each([
    ['is missing', undefined],
    ['refuses', () => Promise.reject(new Error('denied'))],
  ])('falls back to selected text when the clipboard %s', async (_, write) => {
    const user = await open();
    clipboard(write);
    await user.click(screen.getByRole('button', { name: 'Copy result' }));
    const box = await screen.findByLabelText<HTMLTextAreaElement>('Copy this:');
    expect(document.activeElement).toBe(box);
    expect(box.readOnly).toBe(true);
    expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe(box.value);
    expect(box.value).toContain('$3,000 profit');
    // Below the buttons, so that it covers neither of them.
    const practice = screen.getByRole('button', { name: 'Play a practice sheet' });
    expect(practice.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByLabelText('Copy this:')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Copy result' }));
  });

  it('opens a prompt’s answers and returns focus to the button that opened them', async () => {
    const user = await open();
    const button = screen.getByRole('button', { name: 'View all answers: Element' });
    await user.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'Name a chemical element.' });
    expect(document.activeElement).toBe(within(dialog).getByRole('searchbox'));
    expect(await within(dialog).findByText('Yours')).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('starts one practice sheet', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: 'Play a practice sheet' }));
    await waitFor(() => expect(live.game.phase).toBe('countdown'));
    expect(live.game.run?.mode).toBe('practice');
  });
});

const make = (n: number): SheetAnswer[] =>
  Array.from({ length: n }, (_, i) => ({
    display: i === 0 ? 'São Paulo' : `Answer ${i}`,
    tier: i === 0 ? 'fattail' : 'darkpool',
    profit: i === 0 ? 1_000 : 850,
    ...(i === 0 && { fact: 'A fact.' }),
    ...(i === n - 1 && { yours: true }),
  }));
const PROMPT = {
  id: 'x',
  text: 'Name a city.',
  label: 'City',
  category: 'Maps',
  scope: '',
  asOf: '2026-11-30',
  difficulty: 1,
} as const;
const sheetOf = (n: number): SheetResponse => ({
  index: 0,
  prompt: PROMPT,
  answers: make(n),
  tierCounts: { consensus: 0, crowded: 0, offindex: 0, edge: 0, darkpool: n - 1, fattail: 1 },
  total: null,
  serverNow: 0,
});
const rows = () => document.querySelectorAll('tbody tr').length;

describe('AnswersDialog', () => {
  // The button is found by its text and clicked directly: looking it up by role computes the name of every one of
  // 1,200 rows eleven times, which takes longer than the dialog itself. Three times slower on a loaded machine.
  it('shows 100 of 1,200 rows, more on request, and keeps the focus at the end', async () => {
    render(<AnswersDialog prompt={PROMPT} load={async () => sheetOf(1200)} onClose={() => {}} />);
    expect(await screen.findByText('Showing 100 of 1,200')).toBeTruthy();
    expect(rows()).toBe(PAGE);
    expect(document.querySelector('tbody tr')?.textContent).toContain('Yours');
    const first = document.querySelector('tbody tr');
    for (let shown = PAGE; shown < 1200; shown += PAGE) {
      expect(rows()).toBe(shown);
      fireEvent.click(screen.getByText('Show 100 more'));
    }
    expect(rows()).toBe(1200);
    // More rows are added to the list; it is not built again.
    expect(document.querySelector('tbody tr')).toBe(first);
    expect(document.activeElement?.textContent).toBe('Showing 1,200 of 1,200');
  }, 20_000);

  it('searches without accents, filters by tier and names a search with no match', async () => {
    const user = userEvent.setup();
    render(<AnswersDialog prompt={PROMPT} load={async () => sheetOf(150)} onClose={() => {}} />);
    await screen.findByText('Showing 100 of 150');
    expect(screen.getByRole('dialog').textContent).toContain(
      'Answer list closed 30 Nov 2026 · Tiers set by our editors',
    );
    const box = screen.getByRole('searchbox');
    await user.type(box, 'sao p');
    await waitFor(() => expect(rows()).toBe(1));
    await user.click(screen.getByRole('button', { name: /Dark Pool/ }));
    await waitFor(() => expect(document.body.textContent).toContain('No answer matches “sao p”.'));
    expect(screen.getByRole('status').textContent).toBe('No answer matches sao p.');
    await user.clear(box);
    await waitFor(() => expect(screen.getByText('Showing 100 of 149')).toBeTruthy());
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /Consensus/ }).disabled).toBe(true);
  });

  it('offers a retry when the answers do not load', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(sheetOf(5));
    render(<AnswersDialog prompt={PROMPT} load={load} onClose={() => {}} />);
    const retry = await screen.findByRole('button', { name: 'Retry' });
    await act(async () => retry.click());
    expect(await screen.findByText('Showing 5 of 5')).toBeTruthy();
  });

  it('finds + and # but nothing for bare punctuation', () => {
    const index = indexAnswers(['C', 'C++', 'C#'].map((display) => ({ display, tier: 'edge', profit: 600 })));
    expect(filterAnswers(index, 'c#', null)).toHaveLength(1);
    expect(filterAnswers(index, '?!', null)).toHaveLength(0);
    expect(filterAnswers(index, ' ', null)).toHaveLength(3);
    // Characters that draw nothing are an empty box, alone or inside a word.
    expect(filterAnswers(index, '\u200B\u00AD\u200B', null)).toHaveLength(3);
    expect(filterAnswers(index, 'c\u00AD#', null)).toHaveLength(1);
  });
});
