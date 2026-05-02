import { getPlayer } from "../db/queries/players.ts";
import { getRoom } from "../db/queries/rooms.ts";
import { getCreaturesInRoom } from "../db/queries/creatures.ts";

/** Snapshot of world state injected into every turn. */
export async function buildContext(playerId: string): Promise<string> {
  const player = await getPlayer(playerId);
  if (!player) throw new Error(`Player "${playerId}" not found in DB.`);

  const room = await getRoom(player.location_room_id);
  if (!room) throw new Error(`Room "${player.location_room_id}" not found in DB.`);

  const creatures = await getCreaturesInRoom(player.location_room_id);
  const living = creatures.filter((c) => c.alive);
  const dead = creatures.filter((c) => !c.alive);

  const inv =
    player.inventory.length === 0
      ? "empty"
      : player.inventory.map((i) => `${i.quantity}x ${i.name}`).join(", ");

  const exits = Object.keys(room.exits).join(", ") || "none";

  const creatureLines =
    living.length > 0
      ? living.map((c) => `  - ${c.name} (HP ${c.hp}/${c.max_hp}, AC ${c.ac})`).join("\n")
      : "  none";

  const deadLines =
    dead.length > 0 ? dead.map((c) => `  - ${c.name} (dead)`).join("\n") : "  none";

  return [
    `=== CURRENT STATE ===`,
    `Player: ${player.name} (${player.class})`,
    `  HP: ${player.hp}/${player.max_hp}  XP: ${player.xp}`,
    `  Inventory: ${inv}`,
    `Room: ${room.name} (${room.id})`,
    `  Exits: ${exits}`,
    `Living creatures here:`,
    creatureLines,
    `Dead creatures here:`,
    deadLines,
    `=====================`,
  ].join("\n");
}
