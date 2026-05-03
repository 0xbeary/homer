/**
 * Combat subgraph — deterministic LangGraph StateGraph that runs one full
 * round of combat without any LLM calls. Resolves player attack → damage →
 * creature death check → enemy counter-attack → damage → player death check.
 *
 * The DM agent invokes this through the `run_combat_round` tool. Returns a
 * log of mechanical events and dice expressions in the format the frontend
 * regex picks up so all rolls animate / display correctly.
 */
import { StateGraph, Annotation, START, END } from "@langchain/langgraph";
import { getPlayer, updatePlayerHp } from "../db/queries/players.ts";
import { getCreature, updateCreatureHp } from "../db/queries/creatures.ts";

// ---------------------------------------------------------------------------
// Dice helper — emits the same string format the frontend extracts.
// "1d20: [15] = 15"   "2d6+4: [3+5]+4 = 12"
// ---------------------------------------------------------------------------
function rollDice(expr: string): { total: number; detail: string } {
  const m = expr.match(/^(\d+)d(\d+)([+-]\d+)?$/i);
  if (!m) throw new Error(`Bad dice expression: ${expr}`);
  const n = parseInt(m[1], 10);
  const sides = parseInt(m[2], 10);
  const mod = m[3] ? parseInt(m[3], 10) : 0;
  const rolls: number[] = [];
  for (let i = 0; i < n; i++) rolls.push(Math.floor(Math.random() * sides) + 1);
  const sum = rolls.reduce((a, b) => a + b, 0) + mod;
  const inside = rolls.join("+");
  const tail = mod === 0 ? "" : mod > 0 ? `+${mod}` : `${mod}`;
  return { total: sum, detail: `${expr}: [${inside}]${tail} = ${sum}` };
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const CombatState = Annotation.Root({
  playerId: Annotation<string>(),
  creatureId: Annotation<string>(),
  playerWeapon: Annotation<string>({ reducer: (_, b) => b, default: () => "1d8" }),
  log: Annotation<string[]>({ reducer: (a, b) => [...a, ...b], default: () => [] }),
  result: Annotation<"ongoing" | "creature_dead" | "player_dead" | "error">({
    reducer: (_, b) => b,
    default: () => "ongoing",
  }),
});

type CombatStateT = typeof CombatState.State;

// ---------------------------------------------------------------------------
// Nodes
// ---------------------------------------------------------------------------
async function playerAttackNode(state: CombatStateT): Promise<Partial<CombatStateT>> {
  const player = await getPlayer(state.playerId);
  const creature = await getCreature(state.creatureId);
  if (!player) return { result: "error", log: [`Player "${state.playerId}" not found.`] };
  if (!creature) return { result: "error", log: [`Creature "${state.creatureId}" not found.`] };
  if (!creature.alive) return { result: "creature_dead", log: [`${creature.name} is already dead.`] };
  if (player.hp <= 0) return { result: "player_dead", log: [`${player.name} is unconscious.`] };

  const { total: roll, detail } = rollDice("1d20");
  const isCrit = roll === 20;
  const isFumble = roll === 1;
  const hits = isCrit || (!isFumble && roll >= creature.ac);

  const lines: string[] = [detail];
  if (isCrit) lines.push(`Player attack vs ${creature.name}: CRITICAL HIT (natural 20)`);
  else if (isFumble) lines.push(`Player attack vs ${creature.name}: FUMBLE (natural 1)`);
  else if (hits) lines.push(`Player attack vs ${creature.name}: HIT (${roll} vs AC ${creature.ac})`);
  else lines.push(`Player attack vs ${creature.name}: MISS (${roll} vs AC ${creature.ac})`);

  if (!hits) return { log: lines };

  // Damage roll (twice on crit)
  let totalDmg = 0;
  const d1 = rollDice(state.playerWeapon);
  totalDmg += d1.total;
  lines.push(d1.detail);
  if (isCrit) {
    const d2 = rollDice(state.playerWeapon);
    totalDmg += d2.total;
    lines.push(d2.detail);
  }

  const newHp = Math.max(0, creature.hp - totalDmg);
  await updateCreatureHp(creature.id, newHp);
  lines.push(
    `${creature.name} HP: ${creature.hp} → ${newHp}/${creature.max_hp}` +
      (newHp === 0 ? ` — ${creature.name} DIES` : ""),
  );

  return {
    log: lines,
    result: newHp === 0 ? "creature_dead" : "ongoing",
  };
}

async function enemyAttackNode(state: CombatStateT): Promise<Partial<CombatStateT>> {
  const player = await getPlayer(state.playerId);
  const creature = await getCreature(state.creatureId);
  if (!player || !creature) return {};
  if (!creature.alive) return {};
  if (player.hp <= 0) return { result: "player_dead" };

  const dexMod = Math.floor((player.stats.dex - 10) / 2);
  const ac = 10 + dexMod;

  const { total: roll, detail } = rollDice("1d20");
  const isCrit = roll === 20;
  const isFumble = roll === 1;
  const hits = isCrit || (!isFumble && roll >= ac);

  const lines: string[] = [detail];
  if (isCrit) lines.push(`${creature.name} attack vs ${player.name}: CRITICAL HIT (natural 20)`);
  else if (isFumble) lines.push(`${creature.name} attack vs ${player.name}: FUMBLE (natural 1)`);
  else if (hits) lines.push(`${creature.name} attack vs ${player.name}: HIT (${roll} vs AC ${ac})`);
  else lines.push(`${creature.name} attack vs ${player.name}: MISS (${roll} vs AC ${ac})`);

  if (!hits) return { log: lines };

  let totalDmg = 0;
  const d1 = rollDice(creature.damage_dice);
  totalDmg += d1.total;
  lines.push(d1.detail);
  if (isCrit) {
    const d2 = rollDice(creature.damage_dice);
    totalDmg += d2.total;
    lines.push(d2.detail);
  }

  const newHp = Math.max(0, player.hp - totalDmg);
  await updatePlayerHp(player.id, newHp);
  lines.push(
    `${player.name} HP: ${player.hp} → ${newHp}/${player.max_hp}` +
      (newHp === 0 ? ` — UNCONSCIOUS` : ""),
  );

  return {
    log: lines,
    result: newHp === 0 ? "player_dead" : "ongoing",
  };
}

// ---------------------------------------------------------------------------
// Graph
// ---------------------------------------------------------------------------
function routeAfterPlayer(state: CombatStateT): "enemyAttack" | typeof END {
  // Skip enemy turn if player killed creature, target is invalid, or player already down
  if (state.result === "creature_dead" || state.result === "error" || state.result === "player_dead") {
    return END;
  }
  return "enemyAttack";
}

const builder = new StateGraph(CombatState)
  .addNode("playerAttack", playerAttackNode)
  .addNode("enemyAttack", enemyAttackNode)
  .addEdge(START, "playerAttack")
  .addConditionalEdges("playerAttack", routeAfterPlayer, {
    enemyAttack: "enemyAttack",
    [END]: END,
  })
  .addEdge("enemyAttack", END);

export const combatGraph = builder.compile();
