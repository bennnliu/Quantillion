import type { Ref } from 'react';
import './search.css';
import { SearchIcon } from './icons';

export interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** Accessible name and placeholder, e.g. "Search answers". */
  label: string;
  ref?: Ref<HTMLInputElement>;
}

export function SearchField({ value, onChange, label, ref }: SearchFieldProps) {
  return (
    <label className="q-search">
      <SearchIcon />
      <input
        ref={ref}
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
