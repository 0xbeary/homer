# Homer — LLM D&D Game

An LLM-driven D&D-style game powered by **LangChain Deep Agents** (TypeScript). A `createDeepAgent` Dungeon Master narrates the world, calls game tools to resolve mechanics, and never mutates state directly.

---

## Stack

| Layer | Choice | Why |
|-------|--------|-----|
| Runtime | Node.js + TypeScript | User preference |
| Agent framework | `deepagents` (LangChain) | Built-in planning, filesystem tools, subagent spawning |
| LLM | Anthropic `claude-sonnet-4-6` | Best narration quality + tool-calling reliability |
| Structured state | PostgreSQL (devcontainer) | DB-level constraints + triggers enforce invariants |
| Narrative content | `.md` files (`world/rooms/`) | DM reads prose via built-in `read_file` tool |
| Interface | Terminal CLI (readline) | Fastest loop to validate gameplay |

Connection: `postgresql://postgres:postgres@db:5432/postgres`

---

## Architecture

### Core invariant
> **The LLM never writes state directly.** All mutable state (HP, location, inventory) lives in PostgreSQL. Custom tools are the only entry point for mutations — and Postgres constraints/triggers enforce rules even if a tool has a bug.

### State boundary

| Data | Storage | Who reads | Who writes |
|------|---------|-----------|------------|
| Room narrative | `world/rooms/{id}.md` (prose only) | DM via built-in `read_file` | `seed.ts` only |
| Room structure (exits, id, name) | `world_rooms` table | DB query helpers | `seed.ts` only |
| Player state | `players` table | DB query helpers + `context.ts` | custom tools only |
| Creature state | `creatures` table | DB query helpers | custom tools only |
| Session history | in-memory (6-turn sliding window) | `loop.ts` | `loop.ts` |

---

## Project Structure

```
homer/
├── package.json
├── tsconfig.json
├── .env.example                    # ANTHROPIC_API_KEY, DATABASE_URL
└── src/
    ├── index.ts                    # entry: run seed if needed → greet → start loop
    ├── agent/
    │   ├── prompt.ts               # DM system prompt
    │   └── dm.ts                   # createDeepAgent(...)
    ├── db/
    │   ├── client.ts               # pg Pool singleton
    │   ├── schema.sql              # DDL: tables, constraints, triggers
    │   └── queries/
    │       ├── players.ts          # getPlayer, updateLocation, updateHp, updateInventory
    │       ├── rooms.ts            # getRoom, getRoomExits, getCreaturesInRoom
    │       └── creatures.ts        # getCreature, updateHp
    ├── tools/
    │   ├── dice.ts                 # roll_dice (pure, no IO)
    │   ├── movement.ts             # move_player (validates exits via DB)
    │   ├── hp.ts                   # modify_hp (UPDATE players/creatures; DB enforces bounds)
    │   ├── combat.ts               # resolve_attack (roll_dice + AC check + modify_hp)
    │   ├── inventory.ts            # check_inventory, add_item, remove_item
    │   └── index.ts                # export allTools: StructuredTool[]
    ├── game/
    │   ├── context.ts              # reads DB → compact context string
    │   └── loop.ts                 # readline → agent.stream → print → history
    └── world/
        ├── seed.ts                 # idempotent SQL inserts + writes .md files
        └── rooms/                  # prose only — no frontmatter
            ├── entrance-hall.md
            ├── corridor.md
            ├── treasure-room.md
            └── boss-chamber.md
```

---

## Database Schema (`src/db/schema.sql`)

```sql
CREATE TABLE world_rooms (
  id   TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  exits JSONB NOT NULL DEFAULT '{}'  -- { "north": "corridor", "east": "boss-chamber" }
);

CREATE TABLE players (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  class            TEXT NOT NULL,
  hp               INT  NOT NULL CHECK (hp >= 0),
  max_hp           INT  NOT NULL CHECK (max_hp > 0),
  stats            JSONB NOT NULL DEFAULT '{}',
  inventory        JSONB NOT NULL DEFAULT '[]',
  location_room_id TEXT NOT NULL REFERENCES world_rooms(id),
  xp               INT  NOT NULL DEFAULT 0 CHECK (xp >= 0),
  CONSTRAINT hp_lte_max CHECK (hp <= max_hp)
);

CREATE TABLE creatures (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  hp          INT  NOT NULL CHECK (hp >= 0),
  max_hp      INT  NOT NULL CHECK (max_hp > 0),
  ac          INT  NOT NULL,
  damage_dice TEXT NOT NULL,
  room_id     TEXT NOT NULL REFERENCES world_rooms(id),
  alive       BOOLEAN GENERATED ALWAYS AS (hp > 0) STORED,
  loot        JSONB NOT NULL DEFAULT '[]',
  CONSTRAINT creature_hp_lte_max CHECK (hp <= max_hp)
);
```

### Trigger: enforce valid location on move
```sql
CREATE OR REPLACE FUNCTION enforce_valid_move()
RETURNS TRIGGER AS $$
DECLARE
  current_exits JSONB;
BEGIN
  IF NEW.location_room_id = OLD.location_room_id THEN
    RETURN NEW;
  END IF;
  SELECT exits INTO current_exits FROM world_rooms WHERE id = OLD.location_room_id;
  IF NOT (current_exits @> jsonb_build_object('placeholder', NEW.location_room_id)
      OR current_exits::text LIKE '%' || NEW.location_room_id || '%') THEN
    RAISE EXCEPTION 'Room % is not adjacent to %', NEW.location_room_id, OLD.location_room_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER check_valid_move
BEFORE UPDATE OF location_room_id ON players
FOR EACH ROW EXECUTE FUNCTION enforce_valid_move();
```

### Key constraints summary

| Rule | Mechanism |
|------|-----------|
| `hp >= 0` | `CHECK` on both tables |
| `hp <= max_hp` | `CHECK` constraint |
| `alive` always reflects `hp > 0` | `GENERATED ALWAYS AS` column — cannot be set manually |
| Player location must be adjacent room | `BEFORE UPDATE` trigger on `players` |
| Referential integrity (location, room_id) | `REFERENCES world_rooms(id)` foreign keys |

---

## Room Narrative Files (`world/rooms/{id}.md`)

Prose only — no frontmatter. Exits and creature lists live in the DB.

```md
Damp stone walls press in around you. Torchlight flickers across iron sconces,
casting long shadows over a heavy oak door to the north. The air smells of earth
and old blood.
```

The DM reads these via the built-in `read_file` tool. The system prompt tells it files are at `world/rooms/{room_id}.md`.

---

## Custom Tools (5)

All use `tool(fn, { name, description, schema: z.object({}) })` from `langchain`.

### `roll_dice`
```
Input:  { sides: number, count: number }
Output: { rolls: number[], total: number }
Pure. No IO.
```

### `move_player`
```
Input:  { direction: "north" | "south" | "east" | "west" }
Output: { success: boolean, new_location: string, message: string }
Reads player's current room exits from DB → validates direction exists →
UPDATE players SET location_room_id = ? (DB trigger enforces adjacency)
```

### `modify_hp`
```
Input:  { target_id: string, target_type: "player" | "creature", delta: number }
Output: { new_hp: number, alive: boolean }
UPDATE players/creatures SET hp = GREATEST(0, LEAST(max_hp, hp + delta))
DB CHECK constraints reject any value outside [0, max_hp].
delta negative = damage, positive = healing.
```

### `resolve_attack`
```
Input:  { attacker_id: string, attacker_type: "player" | "creature",
          defender_id: string, defender_type: "player" | "creature" }
Output: { hit: boolean, roll: number, damage: number, defender_hp: number, defender_alive: boolean }
Internally: roll_dice(20,1) → compare vs defender AC (read from DB) →
if hit: roll damage dice → call modify_hp → return result.
LLM never does the math.
```

### `inventory` (3 sub-tools)
```
check_inventory({ player_id })           → Item[]
add_item({ player_id, item, quantity })  → Item[]
remove_item({ player_id, item })         → Item[] | error
All UPDATE players SET inventory = ... using DB query helpers.
```

---

## DM Agent (`src/agent/dm.ts`)

```ts
import { createDeepAgent } from "deepagents";
import { allTools } from "../tools/index.js";
import { systemPrompt } from "./prompt.js";

export const dmAgent = createDeepAgent({
  model: "anthropic:claude-sonnet-4-6",
  tools: allTools,
  systemPrompt,
  // LLM may read room prose files; all state mutations go through tools
  permissions: [
    { operations: ["read"], paths: ["world/rooms/**"], mode: "allow" },
    { operations: ["write"], paths: ["world/**"], mode: "deny" },
  ],
});
```

### System Prompt sections (`src/agent/prompt.ts`)
1. **Persona** — DM of a dark fantasy dungeon
2. **Rules** — D&D 5e core (ability checks, AC, HP, death at 0)
3. **Tool usage** — when to call each tool; never guess dice outcomes
4. **File conventions** — room prose files at `world/rooms/{room_id}.md`; read them when describing a location
5. **Narration style** — vivid but concise (2-4 sentences); prioritise player agency
6. **Forbidden** — never invent HP values; never fabricate rolls; always use tools for mechanics

---

## Game Loop

```
index.ts
  → connect DB pool
  → check if players table has a row; if not, run seed.ts
  → print welcome banner
  → startLoop()

loop.ts  startLoop()
  history: BaseMessage[] = []   // max 12 (6 turns)
  readline prompt "> "
  on input:
    context = buildContext()    // reads DB: "Player: Aldric (Fighter) | HP: 20/20 | Location: entrance-hall"
    userMsg = `${input}\n\n[Context]\n${context}`
    history.push(HumanMessage(userMsg))
    stream = dmAgent.stream({ messages: history })
    for await chunk → process.stdout.write(chunk)
    history.push(AIMessage(fullResponse))
    trim history to last 12 messages
```

---

## Implementation Phases

### Phase 1 — Scaffold
- `package.json`: `deepagents`, `langchain`, `@langchain/core`, `@langchain/anthropic`, `zod`, `pg`, `tsx`, `typescript`, `@types/node`, `@types/pg`
- `tsconfig.json`: `moduleResolution: bundler`, `target: ES2022`, `strict: true`
- `.env.example`: `ANTHROPIC_API_KEY=` and `DATABASE_URL=postgresql://postgres:postgres@db:5432/postgres`

### Phase 2 — DB Schema + Seed
- `src/db/schema.sql` — tables, CHECK constraints, GENERATED column, location trigger
- `src/db/client.ts` — `new Pool({ connectionString: process.env.DATABASE_URL })`
- `src/db/queries/` — typed helpers for players, rooms, creatures
- `src/world/seed.ts` — `CREATE TABLE IF NOT EXISTS` + `INSERT ... ON CONFLICT DO NOTHING` + write 4 `.md` files
- Room graph:
  ```
  [entrance-hall] --north--> [corridor] --north--> [treasure-room]
                                  └--east--> [boss-chamber]
  ```
- Goblin: HP 7, AC 13, 1d6 — in corridor
- Troll: HP 42, AC 15, 2d6+4 — in boss-chamber

### Phase 3 — Tools
- Implement all 5 tools; each uses `src/db/queries/` helpers
- `src/tools/index.ts` exports `allTools`

### Phase 4 — DM Agent
- Write system prompt
- Wire `createDeepAgent` with tools + permissions

### Phase 5 — Game Loop & CLI
- `context.ts` → `loop.ts` → `index.ts`

### Phase 6 — Verification
1. `npx tsx src/world/seed.ts` — schema created, rows inserted, `.md` files written
2. `npx tsx src/index.ts` — prompt appears
3. `look around` → DM reads `entrance-hall.md`, narrates the room
4. `go north` → `move_player` fires, DB trigger validates adjacency, `location_room_id` = `corridor`
5. `attack the goblin` → `resolve_attack` fires, goblin `hp` decreases in DB
6. `check my inventory` → `check_inventory` returns `[]`
7. Kill goblin → `alive` column auto-flips to `false`, loot added via `add_item`
8. `psql $DATABASE_URL -c "SELECT hp, alive FROM creatures WHERE id='goblin'"` — confirm values match narration
9. Try to move to a non-adjacent room via `psql` directly — DB trigger should reject it

---

## Key Dependencies

```json
{
  "dependencies": {
    "deepagents": "latest",
    "langchain": "latest",
    "@langchain/core": "latest",
    "@langchain/anthropic": "latest",
    "zod": "^3",
    "pg": "^8"
  },
  "devDependencies": {
    "typescript": "^5",
    "tsx": "^4",
    "@types/node": "^22",
    "@types/pg": "^8"
  }
}
```

---

## Deferred (post-MVP)

- **Save/load** — LangGraph checkpointer for persistent session history
- **Room triggers** — `triggers JSONB` column on `world_rooms`, evaluated on player entry
- **Subagents** — combat subagent for context isolation during long fights
- **Web UI** — Next.js + `useStream` (LangChain frontend)
- **Multiplayer** — WebSockets; schema already supports multiple players per room