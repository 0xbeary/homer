import dotenv from "dotenv";
dotenv.config();
import { runGameLoop } from "./game/loop.ts";
import { pool } from "./db/client.ts";

async function main() {
  try {
    await runGameLoop();
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
