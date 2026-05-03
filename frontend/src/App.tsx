import { useRef, useState, useCallback, useEffect } from 'react';
import { IRefPhaserGame, PhaserGame } from './PhaserGame';
import { EventBus } from './game/EventBus';
import { LogView } from './LogView';
import { IntroSequence } from './IntroSequence';
import { DefeatSplash } from './DefeatSplash';
import { CharacterSheet, CreatedCharacter } from './CharacterSheet';
import { narration } from './narration';
import { music } from './music';

interface StateSnapshot {
	name: string;
	class: string;
	hp: number;
	maxHp: number;
	room: string;
	inventory: Array<{ name: string; quantity: number }>;
}

interface DiceRollResult {
	expression: string;
	result: number;
	isCrit: boolean;
	isFumble: boolean;
}

interface PendingRoll {
	kind: string;
	target?: string;
	weapon?: string;
	dc: number;
	description: string;
}

type DiceAnim =
	| { phase: 'idle' }
	| { phase: 'rolling'; face: number }
	| { phase: 'locked'; roll: DiceRollResult };

const tierLabel = (r: DiceRollResult) =>
	r.isCrit ? 'CRITICAL!'
		: r.isFumble ? 'FUMBLE!'
			: r.result >= 15 ? 'STRONG'
				: r.result >= 10 ? 'GLANCING' : 'WEAK';

const outcomeOf = (r: DiceRollResult) =>
	r.isCrit ? 'crit' : r.isFumble ? 'fumble' : 'normal';

function App() {
	const phaserRef = useRef<IRefPhaserGame | null>(null);
	const [inputVal, setInputVal] = useState('');
	const [loading, setLoading] = useState(false);
	const [status, setStatus] = useState<StateSnapshot | null>(null);
	const startedRef = useRef(false);
	const sceneReadyRef = useRef(false);
	const [diceAnim, setDiceAnim] = useState<DiceAnim>({ phase: 'idle' });
	const [showIntro, setShowIntro] = useState(true);
	// Character forged via the ENS subname creation step. Until set, the intro
	// stays gated behind the CharacterSheet panel.
	const [character, setCharacter] = useState<CreatedCharacter | null>(null);
	// Mirror character into a ref so callTurn (memoised once) sees the latest value.
	const characterRef = useRef<CreatedCharacter | null>(null);
	useEffect(() => { characterRef.current = character; }, [character]);
	// Mirror showIntro into a ref so callTurn's closure can read the latest value
	// without being recreated (which would break startedRef gating).
	const introActiveRef = useRef(true);
	useEffect(() => { introActiveRef.current = showIntro; }, [showIntro]);

	// When Homer asks the player to roll (combat / skill check), we hold the
	// request here. The confirm panel renders, the player clicks "Roll", we
	// animate the d20, then send `__rolled__:N` back with preRolledD20=N.
	const [pendingRoll, setPendingRoll] = useState<PendingRoll | null>(null);
	// When Homer reports the player just killed a creature, queue a splash.
	// We delay showing it until current narration finishes so the audio plays
	// over the killing blow before the splash takes over.
	const [defeatedCreature, setDefeatedCreature] = useState<string | null>(null);
	const pendingDefeatRef = useRef<string | null>(null);
	// True while Homer's TTS is speaking. We block the Roll button until the
	// setup narration finishes so the player isn't rushed.
	const [narrating, setNarrating] = useState(false);
	useEffect(() => {
		const offPlay = narration.on('playing', () => {
			setNarrating(true);
			music.setDucked(true);
		});
		const offEnd = narration.on('ended', () => {
			setNarrating(false);
			music.setDucked(false);
			if (pendingDefeatRef.current) {
				const cid = pendingDefeatRef.current;
				pendingDefeatRef.current = null;
				setDefeatedCreature(cid);
			}
		});
		const offErr = narration.on('error', () => {
			setNarrating(false);
			music.setDucked(false);
			if (pendingDefeatRef.current) {
				const cid = pendingDefeatRef.current;
				pendingDefeatRef.current = null;
				setDefeatedCreature(cid);
			}
		});
		return () => { offPlay(); offEnd(); offErr(); };
	}, []);

	// Animate a d20 result, then run `onDone` (used to release pending narrative).
	const animateRoll = useCallback((roll: DiceRollResult, onDone: () => void) => {
		const totalMs = 1600;
		const startedAt = performance.now();
		let lastFace = 0;
		const nextFace = () => {
			let n = Math.floor(Math.random() * 20) + 1;
			if (n === lastFace) n = (n % 20) + 1;
			lastFace = n;
			return n;
		};
		setDiceAnim({ phase: 'rolling', face: nextFace() });
		const tick = () => {
			const elapsed = performance.now() - startedAt;
			if (elapsed >= totalMs) {
				setDiceAnim({ phase: 'locked', roll });
				const tag = roll.isCrit ? ' ✦ CRITICAL HIT!' : roll.isFumble ? ' ✦ FUMBLE!' : '';
				EventBus.emit('system-msg', `🎲 ${roll.expression} → ${roll.result}${tag}`);
				setTimeout(() => {
					setDiceAnim({ phase: 'idle' });
					onDone();
				}, 1100);
				return;
			}
			setDiceAnim({ phase: 'rolling', face: nextFace() });
			const progress = elapsed / totalMs;
			const delay = 90 + progress * progress * 230;
			setTimeout(tick, delay);
		};
		setTimeout(tick, 90);
	}, []);

	const callTurn = useCallback(async (playerInput: string, preRolledD20?: number) => {
		setLoading(true);
		// When this turn is the resolution of a confirmed roll, the player has
		// already seen the d20 animation — don't replay it from data.diceRolls.
		const skipD20Anim = playerInput.startsWith('__rolled__:');
		// Only send the character payload on the opening turn so Homer's DB row
		// gets seeded with the chosen name/class/stats from the ENS subname.
		const c = characterRef.current;
		const payload: Record<string, unknown> = {
			playerId: 'player',
			input: playerInput,
			preRolledD20,
		};
		if (playerInput === '__start__' && c) {
			payload.character = {
				name: c.name,
				class: c.class,
				stats: c.stats,
				race: c.race,
				background: c.background,
				bio: c.bio,
				ensName: c.fullName,
			};
		}
		try {
			const res = await fetch('/api/turn', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
			});
			const data = await res.json();
			if (data.error) {
				EventBus.emit('system-msg', `Error: ${data.error}`);
				return;
			}

			const rolls: DiceRollResult[] = Array.isArray(data.diceRolls) ? data.diceRolls : [];
			// Non-d20 rolls (damage etc.) just print as text — no animation.
			rolls
				.filter(r => !/\bd20\b/i.test(r.expression))
				.forEach(r => EventBus.emit('system-msg', `🎲 ${r.expression} → ${r.result}`));

			const d20 = skipD20Anim ? undefined : rolls.find(r => /\bd20\b/i.test(r.expression));
			const release = () => {
				if (data.narrative) {
					if (introActiveRef.current) {
						// Intro: hand the text to IntroSequence; it speaks it itself
						// and reveals the panel synced to audio playback. We also
						// emit to the LogView so the line is recorded once playing.
						EventBus.emit('narrative', data.narrative);
					} else {
						// Gameplay: speak first, append to log only when audio starts
						// so the on-screen text appears in lockstep with Homer's voice.
						const text = data.narrative as string;
						void narration.speak(text, () => {
							EventBus.emit('narrative', text);
						});
					}
				}
				if (data.stateSnapshot) setStatus(data.stateSnapshot);
				// Show the dice-confirm panel if Homer is asking the player to roll.
				if (data.pendingRoll) setPendingRoll(data.pendingRoll as PendingRoll);
				// Music selection: combat track while a roll is pending and Homer
				// is asking for an attack roll; danger when hostiles are in the
				// room; ambient otherwise.
				const isAttackRoll =
					data.pendingRoll &&
					typeof data.pendingRoll.kind === 'string' &&
					data.pendingRoll.kind.startsWith('attack');
				if (isAttackRoll) {
					music.set('combat');
				} else if (data.hostilesPresent) {
					music.set('danger');
				} else {
					music.set('ambient');
				}
				// If a creature died this turn, queue the defeat splash. It fires
				// when the narration finishes (or immediately if no narration).
				if (typeof data.defeatedCreature === 'string' && data.defeatedCreature) {
					if (data.narrative && !introActiveRef.current) {
						pendingDefeatRef.current = data.defeatedCreature;
					} else {
						setDefeatedCreature(data.defeatedCreature);
					}
				}
			};
			if (d20) {
				animateRoll(d20, release);
			} else {
				release();
			}
		} catch {
			EventBus.emit('system-msg', 'Connection error — check the server.');
		} finally {
			setLoading(false);
		}
	}, [animateRoll]);

	const handleSceneReady = useCallback(() => {
		sceneReadyRef.current = true;
		maybeStart();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [callTurn]);

	// Fire the opening turn only once both the Phaser scene is ready AND the
	// player has finished forging their character.
	const maybeStart = useCallback(() => {
		if (!sceneReadyRef.current) return;
		if (!character) return;
		if (startedRef.current) return;
		startedRef.current = true;
		callTurn('__start__');
	}, [callTurn, character]);

	useEffect(() => { maybeStart(); }, [character, maybeStart]);

	const handleSubmit = useCallback(() => {
		const trimmed = inputVal.trim();
		if (!trimmed || loading || pendingRoll) return;
		EventBus.emit('system-msg', `> ${trimmed}`);
		setInputVal('');
		callTurn(trimmed);
	}, [inputVal, loading, callTurn, pendingRoll]);

	// Player clicked "Roll" on the confirm panel: pick a 1–20, animate it,
	// then submit __rolled__:N with preRolledD20 so Homer resolves with that
	// exact value (combat-graph and dice tool consume from the queue).
	const handleRollDice = useCallback(() => {
		if (!pendingRoll || loading || narrating) return;
		const n = Math.floor(Math.random() * 20) + 1;
		const rollResult: DiceRollResult = {
			expression: '1d20',
			result: n,
			isCrit: n === 20,
			isFumble: n === 1,
		};
		const pr = pendingRoll;
		setPendingRoll(null);
		animateRoll(rollResult, () => {
			callTurn(`__rolled__:${n}`, n);
			void pr; // (kept in closure for potential future use)
		});
	}, [pendingRoll, loading, narrating, animateRoll, callTurn]);

	// Safety net: auto-dismiss a stuck locked overlay.
	useEffect(() => {
		if (diceAnim.phase !== 'locked') return;
		const t = setTimeout(
			() => setDiceAnim(a => (a.phase === 'locked' ? { phase: 'idle' } : a)),
			4000,
		);
		return () => clearTimeout(t);
	}, [diceAnim]);

	const overlay = (() => {
		if (diceAnim.phase === 'rolling') {
			return (
				<div id="dice-overlay" data-locked="false" data-outcome="rolling">
					<div className="dice-inner">
						<div className="dice-label">d20</div>
						<div className="dice-number">{diceAnim.face}</div>
					</div>
				</div>
			);
		}
		if (diceAnim.phase === 'locked') {
			return (
				<div id="dice-overlay" data-locked="true" data-outcome={outcomeOf(diceAnim.roll)}>
					<div className="dice-inner">
						<div className="dice-label">d20</div>
						<div className="dice-number">{diceAnim.roll.result}</div>
						<div className="dice-outcome">{tierLabel(diceAnim.roll)}</div>
					</div>
				</div>
			);
		}
		return null;
	})();

	return (
		<div id="app">
			<PhaserGame ref={phaserRef} currentActiveScene={handleSceneReady} />
			<LogView />

			{!character && (
				<CharacterSheet onDone={(c) => setCharacter(c)} />
			)}

			{character && showIntro && <IntroSequence onDone={() => setShowIntro(false)} />}

			{defeatedCreature && (
				<DefeatSplash
					creatureId={defeatedCreature}
					onDone={() => setDefeatedCreature(null)}
				/>
			)}

			{overlay}

			<div id="game-ui">
				{loading && !showIntro && (
					<div id="thinking-pill">
						<div className="intro-thinking-spinner" />
						<span>Homer is thinking…</span>
					</div>
				)}
				{pendingRoll && !loading && (
					<div id="dice-panel">
						<div className="dice-panel-action">D20 CHECK</div>
						<div className="dice-panel-prompt">{pendingRoll.description}</div>
						<ul className="dice-legend">
							<li><span className="tier crit">20</span><span>critical — devastating success</span></li>
							<li><span className="tier strong">{pendingRoll.dc}+</span><span>hit / success</span></li>
							<li><span className="tier weak">&lt; {pendingRoll.dc}</span><span>miss / failure</span></li>
							<li><span className="tier fumble">1</span><span>fumble — dramatic failure</span></li>
						</ul>
						<div className="dice-panel-controls">
							<button
								className="roll-btn"
								onClick={handleRollDice}
								disabled={narrating}
								autoFocus
							>
								{narrating ? '…listening to Homer' : '🎲 Roll d20'}
							</button>
						</div>
					</div>
				)}
				{status && (
					<div id="status-bar">
						<span>{status.name} ({status.class})</span>
						<span>HP: {status.hp}/{status.maxHp}</span>
						<span className="room-label">Room: {status.room}</span>
					</div>
				)}

				<div id="input-bar">
					<input
						type="text"
						value={inputVal}
						onChange={(e) => setInputVal(e.target.value)}
						onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
						placeholder={
							pendingRoll ? 'Roll the dice to continue…'
								: loading ? 'Homer is thinking…'
									: 'What do you do?'
						}
						disabled={loading || !!pendingRoll}
						autoFocus
					/>
					<button onClick={handleSubmit} disabled={loading || !!pendingRoll || !inputVal.trim()}>
						Send
					</button>
				</div>
			</div>
		</div>
	);
}

export default App;
