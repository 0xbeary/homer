import { pool } from "../client.ts";

export interface InventoryItem {
  name: string;
  quantity: number;
}

export interface PlayerStats {
  str: number;
  dex: number;
  con: number;
  int: number;
  wis: number;
  cha: number;
}

export interface Player {
  id: string;
  name: string;
  class: string;
  hp: number;
  max_hp: number;
  stats: PlayerStats;
  inventory: InventoryItem[];
  location_room_id: string;
  xp: number;
}

export async function getPlayer(id: string): Promise<Player | null> {
  const res = await pool.query<Player>(
    "SELECT id, name, class, hp, max_hp, stats, inventory, location_room_id, xp FROM players WHERE id = $1",
    [id]
  );
  return res.rows[0] ?? null;
}

export async function upsertPlayer(p: Player): Promise<void> {
  await pool.query(
    `INSERT INTO players (id, name, class, hp, max_hp, stats, inventory, location_room_id, xp)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, class = EXCLUDED.class,
       hp = EXCLUDED.hp, max_hp = EXCLUDED.max_hp,
       stats = EXCLUDED.stats, inventory = EXCLUDED.inventory,
       location_room_id = EXCLUDED.location_room_id, xp = EXCLUDED.xp`,
    [p.id, p.name, p.class, p.hp, p.max_hp,
     JSON.stringify(p.stats), JSON.stringify(p.inventory),
     p.location_room_id, p.xp]
  );
}

export async function updatePlayerLocation(id: string, roomId: string): Promise<void> {
  await pool.query(
    "UPDATE players SET location_room_id = $1 WHERE id = $2",
    [roomId, id]
  );
}

export async function updatePlayerHp(id: string, hp: number): Promise<void> {
  await pool.query(
    "UPDATE players SET hp = $1 WHERE id = $2",
    [hp, id]
  );
}

export async function updatePlayerInventory(id: string, inventory: InventoryItem[]): Promise<void> {
  await pool.query(
    "UPDATE players SET inventory = $1 WHERE id = $2",
    [JSON.stringify(inventory), id]
  );
}
