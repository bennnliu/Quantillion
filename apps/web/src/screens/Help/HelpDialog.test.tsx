import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { type GameActions, type GameState, initialState } from '../../state';
import { HelpDialog } from './HelpDialog';
import { closeHelp, openHelp } from './store';

afterEach(() => {
  cleanup();
  act(closeHelp);
});

const actions = {} as GameActions;
const inPhase = (phase: GameState['phase']): GameState => ({ ...initialState, phase });

function Page({ phase = 'landing' as GameState['phase'] }) {
  return (
    <>
      <button type="button" onClick={openHelp}>
        opener
      </button>
      <input aria-label="answer" />
      <HelpDialog game={inPhase(phase)} actions={actions} />
    </>
  );
}

const dialog = () => screen.queryByRole('dialog', { name: 'How it works' });

describe('HelpDialog', () => {
  it('takes focus, keeps Tab inside and returns focus on Esc', async () => {
    render(<Page />);
    const user = userEvent.setup();
    const opener = screen.getByRole('button', { name: 'opener' });
    await user.click(opener);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'How it works' }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));
    await user.tab();
    expect(dialog()?.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it.each([
    ['landing', 'q-strip__start'],
    ['answering', 'q-strip__input'],
    ['reveal', 'next'],
    ['results', 'opener'],
  ] as const)('gives the focus on %s to %s', async (phase, target) => {
    render(
      <>
        <button type="button" className="q-strip__start" />
        <input className="q-strip__input" />
        <button type="button" className="next" data-reveal-next="" />
        <button type="button" className="opener" onClick={openHelp}>
          ?
        </button>
        <HelpDialog game={inPhase(phase)} actions={actions} />
      </>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '?' }));
    await user.keyboard('{Escape}');
    expect(document.activeElement?.className).toBe(target);
  });

  it('says where the game keeps things: a cookie on the web, nothing sent in the single file', () => {
    act(openHelp);
    const { rerender } = render(<HelpDialog game={inPhase('landing')} actions={actions} />);
    expect(dialog()?.textContent).toContain('One anonymous cookie keeps your place.');
    expect(dialog()?.textContent).toContain('everything you enter is saved with your game under a random id');
    expect(dialog()?.textContent).toContain('Cloudflare counts visits for us, without cookies.');
    const game = inPhase('landing');
    rerender(<HelpDialog game={{ ...game, config: { ...game.config, standalone: true } }} actions={actions} />);
    expect(dialog()?.textContent).toContain('Nothing leaves this device');
    expect(dialog()?.textContent).not.toMatch(/cookie|our server|Cloudflare/);
  });

  it('lists the six ranks with the profit that each takes', () => {
    act(openHelp);
    render(<HelpDialog game={inPhase('landing')} actions={actions} />);
    const steps = [...document.querySelectorAll('.q-ranks li')].map((li) => li.textContent);
    expect(steps).toEqual([
      'Index Huggerunder $1,500',
      'Stock Pickerfrom $1,500',
      'Contrarianfrom $2,800',
      'Alpha Hunterfrom $4,000',
      'Arbitrageurfrom $5,200',
      'Quantillionairefrom $6,300',
    ]);
  });

  it('closes from the Close button', async () => {
    render(<Page />);
    act(openHelp);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Close' }));
    expect(dialog()).toBeNull();
  });

  it.each(['landing', 'reveal', 'results'] as const)('opens on ? on the %s screen', (phase) => {
    render(<Page phase={phase} />);
    fireEvent.keyDown(document.body, { key: '?', shiftKey: true });
    expect(dialog()).not.toBeNull();
  });

  it.each(['countdown', 'answering', 'closing'] as const)('ignores ? during %s', (phase) => {
    render(<Page phase={phase} />);
    fireEvent.keyDown(document.body, { key: '?' });
    expect(dialog()).toBeNull();
  });

  it('leaves ? to a box that is being typed in', async () => {
    render(<Page />);
    await userEvent.setup().type(screen.getByLabelText('answer'), '?');
    expect(dialog()).toBeNull();
  });
});
