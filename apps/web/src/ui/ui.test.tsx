import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CommandStrip, type CommandStripProps, Dialog, TimerLine } from './index';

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
      rerender(<Harness mode={mode} stamp={{ text: 'Nile', bps: 10 }} />);
      expect(container.querySelector('input')).toBe(input);
      expect(input?.readOnly).toBe(mode === 'closed');
    }
  });
});

describe('Dialog', () => {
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
