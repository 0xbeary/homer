import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { getPlayer } from "../db/queries/players.ts";
import { getCreature } from "../db/queries/creatures.ts";
import { getRoom } from "../db/queries/rooms.ts";

/** Resolve AC, check if attack hits, return result string. Does not modify HP — caller uses adjust_hp. */
export const combatTool = tool(
  async ({ attacker_type, attacker_id, defender_type, defender_id, attack_roll }) => {
    // Resolve defender AC
    let defenderName: string;
    let defenderAc: number;
    let defenderAlive: boolean;
    let defenderRoom: string;

    if (defender_type === "creature") {
      const creature = await getCreature(defender_id);
      if (!creature) return `Creature "${defender_id}" not found.`;
      defenderName = creature.name;
      defenderAc = creature.ac;
      defenderAlive = creature.alive;
      defenderRoom = creature.room_id;
    } else {
      const player = await getPlayer(defender_id);
      if (!player) return `Player "${defender_id}" not found.`;
      defenderName = player.name;
      // Players have no AC column — use 10 + dex modifier as baseline
      const dexMod = Math.floor(((player.stats?.dex ?? 10) - 10) / 2);
      defenderAc = 10 + dexMod;
      defenderAlive = player.hp > 0;
      defenderRoom = player.location_room_id;
    }

    if (!defenderAlive) return `${defenderName} is already dead.`;

    // Verify attacker and defender share a room
    let attackerRoom: string;
    if (attacker_type === "player") {
      const player = await getPlayer(attacker_id);
      if (!player) return `Player "${attacker_id}" not found.`;
      attackerRoom = player.location_room_id;
    } else {
      const creature = await getCreature(attacker_id);
      if (!creature) return `Creature "${attacker_id}" not found.`;
      if (!creature.alive) return `${creature.name} is already dead and cannot attack.`;
      attackerRoom = creature.room_id;
    }

    if (attackerRoom !== defenderRoom) {
      const ar = await getRoom(attackerRoom);
      const dr = await getRoom(defenderRoom);
      return `Attacker is in ${ar?.name ?? attackerRoom} but defender is in ${dr?.name ?? defenderRoom} — they must be in the same room to fight.`;
    }

    const isCrit = attack_roll === 20;
    const isFumble = attack_roll === 1;
    const hits = isCrit || (!isFumble && attack_roll >= defenderAc);

    if (isCrit) {
      return `Attack roll ${attack_roll} vs AC ${defenderAc} — CRITICAL HIT (natural 20)! Roll damage dice TWICE, sum both totals, then call adjust_hp.`;
    }
    if (isFumble) {
      return `Attack roll ${attack_roll} — CRITICAL MISS (natural 1). Attack automatically fails regardless of AC. Narrate a fumble for the attacker.`;
    }
    if (hits) {
      return `Attack roll ${attack_roll} vs AC ${defenderAc} — HIT. Use roll_dice then adjust_hp to apply damage.`;
    }
    return `Attack roll ${attack_roll} vs AC ${defenderAc} — MISS.`;
  },
  {
    name: "resolve_attack",
    description:
      "Check whether an attack roll hits a target's AC. Does NOT apply damage — use adjust_hp after a hit. Both attacker and defender must be in the same room.",
    schema: z.object({
      attacker_type: z.enum(["player", "creature"]),
      attacker_id: z.string(),
      defender_type: z.enum(["player", "creature"]),
      defender_id: z.string(),
      attack_roll: z.number().int().describe("The total attack roll (d20 + modifiers)"),
    }),
  }
);
