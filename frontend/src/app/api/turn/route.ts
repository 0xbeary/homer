import { spawn } from "child_process";
import path from "path";

// Homer lives one directory up from the Next.js project root
const HOMER_DIR = path.resolve(process.cwd(), "..", "homer");
const TSX_BIN = path.join(HOMER_DIR, "node_modules", ".bin", "tsx");
const TURN_SCRIPT = path.join(HOMER_DIR, "src", "turn.ts");

export async function POST(request: Request): Promise<Response> {
  let body: {
    playerId?: string;
    input?: string;
    preRolledD20?: number;
    character?: {
      name: string;
      class: string;
      stats?: Record<string, number>;
      ensName?: string;
      bio?: string;
      race?: string;
      background?: string;
    };
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const playerId = (body.playerId ?? "player").trim();
  const input = (body.input ?? "").trim();
  const preRolledD20 =
    typeof body.preRolledD20 === "number" && Number.isFinite(body.preRolledD20)
      ? body.preRolledD20
      : undefined;
  const character = body.character;

  if (!input) {
    return Response.json({ error: "input is required" }, { status: 400 });
  }

  return new Promise<Response>((resolve) => {
    let stdout = "";
    let stderr = "";

    const child = spawn(
      TSX_BIN,
      [TURN_SCRIPT, JSON.stringify({ playerId, input, preRolledD20, character })],
      {
        cwd: HOMER_DIR,
        env: process.env as NodeJS.ProcessEnv,
      },
    );

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on("error", (err) => {
      resolve(
        Response.json({ error: `Failed to spawn turn process: ${err.message}` }, { status: 500 })
      );
    });

    child.on("close", (code) => {
      if (code !== 0) {
        const detail = stderr.trim() || "Homer process exited with non-zero code";
        resolve(Response.json({ error: detail }, { status: 500 }));
        return;
      }

      // Find the last valid JSON line in stdout (tsx may emit debug lines before it)
      const lines = stdout.trim().split("\n");
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          const data = JSON.parse(lines[i]);
          resolve(Response.json(data));
          return;
        } catch {
          // skip non-JSON lines
        }
      }

      resolve(Response.json({ error: "No valid JSON in turn output" }, { status: 500 }));
    });
  });
}
