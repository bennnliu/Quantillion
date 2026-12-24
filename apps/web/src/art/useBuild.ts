import { createContext, useContext, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { Reveal } from './reveal';
import { T } from './timeline';

/** Art lab only: freezes every build at a fixed time so frames can be captured exactly. */
export const ArtClock = createContext<{ t: number } | null>(null);

export interface BuildOptions {
  /** Identity of the build. null = nothing to build. A key plays once. */
  key: string | null;
  /** False until the drawing has a size. */
  ready: boolean;
  /** Changes when the drawing is laid out again (the build continues from where it was). */
  layout: unknown;
  duration: number;
  skipToken: number;
  reducedMotion: boolean;
  root: RefObject<Element | null>;
  /** Paints the wash canvas; null = final state. */
  paint: (t: number | null) => void;
  onDone?: (() => void) | undefined;
}

/** Plays a build once per key. Always ends by removing every inline override, so the last frame is the static drawing. */
export function useBuild(o: BuildOptions) {
  const clock = useContext(ArtClock);
  const latest = useRef(o);
  latest.current = o;
  const run = useRef<{ key: string; start: number; done: boolean; finish: (() => void) | null } | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a build restarts only for these; the rest is read through `latest`.
  useLayoutEffect(() => {
    const { key, ready, duration, reducedMotion } = latest.current;
    const root = latest.current.root.current;
    if (key === null || !ready || !root) {
      latest.current.paint(null);
      return;
    }
    if (run.current?.key !== key) run.current = { key, start: -1, done: false, finish: null };
    const me = run.current;
    if (me.done) {
      latest.current.paint(null);
      return;
    }
    const groups = root.matches('[data-build]') ? [root] : [...root.querySelectorAll('[data-build]')];
    const drvs = groups.map((el) => ({
      r: new Reveal(el),
      delay: Number((el as SVGElement).dataset.delay ?? 0),
      rate: Number((el as SVGElement).dataset.rate ?? 1),
    }));
    const drv = {
      apply: (t: number) => {
        for (const d of drvs) d.r.apply((t - d.delay) * d.rate);
      },
      reset: () => {
        for (const d of drvs) d.r.reset();
      },
    };
    const opacity = (v: string) => {
      for (const el of groups) (el as SVGElement).style.opacity = v;
    };
    let raf = 0;

    if (clock) {
      if (clock.t >= duration) latest.current.paint(null);
      else {
        drv.apply(clock.t);
        latest.current.paint(clock.t);
      }
      return () => drv.reset();
    }

    const finish = () => {
      if (me.done) return;
      me.done = true;
      me.finish = null;
      cancelAnimationFrame(raf);
      drv.reset();
      opacity('');
      latest.current.paint(null);
      latest.current.onDone?.();
    };
    me.finish = finish;

    if (reducedMotion) {
      latest.current.paint(null);
      const step = (now: number) => {
        if (me.start < 0) me.start = now;
        const p = (now - me.start) / T.fade;
        if (p >= 1) return finish();
        opacity(String(p));
        raf = requestAnimationFrame(step);
      };
      opacity('0');
      raf = requestAnimationFrame(step);
    } else {
      drv.apply(me.start < 0 ? 0 : performance.now() - me.start);
      latest.current.paint(me.start < 0 ? 0 : performance.now() - me.start);
      const step = (now: number) => {
        if (me.start < 0) me.start = now;
        const t = now - me.start;
        if (t >= duration) return finish();
        drv.apply(t);
        latest.current.paint(t);
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }
    return () => {
      cancelAnimationFrame(raf);
      drv.reset();
      opacity('');
    };
  }, [o.key, o.ready, o.layout, clock]);

  // Any change of the token finishes a running build at once.
  const token = useRef(o.skipToken);
  useEffect(() => {
    if (token.current === o.skipToken) return;
    token.current = o.skipToken;
    run.current?.finish?.();
  }, [o.skipToken]);
}
