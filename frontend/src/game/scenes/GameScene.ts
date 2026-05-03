import { EventBus } from "../EventBus";
import { Scene } from "phaser";

const FONT_FAMILY = '"Courier New", Courier, monospace';
const TEXT_COLOR = "#c8b87a";
const SYSTEM_COLOR = "#888888";
const PADDING = 20;
const MAX_LINES = 80;

export class GameScene extends Scene {
  private logGroup!: Phaser.GameObjects.Group;
  private lines: Array<{ text: string; isSystem: boolean }> = [];
  private scrollY = 0;
  private totalTextHeight = 0;

  constructor() {
    super("GameScene");
  }

  create() {
    this.cameras.main.setBackgroundColor(0x0a0a0a);
    this.logGroup = this.add.group();

    EventBus.on("narrative", (text: string) => this.appendLine(text, false), this);
    EventBus.on("system-msg", (text: string) => this.appendLine(text, true), this);

    this.scale.on("resize", this.handleResize, this);

    EventBus.emit("current-scene-ready", this);
  }

  private appendLine(text: string, isSystem: boolean) {
    // Trim to keep memory bounded
    if (this.lines.length >= MAX_LINES) {
      this.lines.splice(0, this.lines.length - MAX_LINES + 1);
    }
    if (!isSystem && this.lines.length > 0) {
      // blank separator before narrative blocks
      this.lines.push({ text: "", isSystem: false });
    }
    this.lines.push({ text, isSystem });
    this.redraw();
  }

  private redraw() {
    const dpr = window.devicePixelRatio || 1;
    const { width, height } = this.scale;
    const wrapWidth = width - PADDING * 2 * dpr;
    const fontSize = 14 * dpr;
    const lineSpacing = 5 * dpr;

    // Destroy old text objects
    this.logGroup.clear(true, true);

    let y = PADDING * dpr;
    const textObjects: Phaser.GameObjects.Text[] = [];

    for (const line of this.lines) {
      const obj = this.add.text(PADDING * dpr, y, line.text, {
        fontFamily: FONT_FAMILY,
        fontSize,
        color: line.isSystem ? SYSTEM_COLOR : TEXT_COLOR,
        wordWrap: { width: wrapWidth, useAdvancedWrap: false },
        lineSpacing,
      });
      this.logGroup.add(obj);
      textObjects.push(obj);
      y += obj.height + lineSpacing;
    }

    this.totalTextHeight = y;

    // Auto-scroll: pin bottom of text to bottom of view
    if (this.totalTextHeight > height) {
      const offset = this.totalTextHeight - height + PADDING * dpr;
      textObjects.forEach((obj) => obj.setY(obj.y - offset));
    }
  }

  private handleResize() {
    this.redraw();
  }

  shutdown() {
    EventBus.off("narrative", undefined, this);
    EventBus.off("system-msg", undefined, this);
    this.scale.off("resize", this.handleResize, this);
  }
}
