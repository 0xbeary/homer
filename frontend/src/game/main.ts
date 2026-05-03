import { AUTO, Game, Scale } from 'phaser';
import { GameScene } from './scenes/GameScene';

const dpr = window.devicePixelRatio || 1;

const config: Phaser.Types.Core.GameConfig = {
	type: AUTO,
	width: Math.round(window.innerWidth * dpr),
	height: Math.round(window.innerHeight * dpr),
	parent: 'game-container',
	backgroundColor: '#0a0a0a',
	scale: {
		mode: Scale.NONE,
	},
	scene: [GameScene],
};

const StartGame = (parent: string) => new Game({ ...config, parent });

export default StartGame;
