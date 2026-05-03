import { useRef, useState, useCallback } from 'react';
import { IRefPhaserGame, PhaserGame } from './PhaserGame';
import { EventBus } from './game/EventBus';

interface StateSnapshot {
	name: string;
	class: string;
	hp: number;
	maxHp: number;
	room: string;
	inventory: Array<{ name: string; quantity: number }>;
}

function App() {
	const phaserRef = useRef<IRefPhaserGame | null>(null);
	const [inputVal, setInputVal] = useState('');
	const [loading, setLoading] = useState(false);
	const [status, setStatus] = useState<StateSnapshot | null>(null);
	const startedRef = useRef(false);

	const callTurn = useCallback(async (playerInput: string) => {
		setLoading(true);
		try {
			const res = await fetch('/api/turn', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ playerId: 'player', input: playerInput }),
			});
			const data = await res.json();
			if (data.error) {
				EventBus.emit('system-msg', `Error: ${data.error}`);
			} else {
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

	const handleSubmit = useCallback(() => {
		const trimmed = inputVal.trim();
		if (!trimmed || loading) return;
		EventBus.emit('system-msg', `> ${trimmed}`);
		setInputVal('');
		callTurn(trimmed);
	}, [inputVal, loading, callTurn]);

	return (
		<div id="app">
			<PhaserGame ref={phaserRef} currentActiveScene={handleSceneReady} />
			<div id="game-ui">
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
						placeholder={loading ? 'Homer is thinking…' : 'What do you do?'}
						disabled={loading}
						autoFocus
					/>
					<button onClick={handleSubmit} disabled={loading || !inputVal.trim()}>
						Send
					</button>
				</div>
			</div>
		</div>
	);
}

export default App;
