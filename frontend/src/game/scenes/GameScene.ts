import { EventBus } from "../EventBus";
import { Scene } from "phaser";

/**
 * GameScene — just owns the Phaser canvas backdrop.
 * The text log lives in the DOM (LogView component) to avoid
 * Phaser display-list timing issues and for better text rendering.
 */
export class GameScene extends Scene {
  constructor() {
    super("GameScene");
  }

  create() {
    this.cameras.main.setBackgroundColor(0x0a0a0a);
    EventBus.emit("current-scene-ready", this);
  }
}
