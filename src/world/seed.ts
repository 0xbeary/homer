/**
 * Idempotent world seed.
 * Run with: pnpm seed
 * Creates schema, inserts rooms/creatures/player, writes room .md prose files.
 */
import dotenv from "dotenv";
dotenv.config();
import { readFileSync } from "fs";
import { writeFile, mkdir } from "fs/promises";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { pool } from "../db/client.ts";
import { upsertRoom } from "../db/queries/rooms.ts";
import { upsertCreature } from "../db/queries/creatures.ts";
import { upsertPlayer } from "../db/queries/players.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const schemaPath = join(__dirname, "../db/schema.sql");

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------
async function applySchema() {
  const sql = readFileSync(schemaPath, "utf-8");
  await pool.query(sql);
  console.log("✓ schema applied");
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------
const rooms = [
  {
    id: "entrance-hall",
    name: "Entrance Hall",
    exits: { north: "corridor" },
  },
  {
    id: "corridor",
    name: "Corridor",
    exits: { south: "entrance-hall", north: "treasure-room", east: "boss-chamber" },
  },
  {
    id: "treasure-room",
    name: "Treasure Room",
    exits: { south: "corridor" },
  },
  {
    id: "boss-chamber",
    name: "Boss Chamber",
    exits: { west: "corridor" },
  },
] as const;

const roomProse: Record<string, string> = {
  "entrance-hall": `Damp stone walls press in around you. Torchlight flickers across iron sconces,
casting long shadows over a heavy oak door to the north. The air carries the
faint smell of earth and old blood. Somewhere deeper in the dungeon, water drips
in slow, rhythmic echoes.`,

  corridor: `A narrow passage stretches before you, the ceiling low enough to graze a tall
man's head. Crude etchings of fanged creatures line the walls. To the north the
passage opens wider; to the east a reddish glow bleeds under a thick iron door.
Something shuffles in the darkness ahead.`,

  "treasure-room": `The passage opens into a vaulted chamber. Rotting wooden chests are stacked
against the far wall, most long since looted, their lids hanging open like slack
jaws. A single intact chest sits in the centre, bound in tarnished copper. Faded
frescoes depict a forgotten king's glory — and his fall.`,

  "boss-chamber": `Heat rolls out from this chamber in visible waves. The floor is scarred black
where fires once burned. Massive iron chains hang from the ceiling, and at the
centre, hunched beneath them, a troll the size of a cart horse turns its milky
eyes toward you. It exhales slowly, a sound like grinding stone.`,
};

// ---------------------------------------------------------------------------
// Creatures
// ---------------------------------------------------------------------------
const creatures = [
  {
    id: "goblin",
    name: "Goblin",
    hp: 7,
    max_hp: 7,
    ac: 13,
    damage_dice: "1d6",
    room_id: "corridor",
    alive: true,
    loot: [{ name: "rusty dagger", quantity: 1 }, { name: "copper coins", quantity: 3 }],
  },
  {
    id: "troll",
    name: "Cave Troll",
    hp: 42,
    max_hp: 42,
    ac: 15,
    damage_dice: "2d6+4",
    room_id: "boss-chamber",
    alive: true,
    loot: [{ name: "iron key", quantity: 1 }, { name: "gold coins", quantity: 20 }],
  },
] as const;

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------
const player = {
  id: "player",
  name: "Aldric",
  class: "Fighter",
  hp: 20,
  max_hp: 20,
  stats: { str: 16, dex: 12, con: 14, int: 10, wis: 12, cha: 8 },
  inventory: [],
  location_room_id: "entrance-hall",
  xp: 0,
};

// ---------------------------------------------------------------------------
// Write room prose .md files
// ---------------------------------------------------------------------------
async function writeRoomFiles() {
  const roomsDir = join(__dirname, "rooms");
  await mkdir(roomsDir, { recursive: true });
  for (const [id, prose] of Object.entries(roomProse)) {
    await writeFile(join(roomsDir, `${id}.md`), prose + "\n", "utf-8");
  }
  console.log("✓ room .md files written");
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function seed() {
  await applySchema();

  for (const room of rooms) await upsertRoom(room);
  console.log(`✓ ${rooms.length} rooms seeded`);

  for (const creature of creatures) await upsertCreature({ ...creature, loot: [...creature.loot] });
  console.log(`✓ ${creatures.length} creatures seeded`);

  await upsertPlayer(player);
  console.log("✓ player seeded");

  await writeRoomFiles();

  await pool.end();
  console.log("✓ seed complete");
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
