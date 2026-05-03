// Shared TTS narration player. Lives at module scope so audio survives
// component unmounts (e.g. when the intro overlay is skipped while still
// speaking) and can be reused for every Homer reply.
//
// Usage:
//   narration.prime();           // call inside a user gesture (e.g. click)
//   narration.speak(text);       // queues/plays narration, replacing prior
//   narration.stop();            // hard-stop current audio
//   narration.on('playing', fn); // subscribe to playback events

type NarrationEvent = "playing" | "ended" | "error";
type Listener = () => void;

let audio: HTMLAudioElement | null = null;
let primed = false;
let priming = false; // suppress events fired by the silent priming clip
let currentBlobUrl: string | null = null;
let speakSeq = 0; // monotonic: only the latest speak() may set src/play
const listeners: Record<NarrationEvent, Set<Listener>> = {
  playing: new Set(),
  ended: new Set(),
  error: new Set(),
};

// 1-frame silent MP3 used to "prime" the Audio element under a user gesture.
const SILENT_MP3 =
  "data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA//tQwAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAACAAACcQCAgICAgICAgICAgICAgICAgICAgICAgICAgICAgP////////////////////////////////8AAAAATGF2YzU4LjEzAAAAAAAAAAAAAAAAJAAAAAAAAAAAAnG2cZJ8AAAAAAAAAAAAAAAAAAAA//sQxAADwAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV";

function ensureAudio(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio();
    audio.preload = "auto";
    audio.addEventListener("playing", () => { if (!priming) emit("playing"); });
    audio.addEventListener("ended", () => { if (!priming) emit("ended"); });
    audio.addEventListener("error", () => { if (!priming) emit("error"); });
  }
  return audio;
}

function emit(evt: NarrationEvent) {
  for (const l of listeners[evt]) {
    try {
      l();
    } catch {
      /* ignore listener errors */
    }
  }
}

function revokeCurrentUrl() {
  if (currentBlobUrl) {
    URL.revokeObjectURL(currentBlobUrl);
    currentBlobUrl = null;
  }
}

/**
 * Must be called synchronously inside a user gesture (e.g. a click handler)
 * to satisfy autoplay policies. Subsequent .play() calls will then succeed
 * even after async work.
 */
function prime() {
  if (primed) return;
  const a = ensureAudio();
  priming = true;
  a.src = SILENT_MP3;
  // Fire-and-forget: even if play() rejects, the element is now associated
  // with a user gesture and future plays are allowed.
  a.play().catch(() => {});
  primed = true;
}

/**
 * Fetch TTS for `text` and play it. Cancels any currently-playing narration
 * and supersedes any in-flight speak() that hasn't started playing yet.
 *
 * @param onStart optional callback invoked exactly when audio begins playing
 *                (use this to reveal the corresponding text in sync with TTS).
 */
async function speak(text: string, onStart?: () => void): Promise<void> {
  const a = ensureAudio();
  const seq = ++speakSeq;

  // Stop whatever's currently playing.
  try {
    a.pause();
  } catch {
    /* ignore */
  }

  let res: Response;
  try {
    res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
  } catch {
    if (seq === speakSeq) emit("error");
    return;
  }

  // Superseded by a newer speak() call — abandon.
  if (seq !== speakSeq) return;

  if (!res.ok) {
    emit("error");
    return;
  }

  const blob = await res.blob();
  if (seq !== speakSeq) return;

  revokeCurrentUrl();
  currentBlobUrl = URL.createObjectURL(blob);
  // Wire the one-shot onStart callback for *this* speak() only.
  if (onStart) {
    const handler = () => {
      // Ignore if a newer speak() has superseded us.
      if (seq === speakSeq) onStart();
    };
    a.addEventListener("playing", handler, { once: true });
  }
  // Clear the priming flag now — events from this point are real narration.
  priming = false;
  a.src = currentBlobUrl;
  try {
    await a.play();
  } catch {
    if (seq === speakSeq) emit("error");
  }
}

function stop() {
  speakSeq++; // invalidate any in-flight speak()
  if (audio) {
    try {
      audio.pause();
    } catch {
      /* ignore */
    }
  }
  revokeCurrentUrl();
}

function on(evt: NarrationEvent, fn: Listener): () => void {
  listeners[evt].add(fn);
  return () => listeners[evt].delete(fn);
}

function isPlaying(): boolean {
  return !!audio && !audio.paused && !audio.ended && audio.currentTime > 0;
}

export const narration = { prime, speak, stop, on, isPlaying };
