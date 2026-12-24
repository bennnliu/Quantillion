import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Banner, CommandStrip, type CommandStripProps, Dialog, TimerLine } from './index';
import { clip, Quoted } from './StatusLine';

function Harness(props: Partial<CommandStripProps> & Pick<CommandStripProps, 'mode'>) {
  const [value, setValue] = useState('');
  return <CommandStrip label="Name a river" onSubmit={() => {}} {...props} value={value} onChange={setValue} />;
}

function Page() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        open
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Help">
        <button type="button">inside</button>
      </Dialog>
    </>
  );
}

describe('CommandStrip', () => {
  it('submits typed text on Enter and ignores a blank box', async () => {
    const onSubmit = vi.fn();
    render(<Harness mode="live" onSubmit={onSubmit} />);
    const user = userEvent.setup();
    const input = screen.getByLabelText('Name a river');
    await user.type(input, '  {Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    await user.type(input, 'nile{Enter}');
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith('  nile');
  });

  it('accepts typing but not Enter during the countdown or while busy', async () => {
    const onSubmit = vi.fn();
    const { rerender } = render(<Harness mode="ready" onSubmit={onSubmit} />);
    const user = userEvent.setup();
    const input = screen.getByLabelText<HTMLInputElement>('Name a river');
    await user.type(input, 'nile{Enter}');
    rerender(<Harness mode="live" busy onSubmit={onSubmit} />);
    await user.type(input, '{Enter}');
    await user.click(screen.getByRole('button', { name: /^Submit answer/ }));
    expect(input.value).toBe('nile');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('sends each order once, also where a sandbox keeps the form from submitting', async () => {
    const onSubmit = vi.fn();
    const { container } = render(<Harness mode="live" onSubmit={onSubmit} />);
    const native = vi.fn();
    container.querySelector('form')?.addEventListener('submit', native);
    const user = userEvent.setup();
    const input = screen.getByLabelText('Name a river');
    await user.type(input, 'nile{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: /^Submit answer/ }));
    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(native).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter', repeat: true });
    // Safari: the Enter that ends a composition.
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('keeps one input element through every mode, read-only only when closed', () => {
    const { container, rerender } = render(<Harness mode="start" />);
    const input = container.querySelector('input');
    for (const mode of ['ready', 'live', 'closed', 'stamped', 'start'] as const) {
      rerender(<Harness mode={mode} stamp={{ text: 'Nile', profit: 100 }} />);
      expect(container.querySelector('input')).toBe(input);
      expect(input?.readOnly).toBe(mode === 'closed');
    }
  });
});

describe('CommandStrip focus', () => {
  it('hands the focus back to the Start button when a start fails', () => {
    const { container, rerender } = render(<Harness mode="start" />);
    expect(document.activeElement).toBe(document.body);
    container.querySelector('input')?.focus();
    rerender(<Harness mode="start" busy />);
    rerender(<Harness mode="start" />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /break ground/i }));
  });

  it('treats invisible characters as an empty box', async () => {
    const onSubmit = vi.fn();
    render(<Harness mode="live" onSubmit={onSubmit} />);
    const input = screen.getByLabelText('Name a river');
    fireEvent.change(input, { target: { value: '\u200b\u200b' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('Banner', () => {
  it('puts the focus on its action when that is the thing to do, and keeps it while busy', async () => {
    const onClick = vi.fn();
    const banner = (busy: boolean) => (
      <Banner tone="error" autoFocus action={{ label: 'Retry', onClick, busy }}>
        Connection lost.
      </Banner>
    );
    const { rerender } = render(banner(false));
    await userEvent.setup().keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(banner(true));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Retry' }));
  });
});

describe('Dialog', () => {
  it('keeps the focus inside when the focused control goes away', () => {
    const page = (retry: boolean) => (
      <Dialog open onClose={() => {}} title="Answers">
        {retry ? <button type="button">Retry</button> : <p>Loading</p>}
      </Dialog>
    );
    const { rerender } = render(page(true));
    screen.getByRole('button', { name: 'Retry' }).focus();
    rerender(page(false));
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Answers' }));
  });

  it('keeps Tab inside, closes on Escape and returns focus', async () => {
    render(<Page />);
    const user = userEvent.setup();
    await user.click(screen.getByText('open'));
    screen.getByText('inside').focus();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByText('inside')).toBeNull();
    expect(document.activeElement).toBe(screen.getByText('open'));
  });
});

describe('TimerLine', () => {
  const now = () => 0;
  it('shows whole seconds left and turns urgent at five', () => {
    const { container, rerender } = render(<TimerLine phase="running" endsAt={17_600} durationMs={25_000} now={now} />);
    expect(screen.getByText('18 s')).toBeTruthy();
    rerender(<TimerLine phase="running" endsAt={5_000} durationMs={25_000} now={now} />);
    expect(screen.getByText('5 s')).toBeTruthy();
    expect(container.querySelector('.q-timer')?.getAttribute('data-urgent')).toBe('true');
  });
});

describe('player text in a message', () => {
  it('keeps the beginning, cuts by visible characters and leaves no gap before the quote', () => {
    expect(clip('gold', 18)).toBe('gold');
    expect(clip('michigan consumer sentiment', 18)).toBe('michigan consumer…');
    expect(clip('👩‍👩‍👧'.repeat(5), 4)).toBe(`${'👩‍👩‍👧'.repeat(3)}…`);
  });

  it('isolates right-to-left text', () => {
    render(<Quoted>{'مرحبا بكم في السوق المالية اليوم '.repeat(2)}</Quoted>);
    const text = document.querySelector('bdi')?.textContent ?? '';
    expect(text.startsWith('مرحبا')).toBe(true);
    expect(text).toMatch(/\S…$/);
  });
});
