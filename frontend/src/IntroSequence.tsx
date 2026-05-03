import { useEffect, useRef, useState } from "react";
import { EventBus } from "./game/EventBus";
import { narration } from "./narration";
import { music } from "./music";

const IMAGES = [
  "/assets/intro/intro-1.png",
  "/assets/intro/intro-2.png",
  "/assets/intro/intro-3.png",
];

interface IntroSequenceProps {
  onDone: () => void;
}

type Phase = "gate" | "loading" | "playing" | "ending";

/**
 * Full-screen intro overlay with a "Click to Begin" gate (autoplay policy),
 * three crossfading images, ElevenLabs narration via the shared narration
 * player, and a Gothic narrative panel that fades in synced to audio start.
 *
 * Skipping the overlay (click / Esc / Space) does NOT stop the narration —
 * the shared player keeps speaking even after the overlay unmounts.
 */
export function IntroSequence({ onDone }: IntroSequenceProps) {
  const [imageIndex, setImageIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>("gate");
  const [narrative, setNarrative] = useState<string | null>(null);
  const [textVisible, setTextVisible] = useState(false);

  const startedSpeakRef = useRef(false);
  const rotationRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const phaseRef = useRef<Phase>(phase);
  phaseRef.current = phase;

  const finish = () => {
    if (phaseRef.current === "ending") return;
    setPhase("ending");
    setTimeout(() => {
      if (rotationRef.current) clearInterval(rotationRef.current);
      rotationRef.current = null;
      onDone();
    }, 850);
  };

  // Always listen for the first narrative — it might arrive before the user
  // clicks Begin (App fires the __start__ turn as soon as the scene mounts).
  useEffect(() => {
    const onNarrative = (text: string) => {
      setNarrative((prev) => prev ?? text);
    };
    EventBus.on("narrative", onNarrative);
    return () => {
      EventBus.off("narrative", onNarrative);
    };
  }, []);

  // Subscribe to narration playback events: reveal text on playing, dismiss
  // when audio ends. (Skip dismisses without stopping the audio.)
  useEffect(() => {
    const offPlaying = narration.on("playing", () => {
      if (phaseRef.current === "loading") {
        setPhase("playing");
        setTextVisible(true);
      }
    });
    const offEnded = narration.on("ended", () => {
      // Only auto-dismiss the overlay on the *intro* track ending. Once the
      // overlay is gone (phase === ending or after onDone) this is a no-op.
      finish();
    });
    const offError = narration.on("error", () => {
      // If TTS fails, still reveal the text and dismiss after a beat.
      if (phaseRef.current === "loading" || phaseRef.current === "playing") {
        setTextVisible(true);
        setTimeout(finish, 4000);
      }
    });
    return () => {
      offPlaying();
      offEnded();
      offError();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Once we're loading and have narrative text, kick off speak().
  useEffect(() => {
    if (phase !== "loading") return;
    if (!narrative) return;
    if (startedSpeakRef.current) return;
    startedSpeakRef.current = true;
    void narration.speak(narrative);
  }, [phase, narrative]);

  // Esc/Space to skip — only after the user has begun.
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

  const handleBegin = () => {
    if (phase !== "gate") return;
    narration.prime(); // unlocks audio for the rest of the session
    music.prime();
    music.set("ambient");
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

      {(phase === "loading" || phase === "playing") && (
        <div className="intro-narrative" data-visible={textVisible}>
          {narrative}
        </div>
      )}

      {phase === "loading" && (
        <div className="intro-thinking">
          <div className="intro-thinking-spinner" />
          <span className="intro-thinking-text">Homer is conjuring the scene…</span>
        </div>
      )}

      {phase === "gate" && (
        <div className="intro-gate">
          <img
            src="/assets/logo.png"
            alt="Homer's Adventure"
            className="intro-logo"
          />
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
