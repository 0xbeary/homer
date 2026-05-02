import { pool } from "../client.ts";

export interface Room {
  id: string;
  name: string;
  exits: Record<string, string>;
}

export async function getRoom(id: string): Promise<Room | null> {
  const res = await pool.query<Room>(
    "SELECT id, name, exits FROM world_rooms WHERE id = $1",
    [id]
  );
  return res.rows[0] ?? null;
}

export async function getAllRooms(): Promise<Room[]> {
  const res = await pool.query<Room>("SELECT id, name, exits FROM world_rooms");
  return res.rows;
}

export async function upsertRoom(room: Room): Promise<void> {
  await pool.query(
    `INSERT INTO world_rooms (id, name, exits)
     VALUES ($1, $2, $3)
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, exits = EXCLUDED.exits`,
    [room.id, room.name, JSON.stringify(room.exits)]
  );
}
