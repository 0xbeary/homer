# Sprint 1 — Frontend Scaffold

## Goal
Get the right foundation in place. Homer responds in a browser instead of the terminal.
Everything else (voice, dice animations, video, multiplayer) is future sprints — but this
scaffold supports all of it without needing to be rearchitected.

## Stack

| Layer | Technology | Notes |
|---|---|---|
| Framework | Next.js 15 (App Router) | API routes proxy to Homer; keeps keys server-side |
| Game engine | Phaser 3 (latest) | SSR-disabled via dynamic import |
| Language | TypeScript 5 | Strict mode |
| Styling | Tailwind CSS | UI chrome outside the canvas |

## Starting point

Use `github.com/phaserjs/template-nextjs` as the base.  
Key updates needed from the template:
- Bump to Next.js 15, Phaser 3.90+, TypeScript 5
- Switch to App Router (`app/` dir)
- Replace the example scene with a single GameScene

## Architecture

```
Browser
  └── Next.js App
        ├── /app/page.tsx          — game shell (no SSR)
        │     └── <GameCanvas />   — dynamic import, ssr:false
        │           └── Phaser.Game
        │                 └── GameScene  — text log + player input
        │
        └── /app/api/
              └── turn/route.ts    — POST { playerId, input }
                                     → invokes Homer agent
                                     → returns { narrative, stateSnapshot }

homer/ (existing — reused as library, unchanged)
```

## Sprint 1 tasks

- [ ] Init `frontend/` from updated phaserjs/template-nextjs
- [ ] Single GameScene: scrolling narrative log + text input
- [ ] `POST /api/turn` route — calls `createDM()`, returns narrative + state
- [ ] Wire: submit input → call turn API → display Homer's response in scene
- [ ] Basic HP/room status displayed in scene

## Out of scope (future sprints)

- Voice narration (ElevenLabs)
- Animated dice rolls
- Room background video / illustrations
- Creature sprites and combat animations
- Inventory UI
- Mobile layout
- Multiplayer

## Future-proofing notes

The architecture above intentionally leaves room for:
- `tts/route.ts` — add ElevenLabs proxy without touching anything else
- Additional Phaser scenes (DiceScene, RoomScene) — GameScene stays as the UI layer
- Zustand store — drop in when state gets complex enough to warrant it
