import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './server';

/** "$1,000", written here once more on purpose: the tests must not share the game's formatter. */
export const usd = (n: number) => `$${String(n).replace(/(\d)(?=(\d{3})+$)/g, '$1,')}`;

/** Names, scores and lines as the product specification prints them (PLAN.md section 2), typed out on purpose. */
export const TIERS = {
  miss: { name: 'Miss', profit: 0, glyph: '·' },
  obvious: { name: 'Obvious', profit: 100, glyph: '▁' },
  popular: { name: 'Popular', profit: 150, glyph: '▂' },
  uncommon: { name: 'Uncommon', profit: 300, glyph: '▃' },
  rare: { name: 'Rare', profit: 600, glyph: '▅' },
  veryrare: { name: 'Very rare', profit: 850, glyph: '▇' },
  jackpot: { name: 'Jackpot', profit: 1000, glyph: '█' },
} as const;
export type Tier = keyof typeof TIERS;

/** The seven fixture prompts in play order, with one answer per tier. */
export const FIXTURES = [
  {
    text: 'Name a colour.',
    obvious: 'Red',
    popular: 'Teal',
    uncommon: 'Pink',
    rare: 'Magenta',
    veryrare: 'Gamboge',
    jackpot: 'Smaragdine',
  },
  {
    text: 'Name a programming language.',
    obvious: 'Python',
    popular: 'Rust',
    uncommon: 'Ruby',
    rare: 'Kotlin',
    veryrare: 'Erlang',
    jackpot: 'Plankalkül',
  },
  {
    text: 'Name a bank.',
    obvious: 'HSBC',
    popular: 'Lehman Brothers',
    uncommon: 'UBS',
    rare: 'Nomura',
    veryrare: 'Nordea',
    jackpot: 'Monte dei Paschi di Siena',
  },
  {
    text: 'Name a letter of the Greek alphabet.',
    obvious: 'Alpha',
    popular: 'Omega',
    uncommon: 'Sigma',
    rare: 'Zeta',
    veryrare: 'Eta',
    jackpot: 'Xi',
  },
  {
    text: 'Name a chemical element.',
    obvious: 'Oxygen',
    popular: 'Uranium',
    uncommon: 'Silver',
    rare: 'Bismuth',
    veryrare: 'Hafnium',
    jackpot: 'Praseodymium',
  },
  {
    text: 'Name a fruit.',
    obvious: 'Apple',
    popular: 'Dragon fruit',
    uncommon: 'Mango',
    rare: 'Quince',
    veryrare: 'Loquat',
    jackpot: 'Medlar',
  },
  {
    text: 'Name a river.',
    obvious: 'Nile',
    popular: 'Mekong',
    uncommon: 'Seine',
    rare: 'Loire',
    veryrare: 'Pilcomayo',
    jackpot: 'Okavango',
  },
] as const;

export const promptAt = (round: number) => FIXTURES[round]!;

interface BundlePrompt {
  text: string;
  answers: { display: string; tier: Tier }[];
}

const BUNDLE = path.join(ROOT, 'packages/content/dist/bundle.json');
let prompts: BundlePrompt[] | undefined;

/** An answer of the real question bank, found by the prompt on screen. */
export function realAnswer(promptText: string, tier: Tier = 'veryrare'): string {
  if (!existsSync(BUNDLE)) throw new Error('No content bundle. Run "npm run build" first.');
  prompts ??= (JSON.parse(readFileSync(BUNDLE, 'utf8')) as { prompts: BundlePrompt[] }).prompts;
  const answer = prompts.find((p) => p.text === promptText)?.answers.find((a) => a.tier === tier);
  if (!answer) throw new Error(`The question bank has no ${tier} answer for "${promptText}".`);
  return answer.display;
}
