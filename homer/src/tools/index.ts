export { makeDiceTool, diceTool } from "./dice.ts";
export { moveTool } from "./movement.ts";
export { hpTool } from "./hp.ts";
export { combatTool } from "./combat.ts";
export { inventoryTool } from "./inventory.ts";
export { restartTool } from "./restart.ts";
export { combatTool as combatRoundTool, makeCombatRoundTool } from "./combat-round.ts";

import { makeDiceTool } from "./dice.ts";
import { moveTool } from "./movement.ts";
import { hpTool } from "./hp.ts";
import { combatTool } from "./combat.ts";
import { inventoryTool } from "./inventory.ts";
import { restartTool } from "./restart.ts";
import { makeCombatRoundTool } from "./combat-round.ts";

/** Build the tool list, optionally injecting pre-rolled d20 values from the player. */
export function makeAllTools(preRolledD20s: number[] = []) {
  return [
    makeDiceTool(preRolledD20s),
    moveTool,
    hpTool,
    combatTool,
    inventoryTool,
    restartTool,
    makeCombatRoundTool(preRolledD20s),
  ];
}

export const allTools = makeAllTools();
