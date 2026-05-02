export { diceTool } from "./dice.ts";
export { moveTool } from "./movement.ts";
export { hpTool } from "./hp.ts";
export { combatTool } from "./combat.ts";
export { inventoryTool } from "./inventory.ts";

import { diceTool } from "./dice.ts";
import { moveTool } from "./movement.ts";
import { hpTool } from "./hp.ts";
import { combatTool } from "./combat.ts";
import { inventoryTool } from "./inventory.ts";

export const allTools = [diceTool, moveTool, hpTool, combatTool, inventoryTool];
