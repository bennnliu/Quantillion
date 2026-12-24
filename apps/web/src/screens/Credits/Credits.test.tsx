import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Credits } from './Credits';

it.each([false, true])('names the host and links to its site (brief: %s)', (brief) => {
  render(<Credits brief={brief} />);
  const link = screen.getByRole('link', { name: /^Hosted by Sniper/ });
  expect(link.getAttribute('href')).toBe('https://snipertechnologies.com');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toContain('noopener');
});
