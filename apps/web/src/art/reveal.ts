import { formatMoney } from '@quantillion/shared';
import { ease, rest, span } from './timeline';

/**
 * Drives one build animation by writing straight to the DOM (no React renders per frame).
 * Elements opt in with data attributes:
 *   data-k="draw"  data-a data-b data-l   stroke drawn from its first point, l = longest contour
 *   data-k="fade"  data-a data-b          opacity
 *   data-k="cross" data-a data-b data-c data-d   in between a and b, out between c and d
 *   data-k="move"  data-a data-b data-y   slides from y px away
 *   data-k="count" data-a data-b data-v   counts up to v dollars
 *   data-k="rest"  data-a                 pale while another tower of a build lasting `a` ms goes up
 *   data-k="wipe"  data-a data-b data-v   grows the width attribute (a clip) to v
 */
type Item = { el: SVGElement; k: string; a: number; b: number; c: number; d: number; v: number };

export class Reveal {
  private items: Item[];
  constructor(root: Element) {
    this.items = [...root.querySelectorAll<SVGElement>('[data-k]')]
      // The ink of a finished tower is not drawn again.
      .filter((el) => !el.parentElement?.closest('[data-k="rest"]'))
      .map((el) => {
        const n = (name: string) => Number(el.dataset[name] ?? 0);
        return {
          el,
          k: el.dataset.k!,
          a: n('a'),
          b: n('b'),
          c: n('c'),
          d: n('d'),
          v: Number(el.dataset.l ?? el.dataset.y ?? el.dataset.v ?? 0),
        };
      });
  }

  apply(t: number) {
    for (const it of this.items) {
      const s = it.el.style;
      const q = span(t, it.a, it.b);
      switch (it.k) {
        case 'draw':
          if (q <= 0) s.visibility = 'hidden';
          else if (q >= 1) {
            if (s.visibility !== '') s.visibility = '';
            if (s.strokeDasharray !== '') {
              s.strokeDasharray = '';
              s.strokeDashoffset = '';
            }
          } else {
            s.visibility = '';
            if (s.strokeDasharray === '') s.strokeDasharray = `${it.v} ${it.v}`;
            s.strokeDashoffset = String(it.v * (1 - ease(q)));
          }
          break;
        case 'fade':
          s.opacity = q >= 1 ? '' : String(ease(q));
          break;
        case 'cross': {
          const o = ease(q) * (1 - span(t, it.c, it.d));
          s.visibility = o > 0 ? 'visible' : '';
          s.opacity = String(o);
          break;
        }
        case 'move': {
          const m = (1 - ease(q)) * it.v;
          s.transform = m === 0 ? '' : `translateY(${m}px)`;
          break;
        }
        case 'rest':
          s.opacity = String(rest(t, it.a));
          break;
        case 'wipe':
          it.el.setAttribute('width', String(it.v * (1 - (1 - q) ** 1.7)));
          break;
        case 'count': {
          const node = it.el.firstChild;
          if (node) node.nodeValue = formatMoney(it.v * (q >= 1 ? 1 : ease(q)));
          break;
        }
      }
    }
  }

  reset() {
    for (const { el, k, v } of this.items) {
      const s = el.style;
      if (k === 'draw') {
        s.visibility = '';
        s.strokeDasharray = '';
        s.strokeDashoffset = '';
      } else if (k === 'cross') {
        s.visibility = '';
        s.opacity = '';
      } else if (k === 'move') s.transform = '';
      else if (k === 'wipe') el.setAttribute('width', String(v));
      else if (k === 'count') {
        if (el.firstChild) el.firstChild.nodeValue = formatMoney(v);
      } else s.opacity = '';
    }
  }
}
