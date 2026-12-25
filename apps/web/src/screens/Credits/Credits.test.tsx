import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Credits } from './Credits';

it('names the host and links to its site', () => {
  render(<Credits />);
  const link = screen.getByRole('link', { name: /^Hosted by snipertechnologies\.com/ });
  expect(link.getAttribute('href')).toBe('https://snipertechnologies.com');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toContain('noopener');
});

it('is plain text beside a running clock', () => {
  const { container } = render(<Credits link={false} />);
  expect(container.textContent).toBe('Hosted by snipertechnologies.com');
  expect(screen.queryByRole('link')).toBeNull();
});
