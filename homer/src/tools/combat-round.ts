import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { createCombatGraph, combatGraph as defaultCombatGraph } from "../agent/combat-graph.ts";

/**
 * Run a complete combat round through the LangGraph subgraph:
 *   playerAttack → (creature alive?) → enemyAttack → END
 *
 * If `preRolledD20s` is provided, the player's d20 attack roll consumes
 * from the front of that queue instead of using Math.random — so the value
 * the player rolled in the UI is the one used for resolution.
 */
export function makeCombatRoundTool(preRolledD20s: number[] = []) {
  const graph = preRolledD20s.length > 0 ? createCombatGraph(preRolledD20s) : defaultCombatGraph;

  return tool(
    async ({ player_id, creature_id, player_weapon }) => {
      const final = await graph.invoke({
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
}

/** Default (no pre-rolled values) — used when no player roll is queued. */
export const combatTool = makeCombatRoundTool();
