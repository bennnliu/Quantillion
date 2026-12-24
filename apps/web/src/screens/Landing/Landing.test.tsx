import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FakeServer } from '../../api/fake';
import { useGame } from '../../state';
import { Stage } from '../Stage';

// jsdom draws nothing: the skyline only needs these to exist.
beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  HTMLCanvasElement.prototype.getContext = () => null;
});
afterEach(cleanup);

function Game({ server }: { server: FakeServer }) {
  const { game, actions } = useGame({ transport: server });
  return <Stage game={game} actions={actions} />;
}

const START = /break ground: start today's sheet/i;
const posts = (server: FakeServer) => server.requests.filter((r) => r.method === 'POST').map((r) => r.path);

describe('landing', () => {
  it('shows the headline, all six tiers and one start control', async () => {
    render(<Game server={new FakeServer()} />);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveProperty(
      'textContent',
      'Name the answer nobody else names.',
    );
    expect(screen.getByRole('list', { name: /tiers/i }).children).toHaveLength(6);
    expect(screen.getAllByRole('button', { name: START })).toHaveLength(1);
    expect(screen.getByText(/New sheet in/).textContent).toMatch(/\d\d:\d\d:\d\d \(midnight, New York\)/);
  });

  it('opens the daily run and its first round from the start control', async () => {
    const server = new FakeServer();
    render(<Game server={server} />);
    await userEvent.setup().click(await screen.findByRole('button', { name: START }));
    await waitFor(() => expect(posts(server)).toHaveLength(2));
    expect(posts(server)[0]).toMatch(/\/runs$/);
    expect(posts(server)[1]).toMatch(/\/rounds\/0\/start$/);
  });

  it('says so when the prompt cannot be opened, and keeps the control', async () => {
    const server = new FakeServer({
      fault: ({ method }) => (method === 'POST' ? 'network' : undefined),
    });
    render(<Game server={server} />);
    await userEvent.setup().click(await screen.findByRole('button', { name: START }));
    expect((await screen.findByRole('alert', undefined, { timeout: 8000 })).textContent).toBe(
      "Couldn't open the prompt. Try again.",
    );
    expect(screen.getByRole('button', { name: START })).toBeTruthy();
  }, 10_000);
});
