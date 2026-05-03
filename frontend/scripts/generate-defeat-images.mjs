#!/usr/bin/env node
// One-off script: generate creature-defeated splash images using OpenAI's
// gpt-image-1 model and save them as PNGs under public/assets/intro/.
// Run from the frontend directory:
//   node --env-file=.env.local scripts/generate-defeat-images.mjs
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
    file: "defeat-goblin.png",
    prompt:
      "Dark fantasy oil-painting style, low torchlight in a dripping stone " +
      "dungeon corridor. A slain GOBLIN sprawled lifeless on wet flagstones, " +
      "rusted dagger fallen from its grip, blood pooling, the victorious " +
      "armored fighter's boot just visible in frame. Triumphant but somber, " +
      "cinematic, painterly, 16:9, no text, no UI, no watermark.",
  },
  {
    file: "defeat-troll.png",
    prompt:
      "Dark fantasy oil-painting style, a vast dungeon BOSS CHAMBER lit by " +
      "guttering green braziers. A massive CAVE TROLL fallen face-down across " +
      "broken bones and shattered weapons, one huge clawed hand outstretched. " +
      "An armored fighter standing victorious atop the rubble, sword lowered. " +
      "Epic, mournful, painterly, 16:9, no text, no UI, no watermark.",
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
