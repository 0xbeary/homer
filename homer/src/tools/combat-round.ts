import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { combatGraph } from "../agent/combat-graph.ts";

/**
 * Run a complete combat round through the LangGraph subgraph:
 *   playerAttack → (creature alive?) → enemyAttack → END
 *
 * All dice are rolled inside the graph and emitted in the standard
 * "NdM[+K]: [rolls] = total" format so the frontend animates them.
 * State changes (HP) are persisted by the graph nodes.
 */
export const combatTool = tool(
  async ({ player_id, creature_id, player_weapon }) => {
    const final = await combatGraph.invoke({
      playerId: player_id,
      creatureId: creature_id,
      playerWeapon: player_weapon ?? "1d8",
    });

    const log = final.log.join("\n");
    return `${log}\n\n[combat round result: ${final.result}]`;
  },
  {
    name: "run_combat_round",
    description:
      "Run a full deterministic combat round: the player attacks the named creature, then if the creature survives it counter-attacks. Handles all d20 attack rolls, AC checks, damage rolls, crits/fumbles, and HP updates. Returns a log of every roll and event. Call this instead of manually orchestrating roll_dice + resolve_attack + adjust_hp for combat. After it returns, narrate the round vividly based on the log.",
    schema: z.object({
      player_id: z.string().describe("Player ID, usually 'player'."),
      creature_id: z.string().describe("Target creature ID — e.g. 'goblin' or 'troll'."),
      player_weapon: z
        .string()
        .optional()
        .describe("Player's weapon damage dice expression. Defaults to '1d8'."),
    }),
  },
);
