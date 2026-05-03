#!/usr/bin/env node
// One-off script: generate 3 looping ambient music tracks for the dungeon
// crawler using ElevenLabs music API and save them as MP3s under
// public/assets/music/. All three share the same BPM/key so crossfading
// between them sounds musical instead of abrupt.
//
// Run from the frontend directory:
//   node --env-file=.env.local scripts/generate-music.mjs
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY;
if (!ELEVENLABS_API_KEY) {
  console.error("ELEVENLABS_API_KEY missing from frontend/.env.local");
  process.exit(1);
}

const OUT_DIR = resolve(__dirname, "..", "public", "assets", "music");

// Same key (D minor), same BPM (84) across all three tracks so they crossfade
// musically. Each is ~45s and instrument-only so they loop unobtrusively.
const SHARED_SPEC =
  "instrumental dark fantasy dungeon score, key of D minor, 84 BPM, " +
  "loopable, no vocals, no drums dominating, cinematic, mysterious";

const TRACKS = [
  {
    file: "ambient.mp3",
    prompt:
      `${SHARED_SPEC}. AMBIENT EXPLORATION mode: hushed sustained strings, ` +
      "distant low drones, sparse harp pluckings, faint stone-room reverb, " +
      "no percussion, contemplative and patient, melancholic but calm.",
  },
  {
    file: "danger.mp3",
    prompt:
      `${SHARED_SPEC}. DANGER / TENSION mode: a creeping low cello ostinato, ` +
      "soft anxious tremolo violins, a slow distant heartbeat-like pulse on " +
      "low taiko, rising dread, unresolved dissonance, NO bombast yet.",
  },
  {
    file: "combat.mp3",
    prompt:
      `${SHARED_SPEC}. COMBAT mode: driving low brass ostinato, urgent staccato ` +
      "strings, pounding taiko on every beat, blaring french horns, propulsive " +
      "and heroic, dark fantasy battle.",
  },
];

await mkdir(OUT_DIR, { recursive: true });

for (const { file, prompt } of TRACKS) {
  console.log(`→ generating ${file} ...`);
  const res = await fetch(
    "https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128",
    {
      method: "POST",
      headers: {
        "xi-api-key": ELEVENLABS_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        prompt,
        music_length_ms: 45000,
        force_instrumental: true,
        model_id: "music_v1",
      }),
    },
  );

  if (!res.ok) {
    const detail = await res.text();
    console.error(`ElevenLabs error for ${file}: ${res.status} ${detail}`);
    process.exit(1);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  const outPath = resolve(OUT_DIR, file);
  await writeFile(outPath, buf);
  console.log(`  saved ${outPath} (${(buf.length / 1024).toFixed(1)} KB)`);
}

console.log("done.");
