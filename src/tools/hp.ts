import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { getPlayer, updatePlayerHp } from "../db/queries/players.ts";
import { getCreature, updateCreatureHp } from "../db/queries/creatures.ts";

export const hpTool = tool(
  async ({ target_type, target_id, delta }) => {
    if (target_type === "player") {
      const player = await getPlayer(target_id);
      if (!player) return `Player "${target_id}" not found.`;

      const newHp = Math.max(0, Math.min(player.max_hp, player.hp + delta));
      try {
        await updatePlayerHp(target_id, newHp);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        return `HP update rejected: ${msg}`;
      }

      const status = newHp === 0 ? " — UNCONSCIOUS" : newHp === player.max_hp ? " — FULL HP" : "";
      return `${player.name} HP: ${player.hp} → ${newHp}/${player.max_hp}${status}`;
    }

    if (target_type === "creature") {
      const creature = await getCreature(target_id);
      if (!creature) return `Creature "${target_id}" not found.`;
      if (!creature.alive) return `${creature.name} is already dead.`;

      const newHp = Math.max(0, Math.min(creature.max_hp, creature.hp + delta));
      try {
        await updateCreatureHp(target_id, newHp);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        return `HP update rejected: ${msg}`;
      }

      const status = newHp === 0 ? ` — ${creature.name} DIES` : "";
      return `${creature.name} HP: ${creature.hp} → ${newHp}/${creature.max_hp}${status}`;
    }

    return `Unknown target_type: ${target_type}`;
  },
  {
    name: "adjust_hp",
    description: "Increase or decrease HP for a player or creature. Use negative delta for damage, positive for healing.",
    schema: z.object({
      target_type: z.enum(["player", "creature"]),
      target_id: z.string().describe("The ID of the player or creature"),
      delta: z.number().int().describe("HP change: negative = damage, positive = heal"),
    }),
  }
);
