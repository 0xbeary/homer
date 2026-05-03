import { useEffect, useState } from "react";

interface DefeatSplashProps {
  creatureId: string;
  onDone: () => void;
}

// Map creature IDs to their generated splash assets + display names.
const CREATURE_META: Record<string, { image: string; label: string }> = {
  goblin: { image: "/assets/intro/defeat-goblin.png", label: "Goblin Defeated" },
  troll: { image: "/assets/intro/defeat-troll.png", label: "Troll Defeated" },
};

/**
 * Brief full-screen splash shown when the player kills a creature. Mirrors
 * the intro overlay's aesthetic: full-bleed Ken-Burns image, vignette, and
 * Gothic title fading in then out. Auto-dismisses after ~5s; click/Esc/Space
 * skips early.
 */
export function DefeatSplash({ creatureId, onDone }: DefeatSplashProps) {
  const meta = CREATURE_META[creatureId] ?? {
    image: "/assets/intro/defeat-goblin.png",
    label: `${creatureId.charAt(0).toUpperCase()}${creatureId.slice(1)} Defeated`,
  };
  const [phase, setPhase] = useState<"in" | "hold" | "out">("in");

  useEffect(() => {
    const t1 = setTimeout(() => setPhase("hold"), 50);
    const t2 = setTimeout(() => setPhase("out"), 4200);
    const t3 = setTimeout(() => onDone(), 5100);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [onDone]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === " ") {
        setPhase("out");
        setTimeout(onDone, 600);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);

  return (
    <div
      id="defeat-overlay"
      data-phase={phase}
      onClick={() => {
        setPhase("out");
        setTimeout(onDone, 600);
      }}
      role="presentation"
    >
      <div
        className="defeat-image"
        style={{ backgroundImage: `url(${meta.image})` }}
      />
      <div className="intro-vignette" />
      <div className="defeat-title">{meta.label}</div>
    </div>
  );
}
