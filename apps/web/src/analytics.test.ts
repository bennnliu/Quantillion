import { afterEach, expect, it } from 'vitest';
import { countVisit } from './analytics';

const beacons = () => [...document.querySelectorAll<HTMLScriptElement>('script[data-cf-beacon]')];
afterEach(() => {
  for (const script of beacons()) script.remove();
});

it('loads the visit counter on the live site only', () => {
  for (const host of ['localhost', '127.0.0.1', '', 'example.com', 'quantillion.snipertechnologies.com.example']) {
    countVisit(host);
  }
  expect(beacons()).toEqual([]);

  countVisit('quantillion.snipertechnologies.com');
  expect(beacons().map((script) => script.src)).toEqual(['https://static.cloudflareinsights.com/beacon.min.js']);
  expect(JSON.parse(beacons()[0]!.dataset.cfBeacon!)).toEqual({
    token: expect.stringMatching(/^[0-9a-f]{32}$/),
    spa: false,
  });
});
