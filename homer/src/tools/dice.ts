import { tool } from "@langchain/core/tools";
import { z } from "zod";

/** Roll NdX+MOD and return the total plus a human-readable expression.
 *  preRolledValues: if provided, d20 rolls consume from the front of the queue
 *  instead of using Math.random, so the player's client-side roll is used. */
export function makeDiceTool(preRolledValues: number[] = []) {
  return tool(
    async ({ dice }) => {
      const match = dice.match(/^(\d+)d(\d+)([+-]\d+)?$/i);
      if (!match) return `Invalid dice expression: ${dice}`;

      const count = parseInt(match[1], 10);
      const sides = parseInt(match[2], 10);
      const mod = match[3] ? parseInt(match[3], 10) : 0;

      const rolls: number[] = [];
      for (let i = 0; i < count; i++) {
        // Use a pre-rolled value if this is a single d20 roll and one is queued
        if (sides === 20 && count === 1 && preRolledValues.length > 0) {
          rolls.push(preRolledValues.shift()!);
        } else {
          rolls.push(Math.floor(Math.random() * sides) + 1);
        }
      }
      const sum = rolls.reduce((a, b) => a + b, 0) + mod;
      const expr = mod !== 0 ? `[${rolls.join("+")}]${mod > 0 ? "+" : ""}${mod}` : `[${rolls.join("+")}]`;
      return `${dice}: ${expr} = ${sum}`;
    },
    {
      name: "roll_dice",
      description: "Roll dice using standard notation (e.g. '2d6+4', '1d20', '3d8-1'). Returns the total and breakdown.",
      schema: z.object({
        dice: z.string().describe("Dice expression, e.g. '2d6+4'"),
      }),
    }
  );
}

/** Default export for backward-compat (no pre-rolled values). */
export const diceTool = makeDiceTool();
