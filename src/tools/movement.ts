import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { getPlayer, updatePlayerLocation } from "../db/queries/players.ts";
import { getRoom } from "../db/queries/rooms.ts";

export const moveTool = tool(
  async ({ player_id, direction }) => {
    const player = await getPlayer(player_id);
    if (!player) return `Player "${player_id}" not found.`;

    const room = await getRoom(player.location_room_id);
    if (!room) return `Current room "${player.location_room_id}" not found.`;

    const targetRoomId = room.exits[direction.toLowerCase()];
    if (!targetRoomId) {
      const available = Object.keys(room.exits).join(", ") || "none";
      return `No exit to the ${direction} from ${room.name}. Available exits: ${available}.`;
    }

    try {
      await updatePlayerLocation(player_id, targetRoomId);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return `Move rejected: ${msg}`;
    }

    const newRoom = await getRoom(targetRoomId);
    return `${player.name} moves ${direction} and enters ${newRoom?.name ?? targetRoomId}.`;
  },
  {
    name: "move_player",
    description: "Move the player in a compass direction (north/south/east/west). Only adjacent rooms are valid.",
    schema: z.object({
      player_id: z.string().describe("The player's ID"),
      direction: z.string().describe("Compass direction: north, south, east, west"),
    }),
  }
);
