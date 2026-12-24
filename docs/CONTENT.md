# The prompt bank

Quantillion's questions live in `packages/content/`. There are 42 prompts in 7 slots of 6. Slot number is round number, so a sheet runs from everyday knowledge (slot 1) to specialist topics (slot 7). Lists are frozen at the date in each file's `asOf`, currently 30 November 2026.

| Path | What it holds |
|---|---|
| `prompts/<id>.json` | One prompt and every answer it accepts |
| `panel/<persona>.json` | Answers written blind by three personas, used to test coverage |
| `conflicts.json` | Pairs of prompts that must not share a sheet |
| `schedule.json` | Generated daily sheets, one row per day |
| `src/plan.ts` | The list of prompts and their slots |
| `dist/bundle.json` | Build output that the API loads. Git-ignored |

Answers stay on the server. Never import a prompt file or the bundle into the web app; `npm run check:leak` tests for this.

## Prompt files

```json
{
  "id": "currency",
  "slot": 1,
  "text": "Name a currency in circulation.",
  "label": "Currency",
  "category": "World",
  "scope": "What counts and what does not, in 95 characters or fewer.",
  "asOf": "2026-11-30",
  "difficulty": 1,
  "target": 150,
  "strip": { "prefix": [], "suffix": [] },
  "sources": ["https://…"],
  "answers": [
    { "display": "Euro", "aliases": ["eur"], "tier": "consensus" },
    { "display": "Mauritanian ouguiya", "aliases": ["ouguiya"], "tier": "fattail", "fact": "One sentence." }
  ],
  "tail": ["Samoan tālā|tala|wst"],
  "ambiguous": [],
  "notes": "How the list was ranked, what was left out and why, sources for the fact."
}
```

- `tail` is shorthand for Dark Pool answers: the display name, then aliases, separated by `|`.
- `scope` is one plain line of at most 95 characters. Longer lines are cut off on a phone with the keyboard open.
- `strip` lists words that are optional across the prompt, such as "capital" in hedge fund names.
- `ambiguous` makes the game ask which answer the player meant. Players see at most 4 options, so list the best known. It may never list the jackpot.
- `noFuzzy: true` turns off typo suggestions for an answer that is easily confused with another real one.

## Tiers

Tiers are editors' judgements of how common an answer is. They are not measured from play.

| Tier | bps | Use it for |
|---|---|---|
| `consensus` | 10 | The first things most people say. At least 3 |
| `crowded` | 15 | The clever pick that many people make. 0 to 4 |
| `offindex` | 30 | Well known, but not first to mind |
| `edge` | 60 | Known to enthusiasts and practitioners |
| none, or in `tail` | 85 | Every other valid answer |
| `fattail` | 100 | The jackpot: exactly one, with a `fact` |

A household name should never sit in the tail. A bare name shared by several answers of similar fame ("peso", "krone", "Bernoulli") goes in `ambiguous`, not on one of them. If one holder is far better known than the rest ("Graham" for Benjamin Graham), make the name an alias of that one.

## How matching works

Matching ignores case, accents, punctuation, spacing, a leading "the" and simple plurals, so do not add aliases that differ only in those. Do add tickers, acronyms, former names and short forms. Two names for one thing are one answer with an alias, never two answers. A name can belong to only one answer. An exact name always beats a typo match. Near misses of longer names produce a suggestion, and near misses of the jackpot never reveal it.

## Edit a prompt

1. Edit the file. Check each new answer against a source and the scope line. If you are not sure, leave it out.
2. Run `npm run content:check -- <id>`. Fix every error. Fix each warning or explain it in `notes`. Add `--verbose` to see all of them.
3. Run `npm run content:try -- <id> "an answer" "a misspelling" "a wrong answer"` to see how the game judges each text.
4. Run `npm run content:panel -- <id>`. Accept every rejected answer that is valid.
5. Run `npm run content:build` and restart the API.

Company, index and exchange lists go out of date. When you move `asOf`, look for mergers, delistings and renames first, and check that `notes` still describes the list.

## Add a prompt

1. Choose an id. It is permanent: never rename a released prompt or move it to another slot.
2. Add it to `src/plan.ts`, then create `prompts/<id>.json` with at least 40 answers, 3 of them Consensus and at least a quarter Dark Pool.
3. Confirm the jackpot fact in two independent sources and put both links in `notes`.
4. If it overlaps a prompt in another slot, add the pair to `conflicts.json`.
5. Add 15 answers for it to each file in `panel/`, written before the author sees the list.
6. Follow the edit steps above.
7. Regenerate the schedule with `npm run content:schedule -- --from <sheetNo>`, using a sheet number after today's. Published rows must not change.

The planned bank has six prompts in every slot. Read `src/schedule.ts` and `src/plan.ts` before making slots uneven, because the daily rotation uses each prompt once per six-day cycle.
