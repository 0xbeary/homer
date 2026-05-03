import { useRef, useState, useCallback, useEffect } from 'react';
import { IRefPhaserGame, PhaserGame } from './PhaserGame';
import { EventBus } from './game/EventBus';
import { LogView } from './LogView';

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

// Trigger dice prompt on any combat / contested-action intent. Verb-first or keyword anywhere.
const ATTACK_PATTERN = /\b(attack|strike|stab|slash|hit|fight|swing|swipe|slay|kill|cast|shoot|fire|throw|hurl|charge|smite|punch|kick|bash|smash|chop|impale|pierce|tackle|grapple|shove|push|sneak|hide|dodge|parry|block|disarm|intimidate|persuade|deceive|investigate|search|perceive|spot|listen)\b/i;
const isAttackIntent = (s: string) => ATTACK_PATTERN.test(s);

type RollPhase = 'idle' | 'awaiting';

function App() {
	const phaserRef = useRef<IRefPhaserGame | null>(null);
	const [inputVal, setInputVal] = useState('');
	const [loading, setLoading] = useState(false);
	const [status, setStatus] = useState<StateSnapshot | null>(null);
	const startedRef = useRef(false);
	const [lastRoll, setLastRoll] = useState<DiceRollResult | null>(null);
	const [rollPhase, setRollPhase] = useState<RollPhase>('idle');
	const [pendingInput, setPendingInput] = useState('');

	useEffect(() => {
		if (!lastRoll) return;
		const t = setTimeout(() => setLastRoll(null), 3500);
		return () => clearTimeout(t);
	}, [lastRoll]);

	const callTurn = useCallback(async (playerInput: string, preRolledD20?: number) => {
		setLoading(true);
		try {
			const res = await fetch('/api/turn', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ playerId: 'player', input: playerInput, preRolledD20 }),
			});
			const data = await res.json();
			if (data.error) {
				EventBus.emit('system-msg', `Error: ${data.error}`);
			} else {
				if (Array.isArray(data.diceRolls)) {
					const rolls = data.diceRolls as DiceRollResult[];
					rolls.forEach(r => {
						const tag = r.isCrit ? ' ✦ CRITICAL HIT!' : r.isFumble ? ' ✦ FUMBLE!' : '';
						EventBus.emit('system-msg', `🎲 ${r.expression} → ${r.result}${tag}`);
					});
					const d20 = rolls.filter(r => /\bd20\b/i.test(r.expression)).pop();
					if (d20) setLastRoll(d20);
				}
				if (data.narrative) EventBus.emit('narrative', data.narrative);
				if (data.stateSnapshot) setStatus(data.stateSnapshot);
			}
		} catch {
			EventBus.emit('system-msg', 'Connection error — check the server.');
		} finally {
			setLoading(false);
		}
	}, []);

	const handleSceneReady = useCallback(() => {
		if (!startedRef.current) {
			startedRef.current = true;
			callTurn('__start__');
		}
	}, [callTurn]);

	// Step 1: user submits — if attack intent, pause for dice
	const handleSubmit = useCallback(() => {
		const trimmed = inputVal.trim();
		if (!trimmed || loading || rollPhase !== 'idle') return;
		if (isAttackIntent(trimmed)) {
			setPendingInput(trimmed);
			setRollPhase('awaiting');
			setInputVal('');
		} else {
			EventBus.emit('system-msg', `> ${trimmed}`);
			setInputVal('');
			callTurn(trimmed);
		}
	}, [inputVal, loading, rollPhase, callTurn]);

	// Step 2: roll — commits immediately, no confirm step
	const handleRoll = useCallback(() => {
		const result = Math.floor(Math.random() * 20) + 1;
		const isCrit = result === 20;
		const isFumble = result === 1;
		const tag = isCrit ? ' ✦ CRITICAL HIT!' : isFumble ? ' ✦ FUMBLE!' : '';
		EventBus.emit('system-msg', `> ${pendingInput}`);
		EventBus.emit('system-msg', `🎲 1d20 → ${result}${tag}`);
		setLastRoll({ expression: '1d20', result, isCrit, isFumble });
		callTurn(pendingInput, result);
		setRollPhase('idle');
		setPendingInput('');
	}, [pendingInput, callTurn]);

	const handleCancelRoll = useCallback(() => {
		setRollPhase('idle');
		setPendingInput('');
	}, []);

	return (
		<div id="app">
			<PhaserGame ref={phaserRef} currentActiveScene={handleSceneReady} />
			<LogView />

			{/* Floating d20 result overlay (auto-dismisses) */}
			{lastRoll && (
				<div id="dice-overlay" data-outcome={lastRoll.isCrit ? 'crit' : lastRoll.isFumble ? 'fumble' : 'normal'}>
					<div className="dice-label">d20</div>
					<div className="dice-number">{lastRoll.result}</div>
					{lastRoll.isCrit && <div className="dice-outcome">CRITICAL!</div>}
					{lastRoll.isFumble && <div className="dice-outcome">FUMBLE!</div>}
				</div>
			)}

			<div id="game-ui">
				{status && (
					<div id="status-bar">
						<span>{status.name} ({status.class})</span>
						<span>HP: {status.hp}/{status.maxHp}</span>
						<span className="room-label">Room: {status.room}</span>
					</div>
				)}

				{/* Dice prompt panel — shows breakpoints, single-click commits the roll */}
				{rollPhase === 'awaiting' && (
					<div id="dice-panel">
						<div className="dice-panel-action">⚔️ {pendingInput}</div>
						<div className="dice-panel-prompt">Roll a d20 to resolve this action</div>
						<ul className="dice-legend">
							<li><span className="tier crit">20</span> Critical hit — double damage, vivid devastation</li>
							<li><span className="tier strong">15–19</span> Clean hit — solid success</li>
							<li><span className="tier decent">10–14</span> Glancing — partial / costly success</li>
							<li><span className="tier weak">2–9</span> Miss — near-miss or failure</li>
							<li><span className="tier fumble">1</span> Fumble — catastrophic failure</li>
						</ul>
						<div className="dice-panel-controls">
							<button className="roll-btn" onClick={handleRoll}>🎲 Roll d20</button>
							<button className="cancel-btn" onClick={handleCancelRoll}>Cancel</button>
						</div>
					</div>
				)}

				<div id="input-bar">
					<input
						type="text"
						value={inputVal}
						onChange={(e) => setInputVal(e.target.value)}
						onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
						placeholder={loading ? 'Homer is thinking…' : rollPhase !== 'idle' ? 'Roll your dice above first…' : 'What do you do?'}
						disabled={loading || rollPhase !== 'idle'}
						autoFocus
					/>
					<button onClick={handleSubmit} disabled={loading || !inputVal.trim() || rollPhase !== 'idle'}>
						Send
					</button>
				</div>
			</div>
		</div>
	);
}

export default App;
