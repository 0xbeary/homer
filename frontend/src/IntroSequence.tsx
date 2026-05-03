import { useEffect, useRef, useState } from "react";
import { EventBus } from "./game/EventBus";

const IMAGES = [
  "/assets/intro/intro-1.png",
  "/assets/intro/intro-2.png",
  "/assets/intro/intro-3.png",
];

// 1-frame silent MP3 — used to "prime" an Audio element during a user gesture
// so subsequent .play() calls after async work aren't blocked by autoplay policy.
const SILENT_MP3 =
  "data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA//tQwAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAACAAACcQCAgICAgICAgICAgICAgICAgICAgICAgICAgICAgP////////////////////////////////8AAAAATGF2YzU4LjEzAAAAAAAAAAAAAAAAJAAAAAAAAAAAAnG2cZJ8AAAAAAAAAAAAAAAAAAAA//sQxAADwAABpAAAACAAADSAAAAETEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV";

interface IntroSequenceProps {
  onDone: () => void;
}

type Phase = "gate" | "loading" | "playing" | "ending";

/**
 * Full-screen intro overlay with a "Click to Begin" gate (needed for autoplay
 * policy), three crossfading images, ElevenLabs narration, and a Gothic-style
 * narrative panel that fades in top-right *exactly when the audio actually
 * starts playing* (synced via the audio element's `playing` event).
 */
export function IntroSequence({ onDone }: IntroSequenceProps) {
  const [imageIndex, setImageIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>("gate");
  const [narrative, setNarrative] = useState<string | null>(null);
  const [textVisible, setTextVisible] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const startedFetchRef = useRef(false);
  const rotationRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const phaseRef = useRef<Phase>(phase);
  phaseRef.current = phase;

  const cleanup = () => {
    if (rotationRef.current) clearInterval(rotationRef.current);
    if (fallbackRef.current) clearTimeout(fallbackRef.current);
    rotationRef.current = null;
    fallbackRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute("src");
      audioRef.current.load();
      audioRef.current = null;
    }
  };

  const finish = () => {
    if (phaseRef.current === "ending") return;
    setPhase("ending");
    setTimeout(() => {
      cleanup();
      onDone();
    }, 850);
  };

  // Always listen for the first narrative — it might arrive before the user
  // even clicks Begin (the API request is fired from App as soon as the scene
  // is ready). We just stash the text; rendering is gated on the audio event.
  useEffect(() => {
    const onNarrative = (text: string) => {
      setNarrative((prev) => prev ?? text);
    };
    EventBus.on("narrative", onNarrative);
    return () => {
      EventBus.off("narrative", onNarrative);
    };
  }, []);

  // Once we've entered "loading"/"playing" AND have narrative text + a primed
  // audio element, fetch TTS and play it. Reveal the text only when the audio
  // actually starts playing.
  useEffect(() => {
    if (phase !== "loading") return undefined;
    if (!narrative) return undefined;
    if (startedFetchRef.current) return undefined;
    startedFetchRef.current = true;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: narrative }),
        });
        if (!res.ok) throw new Error(`TTS ${res.status}`);
        const blob = await res.blob();
        if (cancelled) return;
        const url = URL.createObjectURL(blob);

        const audio = audioRef.current;
        if (!audio) return;

        // Reveal & switch to "playing" only once the browser actually starts.
        const onPlaying = () => {
          setPhase("playing");
          setTextVisible(true);
        };
        audio.addEventListener("playing", onPlaying, { once: true });
        audio.addEventListener("ended", finish, { once: true });
        audio.addEventListener("error", finish, { once: true });

        // Long fallback in case `ended` never fires.
        fallbackRef.current = setTimeout(finish, 90_000);

        audio.src = url;
        await audio.play().catch(() => {
          if (fallbackRef.current) clearTimeout(fallbackRef.current);
          // Still reveal text + advance so user sees something
          setPhase("playing");
          setTextVisible(true);
          fallbackRef.current = setTimeout(finish, 9000);
        });
      } catch {
        if (cancelled) return;
        setPhase("playing");
        setTextVisible(true);
        fallbackRef.current = setTimeout(finish, 9000);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, narrative]);

  // Cleanup on unmount.
  useEffect(() => () => cleanup(), []);

  // Esc/Space skip — only after the user has begun.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const p = phaseRef.current;
      if ((p === "playing" || p === "loading") && (e.key === "Escape" || e.key === " ")) {
        finish();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Begin: prime audio synchronously inside the user gesture.
  const handleBegin = () => {
    if (phase !== "gate") return;
    const audio = new Audio(SILENT_MP3);
    audio.preload = "auto";
    audio.play().catch(() => {
      /* primed regardless */
    });
    audioRef.current = audio;

    setPhase("loading");
    rotationRef.current = setInterval(() => {
      setImageIndex((i) => (i + 1) % IMAGES.length);
    }, 5500);
  };

  const handleOverlayClick = () => {
    if (phase === "gate") handleBegin();
    else if (phase === "playing" || phase === "loading") finish();
  };

  return (
    <div
      id="intro-overlay"
      data-phase={phase}
      onClick={handleOverlayClick}
      role="presentation"
    >
      {IMAGES.map((src, i) => (
        <div
          key={src}
          className="intro-image"
          data-active={phase !== "gate" && i === imageIndex}
          style={{ backgroundImage: `url(${src})` }}
        />
      ))}
      <div className="intro-vignette" />

      {/* Top-right narrative panel (Gothic) — fades in when audio starts. */}
      {(phase === "loading" || phase === "playing") && (
        <div className="intro-narrative" data-visible={textVisible}>
          {narrative}
        </div>
      )}

      {/* Thinking spinner while awaiting narrative or TTS. */}
      {phase === "loading" && (
        <div className="intro-thinking">
          <div className="intro-thinking-spinner" />
          <span className="intro-thinking-text">Homer is conjuring the scene…</span>
        </div>
      )}

      {phase === "gate" && (
        <div className="intro-gate">
          <div className="intro-title">LOREBOOK</div>
          <button
            type="button"
            className="intro-begin"
            onClick={(e) => {
              e.stopPropagation();
              handleBegin();
            }}
          >
            ▶  Click to Begin
          </button>
          <div className="intro-gate-hint">audio narration will play</div>
        </div>
      )}

      {phase === "playing" && (
        <div className="intro-skip-hint">click or press space to skip</div>
      )}
    </div>
  );
}
