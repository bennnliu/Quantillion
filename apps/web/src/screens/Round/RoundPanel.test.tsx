import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { type GameActions, type GameState, initialState } from '../../state';
import { RoundStatus } from './RoundPanel';

afterEach(cleanup);

const ambiguous = (text: string, options: string[]): GameState => ({
  ...initialState,
  phase: 'answering',
  feedback: { kind: 'ambiguous', text, options },
});

describe('RoundStatus', () => {
  it('asks for a first name when a surname belongs to several people', () => {
    render(<RoundStatus game={ambiguous('Wilson', [])} actions={{} as GameActions} />);
    expect(screen.getByRole('status').textContent).toBe('Which “Wilson”? Add a first name.');
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('offers the options when there are some', () => {
    render(<RoundStatus game={ambiguous('pound', ['Pound Sterling', 'Egyptian Pound'])} actions={{} as GameActions} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Pound Sterling', 'Egyptian Pound']);
  });
});
