# The prompt bank

Quantillion's questions live in `packages/content/`. There are 217 prompts, 31 in each of 7 slots, so a month of games has no repeat. Slot number is round number, so a sheet runs from everyday knowledge (slot 1) to specialist topics (slot 7). Lists are frozen at the date in each file's `asOf`, currently 30 November 2026.

| Path                   | What it holds                                                  |
| ---------------------- | -------------------------------------------------------------- |
| `prompts/<id>.json`    | One prompt and every answer it accepts                         |
| `panel/<persona>.json` | Answers written blind by three personas, used to test coverage |
| `conflicts.json`       | Pairs of prompts that must not share a sheet                   |
| `schedule.json`        | Generated daily sheets, one row per day                        |
| `src/plan.ts`          | The list of prompts and their slots                            |
| `dist/bundle.json`     | Build output that the API loads. Git-ignored                   |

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
- `scope` is one plain line of at most 95 characters. Longer lines are cut off on a phone with the keyboard open, so the check refuses them.
- `strip` lists words that are optional across the prompt: `prefix` at the start of an answer, `suffix` at the end, such as "capital" in hedge fund names. The entry `{country}` stands for every country, nationality and city state, so `"prefix": ["{country}"]` makes "Japanese CPI" count as "CPI". The entry `{legal}` stands for company forms: Inc, Ltd, plc, S.p.A., N.V., A/S and so on. The entry `{title}` stands for Sir, Dr, Professor and so on, and tells the game that the answers are people; the loader adds it to the prompts in `PEOPLE_PROMPTS`. There are no other placeholders.
- `ambiguous` makes the game ask which answer the player meant. Players see at most 4 options, so list the best known. It may never list the jackpot. The prompts about people (`PEOPLE_PROMPTS` in `src/plan.ts`) also ask by themselves: see "Surnames" below.
- `noFuzzy: true` turns off typo suggestions for an answer that is easily confused with another real one.

## Tiers

Tiers are editors' judgements of how common an answer is. They are not measured from play.

| Tier                                        | Profit | Use it for                                                                        |
| ------------------------------------------- | ------ | --------------------------------------------------------------------------------- |
| `consensus`                                 | $100   | The first things most people say. At least 3                                      |
| `crowded`                                   | $150   | The clever pick that many people make. 0 to 4, or 0 to 8 in a list of 200 or more |
| `offindex`                                  | $300   | Well known, but not first to mind                                                 |
| `edge`                                      | $600   | Known to enthusiasts and practitioners                                            |
| `darkpool`: leave `tier` out, or use `tail` | $850   | Every other valid answer                                                          |
| `fattail`                                   | $1,000 | Exactly one, with a `fact`                                                        |

A household name should never sit in the tail. A bare name shared by several answers of similar fame ("peso", "krone", "Bernoulli") goes in `ambiguous`, not on one of them. If one holder is far better known than the rest ("Graham" for Benjamin Graham), make the name an alias of that one.

## How matching works

A text is read from the most literal wording to the loosest. The first reading that a listed name shares wins, so an exact name always beats a shortened one, and a shortened one always beats a typo.

1. **As typed.** Case, accents, punctuation, spacing and a leading "the" never matter. Umlauts may be written out (Goedel for Gödel). Signs count only inside a name: C++, F#, A*, C--. A space before the sign does not matter ("J ++"), and %B is read as "percent B". Numbers are read as they are said: 2.7 is not 27, 1/2 is not 12, √2 is "root 2", and a Greek letter is its name (β, μm).
2. **Small grammar undone.** A leading "a" or "an", a possessive "'s", a plural on the last word. The plurals of currencies that take no "s" (kronor, reais, lei) count too. Only the player may add a plural: a listed "Citizens" does not make "citizen" count.
3. **Optional words removed.** The prompt's `strip` words go from the start and end, fewest first. Several can go in a row ("Co., Ltd.").
4. **Parts added or left out.** All other words are spelled right:
   - A name with its own abbreviation in brackets counts: "Value at Risk (VaR)". Anything else in brackets does not.
   - A name with a year counts if a name of that answer, or an `ambiguous` year, has the year too: "Tulip mania of 1637". In a prompt where many answers have a year, a year off by one is offered, and so is a name without its year. Any other year is another event and matches nothing, so **write the years of an event as aliases**.
   - A missing or extra small word (of, on, the, at, de) is offered: "Bank England", "Hull and White". Two other words must be left, and one small word is never read as another.
   - In the prompts about people, a surname with a fitting first name or initials: see "Surnames" below.
5. **Typos.** The player is asked "Did you mean…?" and nothing scores until they confirm.
6. **Abbreviations that no list holds.** The first letters of a name's words ("JMK", "TBS" for The Big Short), or its words cut to three letters or more ("Geo Brownian Motion"), are asked the same way. If several answers fit, the player chooses. Two letters only find answers up to Off-Index, so that trying letters does not turn up rare ones. An abbreviation written as an alias still counts at once, so **write the common ones as aliases**.

Rules that keep a wrong answer from scoring:

- **One word that is left over never scores.** "Power Corporation" makes "power" match nothing, "Nepal Stock Exchange" makes "nepal" match nothing. The same goes for longer rests made only of common words and countries. Such a rest still counts together with an optional word that the listed name had: "Power Corp".
- So **write a short form as an alias if it is a real name for the answer** ("citadel" for Citadel LLC, "shanghai" for an exchange). An alias always counts exactly as written. Do not write one that a player could type without knowing the answer. The check refuses a bare country (`BARE_COUNTRY`, except in `COUNTRY_NAME_PROMPTS`: American is an airline), a word like "market" outside Consensus (`GENERIC_ALIAS`), and an everyday word for a little-known person or company (`EVERYDAY_WORD`).
- When two answers share a shortened form, it matches neither, and the check warns with `DERIVED_KEY_DROPPED`. Give the form to the best-known answer as an alias, or add an `ambiguous` entry.
- Typos are suggested from 5 letters, with the same first letter and one edit, or two edits from 9 letters. At 8 letters two edits are allowed when only one answer fits and the first two letters agree. Everyday words, countries, cities and texts with digits are never read as typos.
- Doubling the wrong letter is one edit ("tarrif", "Riemman"). A code of two letters with another letter is another code: "NB dollar" is not offered the NZ dollar.
- In a text of several words the edits are also counted word by word: the same first letter, and one edit, or two from 6 letters. So "Tom Basso" is not offered Tom Russo. A text made only of everyday words, such as "national bank", is never a typo.
- A near miss of the jackpot only says "Close. Check the spelling".

### Surnames

In the prompts about people, a surname scores only if it is written as an alias. Write it when the surname alone means that person: "buffett", "euler", "keynes". Any other listed surname makes the game ask for the first name, with a choice when several listed people share it. The check refuses the 150 or so most common surnames (`src/surnames.ts`) as an alias in the Edge, Dark Pool and Fat Tail tiers (`COMMON_SURNAME`).

A surname with the first name or its initial, with or without middle names, scores where the surname alone would ("W. Buffett", "Carl Gauss"). Where it would not, the game offers the one person who fits, or asks which of several ("J. Bernoulli"). Another initial, or a "Jr" that the list does not have, is another person. "A." is always an initial here.

### Aliases to write

What this means for a list: leave out aliases that differ only in case, accents, punctuation, spacing or a simple plural. Do add tickers, acronyms, former names and short forms. Two names for one thing are one answer with an alias, never two answers. A name can belong to only one answer.

A locked answer costs the player the round, so do not write an alias that they may not have meant:

- **The opposite is another answer.** "Out of the money" is not an alias of "In the money". Only a scope line such as "Bull, bear and inverse count once" allows it.
- **A general word that fits several answers** ("recession", "clustering") goes in `ambiguous`. One that names no answer ("crash", or "bitcoin" for a crash) is left out.
- **The right kind of thing only.** An ETF or an exchange is not an index, an exchange is not a token, and an author is not a book. The one exception is "Hull", which is what people call the book: it asks which of his two listed books is meant.
- **Keep the promise of the scope line.** If it says that a word is optional ("bond", "ratio"), list the bare form of every one-word name ("agency" for Agency bond). `src/judging.test.ts` tests this and the opposites.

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
7. Regenerate the schedule with `npm run content:schedule -- --from <sheetNo>`, using a sheet number after today's. Published rows must not change. The command keeps the format of the file, so the diff shows only sheets that changed.

The schedule needs more than 30 prompts in every slot: a prompt comes back after 30 days at the earliest, and the longest unused ones come first. Keep the slots even. `schedule.json` holds 420 days and then starts over, without looking at the gap at that seam, so extend it with `--rows` before it runs out (sheet 420 is 16 February 2028).
