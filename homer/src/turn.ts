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

async function main() {
  const arg = process.argv[2];
  if (!arg) {
    process.stderr.write("Usage: turn.ts '<json>'\n");
    process.exit(1);
  }

  const { playerId, input } = JSON.parse(arg) as {
    playerId: string;
    input: string;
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

    const dm = createDM();
    const ctx = await buildContext(playerId);
    const message = isStart
      ? `${ctx}\n\nThe adventure begins. Set the scene.`
      : `${ctx}\n\nPlayer says: ${input}`;

    const result = await dm.invoke({ messages: [new HumanMessage(message)] });
    const narrative = extractText(result);
    const diceRolls = extractDiceRolls(result);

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

    process.stdout.write(JSON.stringify({ narrative, stateSnapshot, diceRolls }) + "\n");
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
