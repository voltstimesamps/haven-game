// write text, icons, graphics that are locked to screen (don't exist in worldspace)
import { INFINITE_USES, getAvailableItems } from './itemInventory.js';

const HEART_SHEET = 'assets/animations/HealthRegen.png';
const HEART_FRAMES = 14;
const HEART_FRAME_PIXELS = 192;
const HEART_FRAME_SIZE = `${HEART_FRAME_PIXELS}x${HEART_FRAME_PIXELS}`;
const HEART_RENDER_SCALE = 96 / HEART_FRAME_PIXELS;
const HEART_SCALE = 1.25;
let heart = null;

const SLOT_SIZE = 88;
const SLOT_GAP = 12;
const BAR_MARGIN = 24;
const SLOT_PAD = 8;
const SELECTED_SCALE = 1.1;
const FLASH_MS = 250;
let lastUses = {};
let flashes = {};
let trackedInventory = null;

// slot bar, bottom center. items the level doesn't define are hidden.
export function drawInventory(selectedId, inventory) {
  if (!inventory) {
    return;
  }

  // new level = new inventory object, so drop old counts and flashes
  if (inventory !== trackedInventory) {
    trackedInventory = inventory;
    lastUses = {};
    flashes = {};
  }

  const slots = getAvailableItems(inventory);
  if (slots.length === 0) {
    return;
  }

  const totalW = slots.length * SLOT_SIZE + (slots.length - 1) * SLOT_GAP;
  const originX = -totalW / 2;
  const y = height / 2 - BAR_MARGIN - SLOT_SIZE / 2;
  const half = SLOT_SIZE / 2;
  const now = millis();

  push();
  colorMode(RGB, 255);
  rectMode(CENTER);
  textFont('Trykker-Regular');

  slots.forEach((def, i) => {
    const x = originX + i * (SLOT_SIZE + SLOT_GAP) + half;
    const uses = inventory.getUses(def.id);
    const usable = inventory.canUse(def.id);
    const selected = def.id === selectedId;

    // a count change since last frame means an item was consumed or added
    if (def.id in lastUses && uses !== lastUses[def.id]) {
      flashes[def.id] = now;
    }
    lastUses[def.id] = uses;

    push();
    translate(x, y);
    if (selected) {
      scale(SELECTED_SCALE);
    }

    // frame
    fill(0, 0, 0, 150);
    if (selected) {
      stroke('#FFD700');
      strokeWeight(3);
    } else {
      stroke(usable ? 255 : 120);
      strokeWeight(1.5);
    }
    rect(0, 0, SLOT_SIZE, SLOT_SIZE, 8);

    noStroke();

    // label word (placeholder for icon art)
    fill(usable ? 255 : 120);
    textSize(14);
    textAlign(CENTER, CENTER);
    text(def.label, 0, 0);

    // key hint, top-left
    fill(usable ? 200 : 110);
    textSize(11);
    textAlign(LEFT, TOP);
    text(def.key, -half + SLOT_PAD, -half + SLOT_PAD);

    // count badge, bottom-right (font has no ∞ glyph)
    const badge = uses === INFINITE_USES ? 'INF' : String(uses);
    if (uses === 0) {
      fill(230, 60, 60);
    } else {
      fill(usable ? 255 : 120);
    }
    textAlign(RIGHT, BOTTOM);
    text(badge, half - SLOT_PAD, half - SLOT_PAD);

    // consumption flash
    const flashStart = flashes[def.id];
    if (flashStart !== undefined) {
      const t = (now - flashStart) / FLASH_MS;
      if (t < 1) {
        fill(255, 255, 255, (1 - t) * 120);
        rect(0, 0, SLOT_SIZE, SLOT_SIZE, 8);
      } else {
        delete flashes[def.id];
      }
    }

    pop();
  });

  // swap hint past the last slot
  fill(200);
  textSize(14);
  textAlign(LEFT, CENTER);
  text('Q to swap', originX + totalW + SLOT_GAP * 1.5, y);
  pop();
}

function getHeart() {
  if (!heart) {
    const visuals = new Visuals();
    visuals.addAni('heart', HEART_SHEET, HEART_FRAMES, HEART_FRAME_SIZE);
    visuals.ani.playing = false;
    heart = visuals.ani;
  }

  return heart;
}

export function hudText(message, x, y, size = 24) {
  push();
  fill(255);
  noStroke();
  textSize(size);
  textAlign(CENTER, CENTER);
  textFont('Trykker-Regular');
  text(message, x, y);
  pop();
}

let pulses = [];
let lastSpawn = 0;

export function drawHealth(player) {
  if (!player) return;

  const hp = constrain(player.health / player.maxHealth, 0, 1);
  const ani = getHeart();
  if (ani.length < HEART_FRAMES) return;

  ani.frame = Math.round(hp * (HEART_FRAMES - 1));

  const urgency = hp > 0 && hp <= 0.75 ? constrain((0.75 - hp) / 0.5, 0, 1) : 0;
  const duration = lerp(1400, 600, urgency);
  const now = millis();

  if (urgency > 0 && now - lastSpawn >= duration * 0.5) {
    pulses.push({ born: now, duration, urgency });
    lastSpawn = now;
  }

  push();
  colorMode(RGB, 255);
  imageMode(CENTER);
  translate(-width / 2 + 54, -height / 2 + 54);

  pulses = pulses.filter(p => now - p.born < p.duration);

  for (const p of pulses) {
    const t = (now - p.born) / p.duration;
    const fade = (1 - t) * (1 - t);
    const radius = 14 + (1 - Math.pow(1 - t, 2)) * lerp(28, 52, p.urgency);

    fill(255, 25, 25, fade * max(0, p.urgency - 0.25) * 100);
    stroke(255, 30, 30, fade * lerp(130, 255, p.urgency));
    strokeWeight(lerp(2.5, 5, p.urgency));
    circle(0, 0, radius * 2);
  }

  const latest = pulses[pulses.length - 1];
  const beat = latest ? Math.sin(((now - latest.born) / latest.duration) * Math.PI) * latest.urgency * 0.22 : 0;

  scale(HEART_SCALE * HEART_RENDER_SCALE * (1 + beat));
  animation(ani, 0, 0);
  pop();
}
