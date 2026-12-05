import { addVelocityChange, getProjectedVelocity } from './velocity.js';
import {
  initHeldItem,
  updateHeldItem,
  getHeldRenderAngle,
  destroyHeldItem
} from './heldItem.js';

// launches dan in opposite direction it is facing when it touches the ground

const POGO_IMAGE = 'assets/PogoArms.png';
const ART_SCALE = 0.06; // Adjust to match in-game pixel size
const ART_ANGLE_OFFSET = -45;

const LENGTH = 46; // Dan's center to the bounce collider, px (feet are at 24)
const STICK_THICKNESS = 6;
const STICK_START = 16;
const BOUNCE_SPEED = 10.5; // minimum speed of a bounce in meters/s, jump is 9ish
const BOUNCE_RESTITUTION = 1.25; // what percent of velocity can pogo reflect
const COOLDOWN_SECONDS = 0.15; // stops one landing counting as two bounces
const EQUIP_COOLDOWN_SECONDS = 0.15; // brief lockout when switching to the pogo stick
const FRAME_SECONDS = 1 / 60;
var ANCHOR_OFFSET = 20;

var pogoText = false;

let pogoImg = null;

function getArt() {
  if (!pogoImg) {
    pogoImg = loadImage(POGO_IMAGE);
  }

  return pogoImg;
}

export function createPogo() {
  getArt();

  return initHeldItem(
    {
      touching: false,
      wasActive: false,
      itemAvailable: true,
      cooldown: 0
    },
    {
      initialAngle: 90,
      hitbox: {
        length: LENGTH,
        thickness: STICK_THICKNESS,
        startOffset: STICK_START
      }
    }
  );
}

export function deletePogo(pogo) {
  destroyHeldItem(pogo);
}

export function updatePogo(pogo, player, active, itemInventory = null) {
  if (!pogo || !player) {
    return;
  }

  if (kb.presses('p')) {
  pogoText = true;
  }

  const usable = active && (!itemInventory || itemInventory.canUse('pogo'));
  pogo.itemAvailable = usable;
  player.holdingPogo = usable;
  updateHeldItem(pogo, player, usable);

  pogo.cooldown = Math.max(0, pogo.cooldown - FRAME_SECONDS);

  if (!usable || !player.inputEnabled) {
    pogo.touching = false;
    pogo.wasActive = false;
    return;
  }

  const justEquipped = !pogo.wasActive;
  pogo.wasActive = true;

  const angle = getHeldRenderAngle(pogo);
  const dirX = cos(angle);
  const dirY = sin(angle);

  const wasTouching = pogo.touching;
  pogo.touching = tipTouchesTile(player, dirX, dirY);

  // prevent a free bounce on the equip frame and apply a brief equip lockout (counteracts tig3r's tech)
  if (justEquipped) {
    pogo.cooldown = Math.max(pogo.cooldown, EQUIP_COOLDOWN_SECONDS);
    return;
  }

  // bounce only on first contact, not every frame the tip stays planted.
  if (pogo.touching && !wasTouching && pogo.cooldown <= 0) {
    if (!itemInventory || itemInventory.canUse('pogo')) {
      const bounced = bounce(pogo, player, -dirX, -dirY);
      if (bounced && itemInventory) {
        itemInventory.consumeUse('pogo');
      }
    }
  }
}

function tipTouchesTile(player, dirX, dirY) {
  const hits = world.rayCastAll(
    { x: player.x, y: player.y },
    { x: player.x + dirX * LENGTH, y: player.y + dirY * LENGTH }
  );

  return hits.some((sprite) => sprite.isTile);
}

function bounce(pogo, player, pushX, pushY) {
  const projected = getProjectedVelocity(player);

  const along = projected.x * pushX + projected.y * pushY;

  if (along < BOUNCE_SPEED) {
    const reflectedSpeed = Math.max(BOUNCE_SPEED, -along * BOUNCE_RESTITUTION);

    const change = reflectedSpeed - along;
    addVelocityChange(player, pushX * change, pushY * change);
    pogo.cooldown = COOLDOWN_SECONDS;
    return true;
  }

  pogo.cooldown = COOLDOWN_SECONDS;
  return false;
}

export function drawPogo(pogo, player, active) {
  // out of uses: updateHeldItem stops moving worldX/worldY, so don't draw it frozen there.
  if (!pogo || !player?.inputEnabled || !active || !pogo.itemAvailable) {
    return;
  }

  const angle = getHeldRenderAngle(pogo);
  const img = getArt();
  const anchorX = player.x + cos(angle) * ANCHOR_OFFSET;
  const anchorY = player.y + sin(angle) * ANCHOR_OFFSET;

  push();
  translate(anchorX, anchorY);

  if (pogoText) {
    // text pogo as easter egg
    rotate(angle);
    textSize(15);
    ANCHOR_OFFSET = 30;
    textFont('augiepixel');
    textAlign(CENTER, CENTER);
    noStroke();
    fill(pogo.touching ? color(255, 112, 80) : color(255));
    text('pogo', 0, 0);
  } else if (img?.width) {
    imageMode(CENTER);
    rotate(angle + ART_ANGLE_OFFSET);
    scale(ART_SCALE);
    image(img, 0, 0);
  }

  pop();
}