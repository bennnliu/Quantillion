# Quantillion

A trading and quant trivia game for the browser. Seven prompts, 25 seconds each, one accepted answer per prompt. The rarer your answer, the more **basis points of alpha** it earns and the taller the tower it builds. Seven towers make a skyline that is also your price chart.

> **Status:** in active development.

## How it plays

1. Each round asks for one broad thing: "Name a currency", "Name a chart pattern".
2. Type an answer and press Enter. Wrong or unlisted answers cost only time.
3. The first accepted answer locks in and is scored by how crowded it is, from Consensus (10 bps) to Fat Tail (100 bps).
4. Everyone gets the same sheet each day. It resets at midnight, New York time.

## Layout

| Path | What it holds |
|---|---|
| `packages/shared` | Types, API schemas, tiers, ranks, New York calendar |
| `packages/engine` | Answer matching and the run state machine, as pure functions |
| `packages/content` | The question bank, its validator and the daily schedule |
| `apps/api` | The game server (Hono), with in-memory and DynamoDB storage |
| `apps/web` | The game client (React, hand-built SVG and canvas) |
| `infra` | The AWS stack (CDK) |

## Run it locally

Needs Node 22.

```sh
npm ci
npm run build
npm start
```
