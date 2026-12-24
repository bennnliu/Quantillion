import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FakeOptions, FakeServer } from '../../api/fake';
import { useGame } from '../../state';
import { Stage } from './Stage';

const OPEN = { elapsedMs: 5_000 };
let phone = false;

function Game({ server }: { server: FakeServer }) {
  const { game, actions } = useGame({ transport: server });
  return <Stage game={game} actions={actions} />;
}

function play(options: FakeOptions = {}) {
  const server = new FakeServer(options);
  render(<Game server={server} />);
  return server;
}
/** A daily run in prompt 4 (capital city), clock running. */
const inRound = (options: FakeOptions = {}) => play({ done: ['edge', 'none', 'consensus'], open: OPEN, ...options });

const input = () => document.querySelector<HTMLInputElement>('.q-strip__input')!;
const answers = (server: FakeServer) => server.requests.filter((r) => r.path.endsWith('/answer'));
const ready = () => waitFor(() => expect(document.activeElement).toBe(input()));

beforeEach(() => {
  phone = false;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width') ? phone : query.includes('reduced-motion'),
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  window.scrollTo = vi.fn() as typeof window.scrollTo;
});
afterEach(() => vi.unstubAllGlobals());

describe('landing', () => {
  it('focuses Start on desktop and keeps one input from landing into the round', async () => {
    const user = userEvent.setup();
    play();
    const start = await screen.findByRole('button', { name: /break ground/i });
    expect(document.activeElement).toBe(start);
    const box = input();
    const sky = document.querySelector('.stage-sky');
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { name: 'Name a fruit.' });
    expect(input()).toBe(box);
    expect(document.querySelector('.stage-sky')).toBe(sky);
    expect(document.activeElement).toBe(box);
  });

  it('focuses nothing on phones', async () => {
    phone = true;
    play();
    await screen.findByRole('button', { name: /break ground/i });
    expect(document.activeElement).toBe(document.body);
  });

  it('starts with Enter after a click on the paper', async () => {
    const user = userEvent.setup();
    play();
    await screen.findByRole('button', { name: /break ground/i });
    (document.activeElement as HTMLElement).blur();
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { name: 'Name a fruit.' });
  });
});

describe('countdown', () => {
  it('accepts typing and ignores Enter', async () => {
    const user = userEvent.setup();
    const server = inRound({ open: { elapsedMs: -2_500 } });
    await ready();
    await user.keyboard('Paris{Enter}');
    expect(input().value).toBe('Paris');
    expect(answers(server)).toHaveLength(0);
  });
});

describe('round', () => {
  it('sends letters typed on the paper to the box', async () => {
    const user = userEvent.setup();
    inRound();
    await ready();
    input().blur();
    await user.keyboard('Pa');
    expect(document.activeElement).toBe(input());
    expect(input().value).toBe('Pa');
  });

  it('sends nothing for an empty box', async () => {
    const user = userEvent.setup();
    const server = inRound();
    await ready();
    await user.keyboard('{Enter}  {Enter}');
    expect(answers(server)).toHaveLength(0);
  });

  it('keeps a refused answer selected, so typing replaces it', async () => {
    const user = userEvent.setup();
    inRound();
    await ready();
    await user.keyboard('zzz{Enter}');
    await waitFor(() => expect(document.getElementById('round-status')?.textContent).toContain('is not on this sheet'));
    expect(document.activeElement).toBe(input());
    expect([input().selectionStart, input().selectionEnd]).toEqual([0, 3]);
  });

  it('dismisses a suggestion with Esc, also from the Confirm button, and returns to the box', async () => {
    const user = userEvent.setup();
    inRound();
    await ready();
    await user.keyboard('Pariss{Enter}');
    const confirm = await screen.findByRole('button', { name: /confirm/i });
    expect(document.activeElement).toBe(input());
    confirm.focus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: /confirm/i })).toBeNull();
    expect(document.activeElement).toBe(input());
    expect(input().value).toBe('Pariss');
  });

  it('confirms a suggestion with a second Enter and leaves the box for the reveal', async () => {
    const user = userEvent.setup();
    const server = inRound();
    await ready();
    await user.keyboard('Pariss{Enter}');
    await screen.findByRole('button', { name: /confirm/i });
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.querySelector('[data-screen="reveal"]')).not.toBeNull());
    expect(answers(server)).toHaveLength(2);
    expect(document.activeElement).not.toBe(input());
  });

  it('submits an option chip', async () => {
    const user = userEvent.setup();
    const server = inRound();
    await ready();
    await user.keyboard('Port{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Port Louis' }));
    await waitFor(() => expect(document.querySelector('[data-screen="reveal"]')).not.toBeNull());
    expect(answers(server).at(-1)?.body).toMatchObject({ text: 'Port Louis' });
  });

  it('shows one message at a time: the offline banner replaces the status line', async () => {
    inRound();
    await ready();
    fireEvent(window, new Event('offline'));
    await screen.findByText('You are offline.');
    expect(document.querySelector<HTMLElement>('.stage-status')?.hidden).toBe(true);
    fireEvent(window, new Event('online'));
    await waitFor(() => expect(screen.queryByText('You are offline.')).toBeNull());
  });
});
