# Homer's Adventure

An **adventure game template** built on **[LangChain](https://www.langchain.com/)
[Deep Agents](https://github.com/langchain-ai/deepagents)** — an LLM Dungeon
Master agent plus generative tools spin up a custom, fully-narrated text/visual
adventure with rooms, creatures, music, and intro art included.

Bring an idea, run the generators, and you have a playable dungeon with its
own soundtrack and illustrations in minutes. The DM is a LangChain agent that
calls game tools (dice, HP, movement, combat) to resolve every action — it
narrates, but never mutates state directly.

## What's in the box

| Piece | Path | Purpose |
|---|---|---|
| **Homer** — DM agent | `homer/` | LangChain Deep Agent that narrates turns, calls game tools, and never mutates state directly |
| **Game tools** | `homer/src/tools/` | `dice`, `hp`, `inventory`, `movement`, `combat`, `combat-round`, `restart` — the only way state changes |
| **World model** | `homer/src/world/` + Postgres | Rooms, creatures, players; adjacency and HP enforced by DB triggers |
| **Room prose** | `homer/src/world/rooms/*.md` | Hand- or LLM-written room descriptions the DM reads via filesystem tool |
| **Frontend** | `frontend/` | Next.js 15 + Phaser 3 shell — scrolling narrative log, voice narration, intro/defeat splash |
| **Generators** | `frontend/scripts/` | `generate-intro-images.mjs`, `generate-defeat-images.mjs`, `generate-music.mjs` — produce the art and soundtrack for your adventure |
| **Voice** | `frontend/src/app/api/tts/route.ts` | ElevenLabs narration for each turn |

## How a custom adventure gets generated

1. **Write your world** — drop room markdown into `homer/src/world/rooms/` and
   define the graph + creatures in `homer/src/world/seed.ts`.
2. **Generate the soundtrack** — `pnpm --filter frontend exec node scripts/generate-music.mjs`
   produces ambient tracks per area.
3. **Generate intro & defeat art** — `generate-intro-images.mjs` and
   `generate-defeat-images.mjs` create the splash imagery.
4. **Seed the DB** — `cd homer && pnpm seed`.
5. **Play** — `cd frontend && pnpm dev` and start adventuring; the DM reads
   your rooms, rolls dice, and narrates with voice over your generated music.

## Stack

- **Agent**: [LangChain Deep Agents](https://github.com/langchain-ai/deepagents) (TypeScript) with Anthropic Claude — `createDeepAgent` powers the DM, tool-calling, and planning loop
- **Frontend**: Next.js 15 (App Router), Phaser 3, TypeScript
- **DB**: Postgres (rooms, creatures, players, with adjacency/HP triggers)
- **Media**: OpenAI image gen, ElevenLabs TTS, generative music

## Setup

Required env (see `homer/.env.example` and `frontend/.env.example`):

- `ANTHROPIC_API_KEY` — DM agent
- `OPENAI_API_KEY` — image / asset generation
- `ELEVENLABS_API_KEY` — narration
- `DATABASE_URL` — Postgres

```bash
# install
pnpm install

# seed DB
cd homer && pnpm seed && cd ..

# run
cd frontend && pnpm dev
```

## Repo layout

```
homer/        DM agent, tools, world model, DB queries
frontend/     Next.js + Phaser game shell, asset generators, API routes
```
