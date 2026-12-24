import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './server';

/** Names, scores and lines as the product specification prints them (PLAN.md section 2), typed out on purpose. */
export const TIERS = {
  none: { name: 'No Fill', bps: 0, glyph: '·' },
  consensus: { name: 'Consensus', bps: 10, glyph: '▁' },
  crowded: { name: 'Crowded Trade', bps: 15, glyph: '▂' },
  offindex: { name: 'Off-Index', bps: 30, glyph: '▃' },
  edge: { name: 'Edge', bps: 60, glyph: '▅' },
  darkpool: { name: 'Dark Pool', bps: 85, glyph: '▇' },
  fattail: { name: 'Fat Tail', bps: 100, glyph: '█' },
} as const;
export type Tier = keyof typeof TIERS;

/** The seven fixture prompts in play order, with one answer per tier. */
export const FIXTURES = [
  {
    text: 'Name a colour.',
    consensus: 'Red',
    crowded: 'Teal',
    offindex: 'Pink',
    edge: 'Magenta',
    darkpool: 'Gamboge',
    fattail: 'Smaragdine',
  },
  {
    text: 'Name a programming language.',
    consensus: 'Python',
    crowded: 'Rust',
    offindex: 'Ruby',
    edge: 'Kotlin',
    darkpool: 'Erlang',
    fattail: 'Plankalkül',
  },
  {
    text: 'Name a bank.',
    consensus: 'HSBC',
    crowded: 'Lehman Brothers',
    offindex: 'UBS',
    edge: 'Nomura',
    darkpool: 'Nordea',
    fattail: 'Monte dei Paschi di Siena',
  },
  {
    text: 'Name a letter of the Greek alphabet.',
    consensus: 'Alpha',
    crowded: 'Omega',
    offindex: 'Sigma',
    edge: 'Zeta',
    darkpool: 'Eta',
    fattail: 'Xi',
  },
  {
    text: 'Name a chemical element.',
    consensus: 'Oxygen',
    crowded: 'Uranium',
    offindex: 'Silver',
    edge: 'Bismuth',
    darkpool: 'Hafnium',
    fattail: 'Praseodymium',
  },
  {
    text: 'Name a fruit.',
    consensus: 'Apple',
    crowded: 'Dragon fruit',
    offindex: 'Mango',
    edge: 'Quince',
    darkpool: 'Loquat',
    fattail: 'Medlar',
  },
  {
    text: 'Name a river.',
    consensus: 'Nile',
    crowded: 'Mekong',
    offindex: 'Seine',
    edge: 'Loire',
    darkpool: 'Pilcomayo',
    fattail: 'Okavango',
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
export function realAnswer(promptText: string, tier: Tier = 'darkpool'): string {
  if (!existsSync(BUNDLE)) throw new Error('No content bundle. Run "npm run build" first.');
  prompts ??= (JSON.parse(readFileSync(BUNDLE, 'utf8')) as { prompts: BundlePrompt[] }).prompts;
  const answer = prompts.find((p) => p.text === promptText)?.answers.find((a) => a.tier === tier);
  if (!answer) throw new Error(`The question bank has no ${tier} answer for "${promptText}".`);
  return answer.display;
}
