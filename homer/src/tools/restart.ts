import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { pool } from "../db/client.ts";

/**
 * Resets the world to seed defaults: revives the player at full HP at the
 * entrance hall with empty inventory, and respawns all creatures.
 *
 * The agent should call this tool when the player explicitly asks to restart,
 * respawn, give up, start over, etc. — or when the player has died and asks
 * to continue.
 */
export const restartTool = tool(
  async ({ player_id }) => {
    // The adjacency trigger on players.location_room_id rejects non-adjacent
    // moves; disable triggers for this reset transaction only.
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL session_replication_role = replica");
      await client.query(
        `UPDATE players
            SET hp = max_hp,
                location_room_id = 'entrance-hall',
                inventory = '[]'::jsonb
          WHERE id = $1`,
        [player_id],
      );
      // `alive` is a generated column (hp > 0); resetting hp respawns creatures.
      await client.query(`UPDATE creatures SET hp = max_hp`);
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }

    return `World reset. ${player_id} is revived at the entrance-hall with full HP and empty inventory. All creatures respawned.`;
  },
  {
    name: "restart_game",
    description:
      "Reset the world to its starting state. Revives the player at full HP at the entrance hall, clears their inventory, and respawns all creatures. Call this when the player explicitly asks to restart, respawn, start over, give up, or continue after dying.",
    schema: z.object({
      player_id: z.string().describe("ID of the player to revive (usually 'player')."),
    }),
  },
);
