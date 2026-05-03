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

const ATTACK_KEYWORDS = ['attack', 'strike', 'stab', 'slash', 'hit', 'fight', 'swing', 'cast', 'shoot', 'fire', 'throw', 'charge', 'smite', 'kill'];
const isAttackIntent = (s: string) => ATTACK_KEYWORDS.some(kw => s.toLowerCase().includes(kw));

type RollPhase = 'idle' | 'awaiting' | 'confirmed';

function App() {
	const phaserRef = useRef<IRefPhaserGame | null>(null);
	const [inputVal, setInputVal] = useState('');
	const [loading, setLoading] = useState(false);
	const [status, setStatus] = useState<StateSnapshot | null>(null);
	const startedRef = useRef(false);
	const [lastRoll, setLastRoll] = useState<DiceRollResult | null>(null);
	const [rollPhase, setRollPhase] = useState<RollPhase>('idle');
	const [pendingInput, setPendingInput] = useState('');
	const [rolledD20, setRolledD20] = useState<number | null>(null);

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
			setRolledD20(null);
			setRollPhase('awaiting');
			setInputVal('');
		} else {
			EventBus.emit('system-msg', `> ${trimmed}`);
			setInputVal('');
			callTurn(trimmed);
		}
	}, [inputVal, loading, rollPhase, callTurn]);

	// Step 2: player clicks Roll
	const handleRoll = useCallback(() => {
		const result = Math.floor(Math.random() * 20) + 1;
		setRolledD20(result);
		setRollPhase('confirmed');
	}, []);

	// Step 3: player confirms and sends
	const handleConfirmRoll = useCallback(() => {
		if (rolledD20 === null) return;
		EventBus.emit('system-msg', `> ${pendingInput}`);
		const isCrit = rolledD20 === 20;
		const isFumble = rolledD20 === 1;
		const tag = isCrit ? ' ✦ CRITICAL HIT!' : isFumble ? ' ✦ FUMBLE!' : '';
		EventBus.emit('system-msg', `🎲 1d20 → ${rolledD20}${tag}`);
		setLastRoll({ expression: '1d20', result: rolledD20, isCrit, isFumble });
		callTurn(pendingInput, rolledD20);
		setRollPhase('idle');
		setPendingInput('');
		setRolledD20(null);
	}, [rolledD20, pendingInput, callTurn]);

	const handleCancelRoll = useCallback(() => {
		setRollPhase('idle');
		setPendingInput('');
		setRolledD20(null);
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

				{/* Dice confirmation panel */}
				{rollPhase !== 'idle' && (
					<div id="dice-panel">
						<div className="dice-panel-action">⚔️ {pendingInput}</div>
						{rollPhase === 'awaiting' && (
							<>
								<div className="dice-panel-prompt">Roll your d20 attack!</div>
								<div className="dice-panel-controls">
									<button className="roll-btn" onClick={handleRoll}>🎲 Roll d20</button>
									<button className="cancel-btn" onClick={handleCancelRoll}>Cancel</button>
								</div>
							</>
						)}
						{rollPhase === 'confirmed' && rolledD20 !== null && (
							<>
								<div className={`dice-panel-result ${rolledD20 === 20 ? 'crit' : rolledD20 === 1 ? 'fumble' : ''}`}>
									<span className="big-roll">{rolledD20}</span>
									{rolledD20 === 20 && <span className="roll-label">CRITICAL HIT!</span>}
									{rolledD20 === 1 && <span className="roll-label">FUMBLE!</span>}
									{rolledD20 > 1 && rolledD20 < 20 && (
										<span className="roll-label">{rolledD20 >= 15 ? 'Strong roll' : rolledD20 >= 10 ? 'Decent roll' : 'Weak roll'}</span>
									)}
								</div>
								<div className="dice-panel-controls">
									<button className="confirm-btn" onClick={handleConfirmRoll}>Confirm Attack →</button>
									<button className="cancel-btn" onClick={handleCancelRoll}>Cancel</button>
								</div>
							</>
						)}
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
