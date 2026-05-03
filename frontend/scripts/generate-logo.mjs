#!/usr/bin/env node
// One-off script: generate the project logo for "Homer's Adventure".
// Saves a square PNG to public/assets/logo.png.
// Run from the frontend directory:
//   node --env-file=.env.local scripts/generate-logo.mjs
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
if (!OPENAI_API_KEY) {
  console.error("OPENAI_API_KEY missing from frontend/.env.local");
  process.exit(1);
}

const OUT_DIR = resolve(__dirname, "..", "public", "assets");
const OUT_FILE = "logo.png";

const PROMPT =
  "Game logo emblem for a dark fantasy dungeon-crawl adventure game called " +
  "\"HOMER'S ADVENTURE\". Centered circular crest: an ornate medieval shield " +
  "framed by crossed sword and quill, an open spellbook at the base, a single " +
  "lit torch above casting warm orange glow. Inside the shield, a stylized " +
  "twenty-sided die (d20) showing the number 20. Bold serif title text " +
  "\"HOMER'S ADVENTURE\" arched above the crest in weathered gold. " +
  "Color palette: deep midnight blue background, aged parchment, burnished " +
  "gold, crimson, torch-orange highlights. Style: hand-painted oil-painting " +
  "fantasy book-cover illustration, painterly brushwork, high contrast, " +
  "subtle grain. Symmetrical, centered composition, square 1:1, clean edges, " +
  "no extra text, no watermark, no UI elements.";

await mkdir(OUT_DIR, { recursive: true });

console.log(`→ generating ${OUT_FILE} ...`);
const res = await fetch("https://api.openai.com/v1/images/generations", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${OPENAI_API_KEY}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    model: "gpt-image-1",
    prompt: PROMPT,
    size: "1024x1024",
    n: 1,
  }),
});

if (!res.ok) {
  const detail = await res.text();
  console.error(`OpenAI error: ${res.status} ${detail}`);
  process.exit(1);
}

const json = await res.json();
const b64 = json?.data?.[0]?.b64_json;
if (!b64) {
  console.error("No b64_json in response:", JSON.stringify(json).slice(0, 200));
  process.exit(1);
}

const outPath = resolve(OUT_DIR, OUT_FILE);
await writeFile(outPath, Buffer.from(b64, "base64"));
console.log(`  saved ${outPath}`);
console.log("done.");
