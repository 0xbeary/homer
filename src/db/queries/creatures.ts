import { pool } from "../client.ts";

export interface InventoryItem {
  name: string;
  quantity: number;
}

export interface Creature {
  id: string;
  name: string;
  hp: number;
  max_hp: number;
  ac: number;
  damage_dice: string;
  room_id: string;
  alive: boolean;
  loot: InventoryItem[];
}

export async function getCreature(id: string): Promise<Creature | null> {
  const res = await pool.query<Creature>(
    "SELECT id, name, hp, max_hp, ac, damage_dice, room_id, alive, loot FROM creatures WHERE id = $1",
    [id]
  );
  return res.rows[0] ?? null;
}

export async function getCreaturesInRoom(roomId: string): Promise<Creature[]> {
  const res = await pool.query<Creature>(
    "SELECT id, name, hp, max_hp, ac, damage_dice, room_id, alive, loot FROM creatures WHERE room_id = $1",
    [roomId]
  );
  return res.rows;
}

export async function upsertCreature(c: Creature): Promise<void> {
  await pool.query(
    `INSERT INTO creatures (id, name, hp, max_hp, ac, damage_dice, room_id, loot)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, hp = EXCLUDED.hp, max_hp = EXCLUDED.max_hp,
       ac = EXCLUDED.ac, damage_dice = EXCLUDED.damage_dice,
       room_id = EXCLUDED.room_id, loot = EXCLUDED.loot`,
    [c.id, c.name, c.hp, c.max_hp, c.ac, c.damage_dice,
     c.room_id, JSON.stringify(c.loot)]
  );
}

export async function updateCreatureHp(id: string, hp: number): Promise<void> {
  await pool.query(
    "UPDATE creatures SET hp = $1 WHERE id = $2",
    [hp, id]
  );
}
