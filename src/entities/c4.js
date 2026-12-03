import { explode, c4Blast } from './explode.js';
import { damagePlayer } from './player.js';
import {
  initHeldItem,
  updateHeldItem,
  getHeldRenderAngle,
  destroyHeldItem,
  mouseAngleFrom
} from './heldItem.js';
import { knockbackChaser } from './chaser.js';
import { playSound } from '../core/sound.js';
import { game } from '../core/game.js'; 

// sticky charges: thrown like dynamite, stick to walls and floors, and the one
// closest to dan starts a short countdown when E is pressed.

const FRAME_SECONDS = 1 / 60;

// Object const
const MIN_THROW_SPEED = 6;
const MAX_THROW_SPEED = 18;
const THROW_SPEED_PER_PIXEL = 1 / 12;
const THROW_COOLDOWN = 0.3;

const HOLD_DISTANCE = 26; // how far from Dan's centre the held charge floats
const CHARGE_W = 24; // collider, px. matches the device art (48 art px drawn at half size)
const CHARGE_H = 16;

const TRIGGER_KEY = 'e';
const WARNING_SECONDS = 0.4; // E press -> blast. plays the !/!!/!!!/red frames over this time

// how far to look for the surface a charge hit, so it can sit flat against it
const SURFACE_PROBE = 26;

// Art const
// VolvoExplode.png: 41 frames, 96x120 each, device centred in the frame
//   0-6   screen boots up (plays once after sticking)
//   7-20  armed, bomb icon with flickering spark (loops while waiting)
//   21-30 warning: ! !! !!! then red screen (the countdown after E)
//   31-40 cracks open, flames, smoke (drawn as the explosion)
const SHEET = 'assets/animations/VolvoExplode.png';
const FRAME_SIZE = '1028x1028';
const FRAME_RENDER_SCALE = 48 / 565;
const FRAME_COUNT = 41;
const BOOT = { start: 0, length: 7, delay: 4 };
const ARMED = { start: 7, length: 14, delay: 5 };
const WARNING = { start: 21, length: 10 };
const BLAST = { start: 31, length: 10, delay: 4 };
const BLAST_SCALE = 1;

const frameRange = (start, length) =>
  Array.from({ length }, (_, i) => start + i);

// Art will always be null until we update
let art = null;
function getArt() {
  if (!art) {
    const held = new Visuals();
    held.addAni('held', SHEET, [0], FRAME_SIZE);
    held.ani.playing = false;

    const blast = new Visuals();
    blast.addAni('blast', SHEET, frameRange(BLAST.start, BLAST.length), FRAME_SIZE);
    blast.ani.playing = false;

    art = { held: held.ani, blast: blast.ani };
  }
  return art;
}

export function createC4(tileGroups) {
  getArt();

  const group = new Group();
  group.addAni('volvo', SHEET, frameRange(0, FRAME_COUNT), FRAME_SIZE);
  group.isC4 = true;

  group.draw = function () {
    push();
    translate(0.6, -8.7);
    scale(FRAME_RENDER_SCALE);
    animation(this.ani, 0, 0);
    pop();
  };

  // only the merged terrain group has colliders; the per-tile visual groups don't.
  const solidGroups = tileGroups.filter((tileGroup) => tileGroup.solid);

  return initHeldItem(
    {
      group,
      solidGroups,
      explosions: [],
      heldX: 0,
      heldY: 0,
      cooldown: 0
    },
    {
      initialAngle: 0,
      hitbox: {
        length: HOLD_DISTANCE + CHARGE_W * 0.5,
        thickness: CHARGE_H,
        startOffset: HOLD_DISTANCE - CHARGE_W * 0.5
      }
    }
  );
}

export function deleteC4(c4) {
  if (c4) {
    c4.group.deleteAll();
    destroyHeldItem(c4);
  }
}

// `active` = c4 is the selected item (throwing and the held charge).
// the trigger works whichever item is selected.
export function updateC4(
    c4, player, 
    active = true, 
    chaser = null, 
    itemInventory = null
) {
  if (!c4 || !player) {
    return;
  }

  if (c4.cooldown > 0) {
    c4.cooldown -= FRAME_SECONDS;
  }

  const itemAvailable = !itemInventory || itemInventory.canUse('c4');
  c4.itemAvailable = itemAvailable; // drawC4 hides the held charge when out of uses
  updateHeldItem(c4, player, active && itemAvailable);

  c4.heldX = c4.worldX;
  c4.heldY = c4.worldY;

  if (
    active && 
    itemAvailable &&
    player.inputEnabled && 
    mouse.presses() && 
    c4.cooldown <= 0
  ) {
    throwCharge(c4, player, itemInventory);
  }

  if (player.inputEnabled && kb.presses(TRIGGER_KEY) && game.chaseStarted) {
    const closest = findClosestCharge(c4, player);

    if (closest) {
      closest.countdown = WARNING_SECONDS;
    }
  }

  // copy: detonate deletes charges mid-loop
  for (const charge of [...c4.group]) {
    if (!charge.stuck) {
      if (touchesSolid(c4, charge)) {
        stickCharge(charge);
      } else {
        // remembered so we know which way it was heading when it hit
        charge.lastVelX = charge.vel.x;
        charge.lastVelY = charge.vel.y;
      }
    } else {
      charge.stuckAge++;
    }

    if (charge.countdown !== null) {
      charge.countdown -= FRAME_SECONDS;

      if (charge.countdown <= 0) {
        detonate(c4, charge, player, chaser);
        continue;
      }
    }

    charge.ani.frame = chargeFrame(charge);
  }

  for (const boom of c4.explosions) {
    boom.age++;
    boom.ani.frame = Math.min(
      BLAST.length - 1,
      Math.floor(boom.age / BLAST.delay)
    );
  }

  c4.explosions = c4.explosions.filter(
    (boom) => boom.age < BLAST.length * BLAST.delay
  );
}

// which sheet frame a charge shows: off while flying, boots then idles once
// stuck, and plays the warning while counting down.
function chargeFrame(charge) {
  if (charge.countdown !== null) {
    const progress = 1 - charge.countdown / WARNING_SECONDS;
    return WARNING.start + Math.min(WARNING.length - 1, Math.floor(progress * WARNING.length));
  }

  if (!charge.stuck) {
    return BOOT.start;
  }

  const bootTicks = BOOT.length * BOOT.delay;

  if (charge.stuckAge < bootTicks) {
    return BOOT.start + Math.floor(charge.stuckAge / BOOT.delay);
  }

  const armedTick = Math.floor((charge.stuckAge - bootTicks) / ARMED.delay);
  return ARMED.start + (armedTick % ARMED.length);
}

function throwCharge(c4, player, itemInventory) {
  // spend a use before anything is spawned; bail if there are none left.
  if (itemInventory && !itemInventory.consumeUse('c4')) {
    return;
  }

  // aim straight at the mouse, not the smoothed held angle.
  const angle = mouseAngleFrom();
  const dirX = cos(angle);
  const dirY = sin(angle);
  const mouseDistance = dist(player.x, player.y, mouse.x, mouse.y);
  const speed = constrain(
    mouseDistance * THROW_SPEED_PER_PIXEL,
    MIN_THROW_SPEED,
    MAX_THROW_SPEED
  );

  const safeDist = Math.min(12, Math.max(4, (c4.clampedLength ?? 12) - 8));
  const spawnX = player.x + dirX * safeDist;
  const spawnY = player.y + dirY * safeDist;

  const charge = new c4.group.Sprite(spawnX, spawnY, CHARGE_W, CHARGE_H);

  charge.isC4 = true;
  charge.stuck = false;
  charge.stuckAge = 0;
  charge.countdown = null; // seconds until blast once E has picked this charge
  // a stuck charge is a solid body; don't let it shield dan from blasts.
  charge.ignoreRays = true;
  charge.bounciness = 0;
  charge.friction = 0.8;
  charge.angularDrag = 2.5;
  charge.rotation = angle;
  charge.ani.playing = false;
  charge.ani.frame = BOOT.start;

  charge.vel.x = dirX * speed + player.vel.x * 0.5;
  charge.vel.y = dirY * speed + player.vel.y * 0.5;
  charge.lastVelX = charge.vel.x;
  charge.lastVelY = charge.vel.y;

  charge.passes(player);
  charge.passes(c4.group);

  if (c4.hitbox) {
    charge.passes(c4.hitbox);
  }

  c4.cooldown = THROW_COOLDOWN;
  playSound('dynamiteThrow');
}

function touchesSolid(c4, charge) {
  return c4.solidGroups.some((tileGroup) => charge.colliding(tileGroup));
}

// directions a surface can be in, and the rotation that puts the device's
// underside against it (rotation is clockwise, y points down).
const SURFACES = [
  { x: 0, y: 1, rotation: 0 }, // floor
  { x: 0, y: -1, rotation: 180 }, // ceiling
  { x: 1, y: 0, rotation: -90 }, // wall on the right
  { x: -1, y: 0, rotation: 90 } // wall on the left
];

function stickCharge(charge) {
  charge.vel.x = 0;
  charge.vel.y = 0;
  charge.rotationSpeed = 0;
  // q5play v4 sets body type through `physics` (there is no `collider` property)
  charge.physics = 'static';
  charge.stuck = true;
  charge.stuckAge = 0;

  // check the side it was flying towards first
  const candidates = [...SURFACES].sort(
    (a, b) =>
      (b.x * charge.lastVelX + b.y * charge.lastVelY) -
      (a.x * charge.lastVelX + a.y * charge.lastVelY)
  );

  for (const surface of candidates) {
    const distance = surfaceDistance(charge.x, charge.y, surface.x, surface.y);

    if (distance !== null) {
      // sit the device flat on the surface it hit
      charge.rotation = surface.rotation;
      charge.x += surface.x * (distance - CHARGE_H / 2);
      charge.y += surface.y * (distance - CHARGE_H / 2);
      return;
    }
  }
}

// distance from (x, y) to the nearest tile in a direction, or null if there's
// none within SURFACE_PROBE.
function surfaceDistance(x, y, dirX, dirY) {
  const hitsTileWithin = (length) =>
    world
      .rayCastAll({ x, y }, { x: x + dirX * length, y: y + dirY * length })
      .some((sprite) => sprite.isTile);

  if (!hitsTileWithin(SURFACE_PROBE)) {
    return null;
  }

  let lo = 0;
  let hi = SURFACE_PROBE;

  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) / 2;

    if (hitsTileWithin(mid)) {
      hi = mid;
    } else {
      lo = mid;
    }
  }

  return hi;
}

// closest charge that isn't already counting down, so pressing E again
// starts the next one.
function findClosestCharge(c4, player) {
  let best = null;
  let bestDistance = Infinity;

  for (const charge of c4.group) {
    if (charge.countdown !== null) {
      continue;
    }

    const d = dist(player.x, player.y, charge.x, charge.y);

    if (d < bestDistance) {
      bestDistance = d;
      best = charge;
    }
  }

  return best;
}

function detonate(c4, charge, player, chaser) {
  const x = charge.x;
  const y = charge.y;
  const rotation = charge.rotation;

  charge.delete();
  playSound('explosion');

  const boom = art.blast.clone();
  boom.playing = false;
  boom.frame = 0;
  c4.explosions.push({ x, y, rotation, ani: boom, age: 0 });

  if (!player.inputEnabled) {
    return;
  }

  // ignore item hitboxes so it doesn't stop explosion effect rays
  const ignore = [c4.group];
  if (c4.hitbox) {
    ignore.push(c4.hitbox);
  }

  const result = explode(player, x, y, c4Blast, ignore);

  if (result.hit) {
    damagePlayer(player, c4Blast.damage * result.blastStrength);
  }

  knockbackChaser(chaser, x, y);
}

// draws over map tiles and dan
export function drawC4(c4, player, active = true) {
  if (!c4) {
    return;
  }

  push();
  imageMode(CENTER);

  for (const boom of c4.explosions) {
    push();
    translate(boom.x, boom.y);
    rotate(boom.rotation);
    translate(0.6, -8.7); // device sits below the frame centre in the sheet
    scale(BLAST_SCALE * FRAME_RENDER_SCALE);
    animation(boom.ani, 0, 0);
    pop();
  }

  // art.held.length is 0 until the sheet has loaded.
  // out of uses: updateHeldItem stops moving heldX/heldY, so don't draw it frozen there.
  if (
    active &&
    c4.itemAvailable &&
    player?.inputEnabled &&
    c4.cooldown <= 0 &&
    art.held.length
  ) {
    // flip when aiming left so the device stays upright
    const angle = getHeldRenderAngle(c4);

    push();
    translate(c4.heldX, c4.heldY);
    rotate(cos(angle) < 0 ? angle + 180 : angle);
    translate(0.6, -8.7); // device sits below the frame centre in the sheet
    scale(FRAME_RENDER_SCALE);
    animation(art.held, 0, 0);
    pop();
  }

  pop();
}
