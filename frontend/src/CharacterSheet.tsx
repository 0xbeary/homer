import { useEffect, useMemo, useState } from "react";

const CLASSES = ["Fighter", "Rogue", "Wizard", "Cleric", "Ranger", "Bard"];
const RACES = ["Human", "Elf", "Dwarf", "Halfling", "Tiefling", "Orc"];
const BACKGROUNDS = [
  "Soldier",
  "Outlander",
  "Sage",
  "Criminal",
  "Noble",
  "Hermit",
];

export interface CreatedCharacter {
  fullName: string;
  label: string;
  parent: string;
  name: string;
  class: string;
  race: string;
  background: string;
  bio: string;
  appearance: string;
  avatar: string;
  stats: Record<string, number>;
}

interface ListItem {
  fullName: string;
  label: string;
  name: string;
  class: string;
  race: string;
  background: string;
  bio: string;
  appearance: string;
  avatar: string;
  stats?: Record<string, number>;
}

interface Props {
  onDone: (character: CreatedCharacter) => void;
}

function rollStat(): number {
  const rolls = [1, 2, 3, 4].map(() => Math.floor(Math.random() * 6) + 1);
  rolls.sort((a, b) => a - b);
  return rolls[1] + rolls[2] + rolls[3];
}

function rollStats(): Record<string, number> {
  return {
    STR: rollStat(),
    DEX: rollStat(),
    CON: rollStat(),
    INT: rollStat(),
    WIS: rollStat(),
    CHA: rollStat(),
  };
}

const labelize = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);

// Rewrite an avatar URL so previews load via our preferred (private/dedicated)
// Pinata gateway. The ENS text record always stores the PUBLIC gateway URL;
// this helper only affects what the browser fetches at preview time.
const PRIVATE_GW = (
  process.env.NEXT_PUBLIC_PINATA_PRIVATE_GATEWAY ?? "https://gateway.pinata.cloud"
).replace(/\/$/, "");
const ipfsToHttp = (uri: string): string => {
  if (!uri) return uri;
  if (uri.startsWith("ipfs://")) {
    return `${PRIVATE_GW}/ipfs/${uri.slice("ipfs://".length)}`;
  }
  const m = uri.match(/^https?:\/\/[^/]+\/ipfs\/(.+)$/);
  if (m) return `${PRIVATE_GW}/ipfs/${m[1]}`;
  return uri;
};

export function CharacterSheet({ onDone }: Props) {
  const [name, setName] = useState("");
  const [klass, setKlass] = useState(CLASSES[0]);
  const [race, setRace] = useState(RACES[0]);
  const [background, setBackground] = useState(BACKGROUNDS[0]);
  const [bio, setBio] = useState("");
  const [appearance, setAppearance] = useState("");
  const [avatar, setAvatar] = useState<string>("");
  const [stats, setStats] = useState<Record<string, number>>(rollStats);
  const [submitting, setSubmitting] = useState(false);
  const [genPortrait, setGenPortrait] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [availability, setAvailability] = useState<
    null | { fullName: string; isAvailable: boolean }
  >(null);

  const [existing, setExisting] = useState<ListItem[]>([]);
  // Either "" (new) or the fullName of an existing character. Loaded chars are
  // played as-is — no re-registration on submit.
  const [selected, setSelected] = useState<string>("");
  // Snapshot of the loaded character (immutable) so we can detect dirty fields
  // and PATCH only what actually changed back to the ENS subname.
  const [loadedBaseline, setLoadedBaseline] = useState<ListItem | null>(null);
  const [savingPatch, setSavingPatch] = useState(false);
  const [patchOk, setPatchOk] = useState<string | null>(null);

  const label = useMemo(() => labelize(name), [name]);
  const isLoaded = selected !== "";
  const canSubmit =
    isLoaded ||
    (label.length >= 3 &&
      !!name.trim() &&
      !submitting &&
      availability?.isAvailable !== false);

  // Load saved characters under the parent on mount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/character?action=list");
        const data = await res.json();
        if (!cancelled && Array.isArray(data?.items)) {
          setExisting(data.items);
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced availability check (skipped when a saved char is selected).
  useEffect(() => {
    if (isLoaded) {
      setAvailability(null);
      return;
    }
    if (label.length < 3) {
      setAvailability(null);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/character?label=${encodeURIComponent(label)}`,
        );
        const data = await res.json();
        if (res.ok)
          setAvailability({
            fullName: data.fullName,
            isAvailable: !!data.isAvailable,
          });
      } catch {
        /* ignore */
      }
    }, 350);
    return () => clearTimeout(t);
  }, [label, isLoaded]);

  const reroll = () => {
    if (isLoaded) return;
    setStats(rollStats());
  };

  const handleSelect = (fullName: string) => {
    setSelected(fullName);
    setError(null);
    setAvailability(null);
    setPatchOk(null);
    if (!fullName) {
      setLoadedBaseline(null);
      setName("");
      setKlass(CLASSES[0]);
      setRace(RACES[0]);
      setBackground(BACKGROUNDS[0]);
      setBio("");
      setAppearance("");
      setAvatar("");
      setStats(rollStats());
      return;
    }
    const item = existing.find((i) => i.fullName === fullName);
    if (!item) return;
    setLoadedBaseline(item);
    setName(item.name || item.label);
    setKlass(item.class || CLASSES[0]);
    setRace(item.race || RACES[0]);
    setBackground(item.background || BACKGROUNDS[0]);
    setBio(item.bio || "");
    setAppearance(item.appearance || "");
    setAvatar(item.avatar || "");
    if (item.stats) {
      const up: Record<string, number> = {};
      for (const [k, v] of Object.entries(item.stats)) {
        up[k.toUpperCase()] = typeof v === "number" ? v : parseInt(String(v), 10);
      }
      setStats({
        STR: up.STR ?? 10,
        DEX: up.DEX ?? 10,
        CON: up.CON ?? 10,
        INT: up.INT ?? 10,
        WIS: up.WIS ?? 10,
        CHA: up.CHA ?? 10,
      });
    }
  };

  const generatePortrait = async () => {
    if (!name.trim() || !appearance.trim()) {
      setError("Name and appearance are required to generate a portrait.");
      return;
    }
    setError(null);
    setPatchOk(null);
    setGenPortrait(true);
    try {
      const res = await fetch("/api/character/portrait", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: label || labelize(name),
          name: name.trim(),
          class: klass,
          race,
          appearance: appearance.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? `Portrait failed (${res.status})`);
        return;
      }
      setAvatar(data.url);

      // Loaded character: persist the new avatar (and current appearance) to
      // the ENS subname's text records immediately.
      if (isLoaded) {
        try {
          const patch = await fetch("/api/character", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              fullName: selected,
              avatar: data.url,
              appearance: appearance.trim(),
            }),
          });
          if (patch.ok) setPatchOk("Portrait + appearance saved to ENS ✓");
        } catch {
          /* non-fatal */
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "network error");
    } finally {
      setGenPortrait(false);
    }
  };

  // Diff loaded character vs current form. Used for the explicit Save button.
  const dirtyFields = useMemo(() => {
    if (!loadedBaseline) return [] as string[];
    const out: string[] = [];
    if (bio.trim() !== (loadedBaseline.bio ?? "")) out.push("bio");
    if (appearance.trim() !== (loadedBaseline.appearance ?? ""))
      out.push("appearance");
    if (avatar !== (loadedBaseline.avatar ?? "")) out.push("avatar");
    return out;
  }, [loadedBaseline, bio, appearance, avatar]);

  const saveChanges = async () => {
    if (!isLoaded || dirtyFields.length === 0) return;
    setSavingPatch(true);
    setError(null);
    setPatchOk(null);
    try {
      const res = await fetch("/api/character", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: selected,
          bio: bio.trim(),
          appearance: appearance.trim(),
          avatar,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? `Save failed (${res.status})`);
        return;
      }
      // Refresh baseline so the button re-disables.
      setLoadedBaseline({
        ...loadedBaseline!,
        bio: bio.trim(),
        appearance: appearance.trim(),
        avatar,
      });
      setPatchOk(`Saved to ENS ✓ (${(data.updated ?? []).join(", ")})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "network error");
    } finally {
      setSavingPatch(false);
    }
  };

  const submit = async () => {
    setError(null);

    if (isLoaded) {
      const item = existing.find((i) => i.fullName === selected);
      if (!item) {
        setError("Selected character not found.");
        return;
      }
      onDone({
        fullName: item.fullName,
        label: item.label,
        parent: item.fullName.slice(item.label.length + 1),
        name: name.trim() || item.name,
        class: klass,
        race,
        background,
        bio: bio.trim(),
        appearance: appearance.trim(),
        avatar,
        stats,
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/character", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label,
          name: name.trim(),
          class: klass,
          race,
          background,
          bio: bio.trim(),
          appearance: appearance.trim(),
          avatar,
          stats,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? `Failed (${res.status})`);
        return;
      }
      onDone({
        fullName: data.fullName,
        label: data.label,
        parent: data.parent,
        name: name.trim(),
        class: klass,
        race,
        background,
        bio: bio.trim(),
        appearance: appearance.trim(),
        avatar,
        stats,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "network error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="sheet-overlay" role="dialog" aria-label="Character sheet">
      <div className="sheet-panel">
        <img
          src="/assets/logo.png"
          alt="Homer's Adventure"
          className="sheet-logo"
        />
        <h2 className="sheet-title">Forge Your Character</h2>
        <p className="sheet-sub">
          Your hero is registered as an ENS subname on{" "}
          <code>homer-ai.eth</code>.
        </p>

        {existing.length > 0 && (
          <label className="sheet-row">
            <span>Load Saved Character</span>
            <select
              value={selected}
              onChange={(e) => handleSelect(e.target.value)}
            >
              <option value="">— New character —</option>
              {existing.map((item) => (
                <option key={item.fullName} value={item.fullName}>
                  {item.name} ({item.class || "?"}) · {item.fullName}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="sheet-portrait-row">
          <div className="sheet-portrait">
            {avatar ? (
              <img src={ipfsToHttp(avatar)} alt={`${name} portrait`} />
            ) : (
              <div className="sheet-portrait-empty">no portrait yet</div>
            )}
          </div>
          <div className="sheet-portrait-side">
            <label className="sheet-row">
              <span>Name</span>
              <input
                type="text"
                value={name}
                maxLength={32}
                placeholder="e.g. Aldric"
                onChange={(e) => setName(e.target.value)}
                disabled={isLoaded}
                autoFocus={!isLoaded}
              />
            </label>
            {label && !isLoaded && (
              <div className="sheet-ens">
                <code>{label}.homer-ai.eth</code>
                {availability &&
                  availability.fullName === `${label}.homer-ai.eth` && (
                    <span
                      className={
                        availability.isAvailable ? "sheet-ok" : "sheet-bad"
                      }
                    >
                      {availability.isAvailable ? "✓ available" : "✗ taken"}
                    </span>
                  )}
              </div>
            )}
            {isLoaded && (
              <div className="sheet-ens">
                <code>{selected}</code>
                <span className="sheet-ok">✓ loaded</span>
              </div>
            )}
          </div>
        </div>

        <div className="sheet-grid">
          <label className="sheet-row">
            <span>Class</span>
            <select value={klass} onChange={(e) => setKlass(e.target.value)}>
              {CLASSES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="sheet-row">
            <span>Race</span>
            <select value={race} onChange={(e) => setRace(e.target.value)}>
              {RACES.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label className="sheet-row">
            <span>Background</span>
            <select
              value={background}
              onChange={(e) => setBackground(e.target.value)}
            >
              {BACKGROUNDS.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </label>
        </div>

        <label className="sheet-row">
          <span>Appearance</span>
          <textarea
            value={appearance}
            maxLength={400}
            rows={2}
            placeholder="weathered scar across the brow, raven hair, ironbound leather armor…"
            onChange={(e) => setAppearance(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="sheet-reroll sheet-portrait-btn"
          onClick={generatePortrait}
          disabled={genPortrait || !appearance.trim() || !name.trim()}
        >
          {genPortrait
            ? "Painting…"
            : avatar
              ? "⟲ Regenerate Portrait"
              : "✦ Generate Portrait"}
        </button>

        <div className="sheet-stats-header">
          <span>Stats (4d6 drop lowest)</span>
          <button
            type="button"
            className="sheet-reroll"
            onClick={reroll}
            disabled={submitting || isLoaded}
            title={isLoaded ? "Loaded character — stats are fixed" : ""}
          >
            ⟲ reroll
          </button>
        </div>
        <div className="sheet-stats">
          {Object.entries(stats).map(([k, v]) => (
            <div key={k} className="sheet-stat">
              <div className="sheet-stat-key">{k}</div>
              <div className="sheet-stat-val">{v}</div>
            </div>
          ))}
        </div>

        <label className="sheet-row">
          <span>Bio</span>
          <textarea
            value={bio}
            maxLength={280}
            rows={3}
            placeholder="A short tale of who you are…"
            onChange={(e) => setBio(e.target.value)}
          />
        </label>

        {error && <div className="sheet-error">{error}</div>}
        {patchOk && <div className="sheet-ok-banner">{patchOk}</div>}

        {isLoaded && dirtyFields.length > 0 && (
          <button
            type="button"
            className="sheet-reroll sheet-portrait-btn"
            onClick={saveChanges}
            disabled={savingPatch}
          >
            {savingPatch
              ? "Saving to ENS…"
              : `↑ Save to ENS (${dirtyFields.join(", ")})`}
          </button>
        )}

        <button
          type="button"
          className="sheet-submit"
          disabled={!canSubmit}
          onClick={submit}
        >
          {submitting
            ? "Registering…"
            : isLoaded
              ? "Continue Adventure"
              : "Register & Begin"}
        </button>
      </div>
    </div>
  );
}
