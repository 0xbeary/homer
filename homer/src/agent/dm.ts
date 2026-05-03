import { createDeepAgent, FilesystemBackend } from "deepagents";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { DM_SYSTEM_PROMPT } from "./prompt.ts";
import { makeAllTools } from "../tools/index.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));

export function createDM(preRolledD20s: number[] = []) {
  // Root the agent's filesystem view at src/world so it can read room .md files
  // but has no path to src/db or project config files.
  const worldRoot = join(__dirname, "../../world");
  const backend = new FilesystemBackend({ rootDir: worldRoot });

  return createDeepAgent({
    model: "anthropic:claude-sonnet-4-6",
    tools: makeAllTools(preRolledD20s),
    systemPrompt: DM_SYSTEM_PROMPT,
    backend,
  });
}
