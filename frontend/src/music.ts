// Background music manager. Runs three looping <audio> tracks at all times,
// each at zero volume except the active one — switching tracks is a smooth
// volume crossfade instead of a hard cut. All three sources share the same
// BPM/key (generated together) so the crossfade stays musical.
//
// Usage:
//   music.prime();              // call once inside a user gesture
//   music.set('ambient');       // crossfade to a track
//   music.set('combat');
//   music.stop();               // fade everything out
//
// Tracks: 'ambient' (default exploration), 'danger' (hostiles in room),
//         'combat' (active combat).

export type Track = "ambient" | "danger" | "combat";

const SRC: Record<Track, string> = {
  ambient: "/assets/music/ambient.mp3",
  danger: "/assets/music/danger.mp3",
  combat: "/assets/music/combat.mp3",
};

const TARGET_VOL: Record<Track, number> = {
  ambient: 0.32,
  danger: 0.38,
  combat: 0.20,
};

// Multiplier applied to the active track's target volume while Homer is
// speaking, so the narration sits clearly on top of the score.
const DUCK_FACTOR = 0.22;

const FADE_MS = 1600;
const DUCK_FADE_MS = 450;
const TICK_MS = 40;

const players: Partial<Record<Track, HTMLAudioElement>> = {};
const fadeTimers: Partial<Record<Track, ReturnType<typeof setInterval>>> = {};
let primed = false;
let current: Track | null = null;
let muted = false;
let ducked = false;

function ensure(track: Track): HTMLAudioElement {
  let a = players[track];
  if (!a) {
    a = new Audio(SRC[track]);
    a.loop = true;
    a.preload = "auto";
    a.volume = 0;
    players[track] = a;
  }
  return a;
}

function clearFade(track: Track) {
  const t = fadeTimers[track];
  if (t) {
    clearInterval(t);
    delete fadeTimers[track];
  }
}

function fadeTo(track: Track, target: number, durationMs: number = FADE_MS) {
  const a = ensure(track);
  clearFade(track);
  const startVol = a.volume;
  const startedAt = performance.now();
  fadeTimers[track] = setInterval(() => {
    const t = Math.min(1, (performance.now() - startedAt) / durationMs);
    // ease-in-out
    const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    a.volume = Math.max(0, Math.min(1, startVol + (target - startVol) * eased));
    if (t >= 1) {
      clearFade(track);
      if (target === 0) {
        try { a.pause(); } catch { /* ignore */ }
      }
    }
  }, TICK_MS);
}

function activeTargetVol(track: Track): number {
  if (muted) return 0;
  return TARGET_VOL[track] * (ducked ? DUCK_FACTOR : 1);
}

/** Must be called inside a user gesture so all three tracks are unlocked. */
function prime() {
  if (primed) return;
  primed = true;
  for (const t of Object.keys(SRC) as Track[]) {
    const a = ensure(t);
    a.volume = 0;
    a.play().catch(() => {
      // Will be retried on next set() — autoplay may still be restricted.
    });
  }
}

function set(track: Track | null) {
  if (!primed) return;
  if (current === track) return;
  // Fade out the old one
  if (current && current !== track) {
    fadeTo(current, 0);
  }
  current = track;
  if (!track) return;
  const a = ensure(track);
  // Make sure it's playing (it may have been paused after fading to 0).
  if (a.paused) {
    a.play().catch(() => { /* will resume next time */ });
  }
  fadeTo(track, activeTargetVol(track));
}

function stop() {
  for (const t of Object.keys(SRC) as Track[]) {
    fadeTo(t, 0);
  }
  current = null;
}

function setMuted(value: boolean) {
  muted = value;
  if (current) fadeTo(current, activeTargetVol(current));
}

function isMuted(): boolean {
  return muted;
}

/**
 * Duck the active track to a low volume (e.g. while narration plays) and
 * restore it when `value` is false. Uses a quick fade so the duck happens
 * before Homer starts the next sentence.
 */
function setDucked(value: boolean) {
  if (ducked === value) return;
  ducked = value;
  if (current) fadeTo(current, activeTargetVol(current), DUCK_FADE_MS);
}

export const music = { prime, set, stop, setMuted, isMuted, setDucked };
