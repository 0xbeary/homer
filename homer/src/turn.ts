/**
 * Single-turn adapter — invoked by the Next.js API route as a subprocess.
 * Reads { playerId, input } from process.argv[2], runs one DM turn,
 * and writes { narrative, stateSnapshot } as JSON to stdout.
 *
 * input === "__start__"  → first scene-setting message
 */
import dotenv from "dotenv";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { HumanMessage } from "langchain";
import { createDM } from "./agent/dm.ts";
import { buildContext } from "./game/context.ts";
import { getPlayer } from "./db/queries/players.ts";
import { getCreaturesInRoom } from "./db/queries/creatures.ts";
import { pool } from "./db/client.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, "../.env") });

function extractText(result: unknown): string {
  if (result && typeof result === "object" && "messages" in result) {
    const msgs = (result as { messages: unknown[] }).messages;
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (m && typeof m === "object" && "_getType" in m) {
        const type = (m as { _getType: () => string })._getType();
        if (type === "ai") {
          const content = (m as unknown as { content: unknown }).content;
          if (typeof content === "string") return content;
          if (Array.isArray(content)) {
            return content
              .filter(
                (c): c is { type: string; text: string } =>
                  typeof c === "object" &&
                  c !== null &&
                  "type" in c &&
                  (c as { type: unknown }).type === "text"
              )
              .map((c) => c.text)
              .join("");
          }
        }
      }
    }
  }
  return String(result);
}

interface DiceRoll {
  expression: string;
  result: number;
  isCrit: boolean;
  isFumble: boolean;
}

function extractDiceRolls(agentResult: unknown): DiceRoll[] {
  const rolls: DiceRoll[] = [];
  if (!agentResult || typeof agentResult !== "object" || !("messages" in agentResult)) {
    return rolls;
  }
  const msgs = (agentResult as { messages: unknown[] }).messages;
  // Match diceTool output format: "1d20: [15] = 15" or "2d6+4: [2+3]+4 = 9"
  const DICE_RE = /^(\d+d\d+(?:[+\-]\d+)?):\s*\[.+?\]\s*=\s*(\d+)/m;

  for (const m of msgs) {
    if (!m || typeof m !== "object") continue;
    const msg = m as Record<string, unknown>;
    if (typeof msg["_getType"] !== "function") continue;
    if ((msg["_getType"] as () => string)() !== "tool") continue;

    // Content can be a string or array of content parts
    const content = msg["content"];
    let text = "";
    if (typeof content === "string") {
      text = content;
    } else if (Array.isArray(content)) {
      text = content
        .filter(
          (c): c is { type: string; text: string } =>
            typeof c === "object" && c !== null && (c as { type: unknown }).type === "text"
        )
        .map((c) => c.text)
        .join("");
    }

    const match = text.match(DICE_RE);
    if (!match) continue;
    const expr = match[1].trim();
    const total = parseInt(match[2], 10);
    rolls.push({
      expression: expr,
      result: total,
      isCrit: /\bd20\b/i.test(expr) && total === 20,
      isFumble: /\bd20\b/i.test(expr) && total === 1,
    });
  }
  return rolls;
}

/**
 * If a `run_combat_round` call resolved with `creature_dead`, return the
 * creature_id that was killed (looked up via the matching AI tool_call args).
 * Returns null if no creature died this turn.
 */
function extractDefeatedCreature(agentResult: unknown): string | null {
  if (!agentResult || typeof agentResult !== "object" || !("messages" in agentResult)) {
    return null;
  }
  const msgs = (agentResult as { messages: unknown[] }).messages;

  // Map tool_call_id -> creature_id from AI messages with run_combat_round calls
  const argsById = new Map<string, string>();
  for (const m of msgs) {
    if (!m || typeof m !== "object") continue;
    const msg = m as Record<string, unknown>;
    if (typeof msg["_getType"] !== "function") continue;
    if ((msg["_getType"] as () => string)() !== "ai") continue;
    const tcs = msg["tool_calls"];
    if (!Array.isArray(tcs)) continue;
    for (const tc of tcs as Array<Record<string, unknown>>) {
      if (tc["name"] !== "run_combat_round") continue;
      const id = tc["id"];
      const args = tc["args"];
      if (typeof id === "string" && args && typeof args === "object") {
        const cid = (args as Record<string, unknown>)["creature_id"];
        if (typeof cid === "string") argsById.set(id, cid);
      }
    }
  }

  for (const m of msgs) {
    if (!m || typeof m !== "object") continue;
    const msg = m as Record<string, unknown>;
    if (typeof msg["_getType"] !== "function") continue;
    if ((msg["_getType"] as () => string)() !== "tool") continue;

    const content = msg["content"];
    let text = "";
    if (typeof content === "string") {
      text = content;
    } else if (Array.isArray(content)) {
      text = content
        .filter(
          (c): c is { type: string; text: string } =>
            typeof c === "object" && c !== null && (c as { type: unknown }).type === "text"
        )
        .map((c) => c.text)
        .join("");
    }

    if (!/\[combat round result: creature_dead\]/.test(text)) continue;
    const tcid = msg["tool_call_id"];
    if (typeof tcid !== "string") continue;
    const cid = argsById.get(tcid);
    if (cid) return cid;
  }
  return null;
}

async function main() {
  const arg = process.argv[2];
  if (!arg) {
    process.stderr.write("Usage: turn.ts '<json>'\n");
    process.exit(1);
  }

  const { playerId, input, preRolledD20 } = JSON.parse(arg) as {
    playerId: string;
    input: string;
    preRolledD20?: number;
  };

  try {
    const isStart = input === "__start__";

    // On a new session (page reload), reset the world so the player isn't
    // stuck dead. Mid-game restarts go through the restart_game tool.
    // The adjacency trigger on players.location_room_id rejects non-adjacent
    // moves — disable triggers for the reset transaction only.
    if (isStart) {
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
          [playerId],
        );
        await client.query(`UPDATE creatures SET hp = max_hp`);
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    }

    const dm = createDM(typeof preRolledD20 === "number" ? [preRolledD20] : []);
    const ctx = await buildContext(playerId);
    const message = isStart
      ? `${ctx}\n\nThe adventure begins. Set the scene.`
      : `${ctx}\n\nPlayer says: ${input}`;

    const result = await dm.invoke({ messages: [new HumanMessage(message)] });
    const rawNarrative = extractText(result);
    const diceRolls = extractDiceRolls(result);
    const defeatedCreature = extractDefeatedCreature(result);

    // Parse [ROLL_REQUEST ...] marker if Homer is asking the player to roll.
    // Strip the marker out of the narrative the player sees.
    const ROLL_RE = /\[ROLL_REQUEST\s+([^\]]+)\]/;
    const rollMatch = rawNarrative.match(ROLL_RE);
    let pendingRoll: {
      kind: string;
      target?: string;
      weapon?: string;
      dc: number;
      description: string;
    } | null = null;
    if (rollMatch) {
      const attrs = rollMatch[1];
      const get = (k: string) => {
        const m = attrs.match(new RegExp(`${k}\\s*=\\s*"([^"]*)"|${k}\\s*=\\s*(\\S+)`));
        return m ? (m[1] ?? m[2]) : undefined;
      };
      const dcRaw = get("dc");
      const dc = dcRaw ? parseInt(dcRaw, 10) : 11;
      pendingRoll = {
        kind: get("kind") ?? "check",
        target: get("target") && get("target") !== "none" ? get("target") : undefined,
        weapon: get("weapon"),
        dc: Number.isFinite(dc) ? dc : 11,
        description: get("description") ?? "Make a d20 check.",
      };
    }
    const narrative = rawNarrative.replace(ROLL_RE, "").trim();

    const player = await getPlayer(playerId);
    const stateSnapshot = player
      ? {
          name: player.name,
          class: player.class,
          hp: player.hp,
          maxHp: player.max_hp,
          room: player.location_room_id,
          inventory: player.inventory,
        }
      : null;

    // Are there any living creatures in the player's current room? Used by the
    // frontend music manager to choose between ambient and danger tracks.
    let hostilesPresent = false;
    if (player) {
      const creatures = await getCreaturesInRoom(player.location_room_id);
      hostilesPresent = creatures.some((c) => c.alive);
    }

    process.stdout.write(JSON.stringify({ narrative, stateSnapshot, diceRolls, pendingRoll, defeatedCreature, hostilesPresent }) + "\n");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  process.stderr.write(
    JSON.stringify({ error: err instanceof Error ? err.message : String(err) }) + "\n"
  );
  process.exit(1);
});
