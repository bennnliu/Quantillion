# Quantillion

A daily trivia game about markets, money and quantitative finance, played in the browser. Seven prompts, 25 seconds each, one scoring answer per prompt. The bank holds 217 prompts, enough for a month of games without a repeat. The rarer your answer, the more you make and the taller you build.

![The landing page: the six tiers, the command strip and an example skyline](docs/images/landing.jpg)

## How to play

1. Each round asks for one thing from a broad list, such as "Name a currency in circulation."
2. Type an answer and press Enter. An answer that is not on the list costs only time. A near miss or an abbreviation may bring a "did you mean" question.
3. The first accepted answer locks in and builds a tower. Its height is your profit: one floor for every $50.
4. After seven rounds you have a profit out of $7,000, a rank and a skyline to share.

| Tier                             | Profit |
| -------------------------------- | ------ |
| No Fill (no answer in time)      | $0     |
| Consensus                        | $100   |
| Crowded Trade                    | $150   |
| Off-Index                        | $300   |
| Edge                             | $600   |
| Dark Pool                        | $850   |
| Fat Tail (one answer per prompt) | $1,000 |

Profit is play money: it is simply your score.

Tiers are editors' judgements of how common an answer is, not measurements from play. Everyone gets the same sheet each day, and a new one starts at midnight, New York time. Practice sheets do not count. There are no accounts: one anonymous cookie keeps your place. The server keeps every game for good under a random id, with everything the player entered. The live site counts visits with Cloudflare Web Analytics, which sets no cookie; a copy you run or host yourself does not.

| The reveal                                                 | The finished sheet                                                              |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------- |
| ![A Fat Tail answer and its tower](docs/images/reveal.jpg) | ![Results: profit, rank, answers and the seven towers](docs/images/results.jpg) |

## Run it locally

You need Git and Node.js 22.22.2 or later on the 22 line, or 24.15 or later. The commands are the same on Windows, macOS and Linux.

```sh
git clone https://github.com/bennnliu/Quantillion.git
cd Quantillion
npm ci
npm run build
npm start
```

Then open <http://localhost:8080>. Set the `PORT` environment variable to use another port. Games are held in memory and are lost when the server stops.

For development, `npm run dev` runs the server with reload and Vite at <http://localhost:5173>.

## Test

```sh
npm run typecheck
npm run lint
npm test
npm run content:check
```

The browser tests play the built game, so build first and install Chromium once:

```sh
npx playwright install chromium
npm run build
npm run standalone
npm run e2e
npm run standalone:verify
```

On a fresh Linux machine, use `npx playwright install --with-deps chromium`.

| Command                | What it does                                                                                       |
| ---------------------- | -------------------------------------------------------------------------------------------------- |
| `npm run standalone`   | Builds the whole game, answers included, as one HTML file: `apps/standalone/dist/quantillion.html` |
| `npm run check:leak`   | Fails if answers have reached the web build                                                        |
| `npm run synth`        | Generates the AWS template without contacting AWS                                                  |
| `npm run readme:shots` | Retakes the pictures above from the current build                                                  |

## Add or edit a prompt

Each prompt is a JSON file in `packages/content/prompts/`. After editing one:

```sh
npm run content:check -- currency
npm run content:try -- currency "yen" "yne"
```

A new prompt also needs an entry in `packages/content/src/plan.ts`, test answers and a new schedule. [docs/CONTENT.md](docs/CONTENT.md) has the full steps and the rules for tiers.

## Deploy to AWS

The stack in `infra/` puts CloudFront in front of S3 for the page and API Gateway, Lambda and DynamoDB for the game. **It has not yet been deployed to a real AWS account.** It is synthesised and covered by tests, so treat a first deployment as its first real test. [docs/AWS.md](docs/AWS.md) goes from a new account to a custom domain, automatic deploys, alarms, cost and teardown.

## Layout

| Path               | What it holds                                                |
| ------------------ | ------------------------------------------------------------ |
| `packages/shared`  | Types, API schemas, tiers, ranks, the New York calendar      |
| `packages/engine`  | Answer matching and the run state machine, as pure functions |
| `packages/content` | The question bank, its validator and the daily schedule      |
| `apps/api`         | The game server (Hono), with in-memory and DynamoDB storage  |
| `apps/web`         | The game client (React, hand-built SVG and canvas)           |
| `apps/standalone`  | The single-file build                                        |
| `infra`            | The AWS stack (CDK)                                          |
| `e2e`              | Browser tests (Playwright)                                   |

## Documentation

- [docs/AWS.md](docs/AWS.md): hosting, cost and operations
- [docs/CONTENT.md](docs/CONTENT.md): the prompt bank and answer matching
- [docs/ART.md](docs/ART.md): how the skyline is drawn

## Licences

No licence has been chosen for this project yet. The licences of the software and fonts the page is built from are written to `third-party-licenses.txt` beside it by `npm run build`.

## Credits

Hosted by [snipertechnologies.com](https://snipertechnologies.com)
