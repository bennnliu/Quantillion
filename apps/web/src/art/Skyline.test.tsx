// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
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
  average: 30,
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
  expect(label).toContain('Prompt 1: 0 bps, No Fill');
  expect(label).toContain('Prompt 2: 60 bps, Edge, Tenge');
  expect(label).toContain('Prompt 3: in progress');
  expect(label).toContain('Average 30 bps');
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
  expect(screen.getAllByText('60').length).toBeGreaterThan(1);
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
