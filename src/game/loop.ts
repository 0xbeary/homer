import readline from "readline";
import { HumanMessage } from "langchain";
import { buildContext } from "./context.ts";
import { createDM } from "../agent/dm.ts";

const PLAYER_ID = "player";

function extractText(result: unknown): string {
  // Result is the agent state: { messages: BaseMessage[] }
  if (result && typeof result === "object" && "messages" in result) {
    const msgs = (result as { messages: unknown[] }).messages;
    // Walk backwards to find the last AI (non-tool) message
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (m && typeof m === "object" && "_getType" in m) {
        const type = (m as { _getType: () => string })._getType();
        if (type === "ai") {
          const content = (m as unknown as { content: unknown }).content;
          if (typeof content === "string") return content;
          if (Array.isArray(content)) {
            return content
              .filter((c): c is { type: string; text: string } => typeof c === "object" && c !== null && "type" in c && c.type === "text")
              .map((c) => c.text)
              .join("");
          }
        }
      }
    }
  }
  return String(result);
}

export async function runGameLoop(): Promise<void> {
  const dm = createDM();

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const prompt = (q: string): Promise<string> =>
    new Promise((resolve) => rl.question(q, resolve));

  console.log('\n╔══════════════════════════════╗');
  console.log('║     DUNGEON OF HOMER         ║');
  console.log('╚══════════════════════════════╝\n');

  // Kick off the session — DM reads the room and sets the scene
  const startCtx = await buildContext(PLAYER_ID);
  let result = await dm.invoke({ messages: [new HumanMessage(`${startCtx}\n\nThe adventure begins. Set the scene.`)] });
  console.log(`\nHomer: ${extractText(result)}\n`);

  while (true) {
    const input = await prompt("You: ");
    const trimmed = input.trim();

    if (!trimmed) continue;
    if (["quit", "exit", "q"].includes(trimmed.toLowerCase())) {
      console.log("\nFarewell, adventurer.\n");
      break;
    }

    try {
      const ctx = await buildContext(PLAYER_ID);
      result = await dm.invoke({ messages: [new HumanMessage(`${ctx}\n\nPlayer says: ${trimmed}`)] });
      console.log(`\nHomer: ${extractText(result)}\n`);
    } catch (err) {
      console.error("Error:", err instanceof Error ? err.message : err);
    }
  }

  rl.close();
}
