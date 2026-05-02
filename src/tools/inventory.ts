import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { getPlayer, updatePlayerInventory } from "../db/queries/players.ts";
import { getCreature } from "../db/queries/creatures.ts";
import type { InventoryItem } from "../db/queries/players.ts";

export const inventoryTool = tool(
  async ({ player_id, action, item_name, quantity, source_creature_id }) => {
    const player = await getPlayer(player_id);
    if (!player) return `Player "${player_id}" not found.`;

    const inv: InventoryItem[] = [...player.inventory];

    if (action === "add") {
      const existing = inv.find((i) => i.name === item_name);
      if (existing) {
        existing.quantity += quantity ?? 1;
      } else {
        inv.push({ name: item_name!, quantity: quantity ?? 1 });
      }
      await updatePlayerInventory(player_id, inv);
      return `Added ${quantity ?? 1}x ${item_name} to ${player.name}'s inventory.`;
    }

    if (action === "remove") {
      const idx = inv.findIndex((i) => i.name === item_name);
      if (idx === -1) return `${player.name} does not have "${item_name}".`;

      const qty = quantity ?? inv[idx].quantity;
      inv[idx].quantity -= qty;
      if (inv[idx].quantity <= 0) inv.splice(idx, 1);
      await updatePlayerInventory(player_id, inv);
      return `Removed ${qty}x ${item_name} from ${player.name}'s inventory.`;
    }

    if (action === "loot") {
      if (!source_creature_id) return "source_creature_id is required for loot action.";
      const creature = await getCreature(source_creature_id);
      if (!creature) return `Creature "${source_creature_id}" not found.`;
      if (creature.alive) return `Cannot loot ${creature.name} — still alive.`;
      if (creature.loot.length === 0) return `${creature.name} has no loot.`;

      for (const lootItem of creature.loot) {
        const existing = inv.find((i) => i.name === lootItem.name);
        if (existing) {
          existing.quantity += lootItem.quantity;
        } else {
          inv.push({ ...lootItem });
        }
      }
      await updatePlayerInventory(player_id, inv);
      const items = creature.loot.map((l) => `${l.quantity}x ${l.name}`).join(", ");
      return `${player.name} loots ${creature.name}: ${items}.`;
    }

    if (action === "view") {
      if (inv.length === 0) return `${player.name}'s inventory is empty.`;
      const list = inv.map((i) => `${i.quantity}x ${i.name}`).join(", ");
      return `${player.name}'s inventory: ${list}`;
    }

    return `Unknown action: ${action}`;
  },
  {
    name: "manage_inventory",
    description: "Add/remove items from the player's inventory, loot a dead creature, or view current inventory.",
    schema: z.object({
      player_id: z.string(),
      action: z.enum(["add", "remove", "loot", "view"]),
      item_name: z.string().optional().describe("Required for add/remove"),
      quantity: z.number().int().positive().optional().describe("Defaults to 1 for add/remove"),
      source_creature_id: z.string().optional().describe("Required for loot — ID of the dead creature"),
    }),
  }
);
