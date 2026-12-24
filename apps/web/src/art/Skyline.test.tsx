// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Skyline, TierGlyph, TowerHero } from '.';
import type { SkylineProps } from './types';

const base: SkylineProps = {
  towers: Array.from({ length: 7 }, (_, index) =>
    index < 2
      ? {
          index,
          state: 'built' as const,
          tier: index ? ('edge' as const) : ('none' as const),
          seed: '1a2b3c4d',
          caption: index ? 'Tenge' : undefined,
        }
      : { index, state: index === 2 ? ('active' as const) : ('empty' as const) },
  ),
  size: 'full',
  revealIndex: null,
  skipToken: 0,
  average: 300,
  reducedMotion: false,
};
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(488);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('describes the skyline in words', () => {
  render(<Skyline {...base} />);
  const label = screen.getByRole('img').getAttribute('aria-label')!;
  expect(label).toContain('Prompt 1: $0, No Fill');
  expect(label).toContain('Prompt 2: $600, Edge, Tenge');
  expect(label).toContain('Prompt 3: in progress');
  expect(label).toContain('Your average $300.');
});

it('is drawn for the new width at once when the window turns', () => {
  let resized = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const { container } = render(<Skyline {...base} />);
  const width = () => container.querySelector('svg[role="img"]')!.getAttribute('width');
  expect(width()).toBe('1200');
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  act(() => resized());
  expect(width()).toBe('1000');
});

it('stays under 900 elements with seven towers', () => {
  const towers = base.towers.map((t) => ({
    index: t.index,
    state: 'built' as const,
    tier: 'fattail' as const,
    seed: `${t.index}abc`,
  }));
  const { container } = render(<Skyline {...base} towers={towers} />);
  expect(container.querySelectorAll('svg *').length).toBeLessThanOrEqual(900);
});

it('skips to the finished drawing, fires onRevealDone once and leaves no overrides behind', () => {
  const done = vi.fn();
  const p = { ...base, revealIndex: 1, onRevealDone: done };
  const { container, rerender } = render(<Skyline {...p} />);
  expect(container.querySelectorAll('[data-k="draw"][style*="hidden"]').length).toBeGreaterThan(0);
  rerender(<Skyline {...p} skipToken={1} />);
  expect(done).toHaveBeenCalledTimes(1);
  expect(done).toHaveBeenCalledWith(1);
  const built = container.innerHTML.replaceAll(' style=""', '');
  rerender(<Skyline {...p} skipToken={2} />);
  expect(done).toHaveBeenCalledTimes(1);
  expect(built).not.toMatch(/stroke-dashoffset/);
  expect(screen.getAllByText('$600').length).toBeGreaterThan(1);
});

it('draws the average across once, without reporting a reveal', () => {
  const done = vi.fn();
  const { container, rerender } = render(<Skyline {...base} drawAverage onRevealDone={done} />);
  expect(Number(container.querySelector('[data-k="wipe"]')!.getAttribute('width'))).toBe(0);
  rerender(<Skyline {...base} drawAverage onRevealDone={done} skipToken={1} />);
  expect(Number(container.querySelector('[data-k="wipe"]')!.getAttribute('width'))).toBeGreaterThan(900);
  expect(done).not.toHaveBeenCalled();
});

it('measures its box again as soon as the size changes', () => {
  const { container, rerender } = render(<Skyline {...base} />);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(390);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(56);
  rerender(<Skyline {...base} size="mini" />);
  expect(container.querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 390 56');
});

it('marks the specimen at every size', () => {
  for (const size of ['full', 'compact', 'mini'] as const) {
    render(<Skyline {...base} size={size} specimen={{ dayId: '2026-12-24' }} average={null} />);
    expect(screen.getByText('SPECIMEN')).toBeTruthy();
    cleanup();
  }
});

it('hero can be skipped', () => {
  const done = vi.fn();
  const p = { tier: 'fattail' as const, seed: 'abc', animate: true, onDone: done, reducedMotion: false, heightPx: 300 };
  const { rerender } = render(<TowerHero {...p} skipToken={0} />);
  rerender(<TowerHero {...p} skipToken={1} />);
  expect(done).toHaveBeenCalledTimes(1);
});

it('glyph is hidden from assistive tech unless titled', () => {
  const { container } = render(
    <>
      <TierGlyph tier="edge" size={20} />
      <TierGlyph tier="edge" size={20} title="Edge" />
    </>,
  );
  expect(container.querySelectorAll('[aria-hidden]').length).toBe(1);
  expect(screen.getByRole('img', { name: 'Edge' })).toBeTruthy();
});

it('says whose average the line is', () => {
  const { rerender } = render(<Skyline {...base} />);
  expect(screen.getByText('YOUR AVG $300')).toBeTruthy();
  rerender(<Skyline {...base} size="compact" />);
  expect(screen.getByText('AVG $300')).toBeTruthy();
  // The widest figure on the narrowest phone still says what it is, and ends inside the sheet.
  for (const width of [320, 390, 559]) {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
    cleanup();
    render(<Skyline {...base} size="compact" average={1000} />);
    const tag = screen.getByText('AVG $1,000');
    expect(Number(tag.getAttribute('x')) + Number(tag.getAttribute('textLength'))).toBeLessThanOrEqual(width - 2);
  }
});

it('draws and plays nothing while it is hidden', () => {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(0);
  const done = vi.fn();
  const { container, rerender } = render(<Skyline {...base} revealIndex={1} onRevealDone={done} />);
  rerender(<Skyline {...base} revealIndex={1} onRevealDone={done} skipToken={1} />);
  expect(container.querySelector('svg')).toBeNull();
  expect(done).not.toHaveBeenCalled();
});

it('measures again when a reveal gives it more height', () => {
  const { container, rerender } = render(<Skyline {...base} />);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(560);
  rerender(<Skyline {...base} revealIndex={1} />);
  expect(container.querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 1200 560');
});

it('prints the specimen stamp on clean paper, at full strength', () => {
  const { container } = render(<Skyline {...base} size="compact" specimen={{ dayId: '2026-12-24' }} average={null} />);
  const stamp = screen.getByText('SPECIMEN').parentElement!;
  expect(stamp.getAttribute('opacity')).toBeNull();
  expect(Number(stamp.querySelector('rect')!.getAttribute('fill-opacity'))).toBeGreaterThanOrEqual(0.9);
  expect(container.querySelector('.q-art')).not.toBeNull();
});

it('sets the finished towers back during a reveal without drawing them again', () => {
  const { container } = render(<Skyline {...base} revealIndex={1} />);
  const old = container.querySelector('[data-k="rest"]')!;
  expect(old.querySelectorAll('[data-k="draw"]').length).toBeGreaterThan(0);
  expect(old.querySelectorAll('[style*="hidden"], [style*="dash"]')).toHaveLength(0);
});
