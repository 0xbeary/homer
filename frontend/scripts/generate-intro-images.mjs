#!/usr/bin/env node
// One-off script: generate 3 intro images for the dungeon-crawl game using
// OpenAI's gpt-image-1 model and save them as PNGs under public/assets/intro/.
// Run from the frontend directory:
//   node --env-file=.env.local scripts/generate-intro-images.mjs
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
if (!OPENAI_API_KEY) {
  console.error("OPENAI_API_KEY missing from frontend/.env.local");
  process.exit(1);
}

const OUT_DIR = resolve(__dirname, "..", "public", "assets", "intro");

const PROMPTS = [
  {
    file: "intro-1.png",
    prompt:
      "Dark fantasy oil-painting style, low torchlight, the moss-cracked stone " +
      "ENTRANCE HALL of an ancient dungeon. A lone armored fighter silhouetted " +
      "against a great iron-bound door, dust motes drifting in cold blue light. " +
      "Cinematic, painterly, 16:9, no text, no UI, no watermark.",
  },
  {
    file: "intro-2.png",
    prompt:
      "Dark fantasy oil-painting style, a narrow torchlit CORRIDOR deep underground, " +
      "wet flagstones, a crouching goblin lurking in the shadows with glinting eyes, " +
      "dripping water, atmospheric haze. Cinematic, painterly, 16:9, no text, no UI.",
  },
  {
    file: "intro-3.png",
    prompt:
      "Dark fantasy oil-painting style, a vast BOSS CHAMBER lit by green braziers, " +
      "a hulking cave troll rising from the gloom amid bones and broken weapons, " +
      "pillars of cracked obsidian, ominous and grand. Cinematic, painterly, 16:9, " +
      "no text, no UI, no watermark.",
  },
];

await mkdir(OUT_DIR, { recursive: true });

for (const { file, prompt } of PROMPTS) {
  console.log(`→ generating ${file} ...`);
  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-image-1",
      prompt,
      size: "1536x1024",
      n: 1,
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    console.error(`OpenAI error for ${file}: ${res.status} ${detail}`);
    process.exit(1);
  }

  const json = await res.json();
  const b64 = json?.data?.[0]?.b64_json;
  if (!b64) {
    console.error(`No b64_json in response for ${file}:`, JSON.stringify(json).slice(0, 200));
    process.exit(1);
  }

  const outPath = resolve(OUT_DIR, file);
  await writeFile(outPath, Buffer.from(b64, "base64"));
  console.log(`  saved ${outPath}`);
}

console.log("done.");
