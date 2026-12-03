import { debugEnabled } from '../core/debug.js';

// crag e. rock (e for evil)
// flies towards dan through walls while spilling physics particles everywhere to make clear it's evilness

const FRAME_SECONDS = 1 / 60;

const CINEMATIC_SECONDS = 10;
const INTRO_START_PARTICLES = 4;
const INTRO_END_PARTICLES = 72;
const ACTIVE_PARTICLE_COUNT = 28;
const PARTICLE_LIFE_SECONDS = 2.2;
const PARTICLE_EMIT_INTERVAL = 0.08;

const KNOCKBACK_RADIUS = 200;
const KNOCKBACK_FORCE = 12;
const STUN_SECONDS = 1.5;

const START_SPEED = 1;
const MAX_SPEED = 4;
const SPEED_GAIN_PER_SECOND = 0.2;
const ANIMATION_FRAME_DELAY = 4;

const SPRITE_FRAME_ASPECT = 1;
const VISUAL_SCALE = 3;

const CHASER_SHEETS = {
  appear: {
    path: 'assets/animations/CragAppear.png',
    frameSize: 512,
    frameCount: 217,
    columns: 15
  },
  move: {
    path: 'assets/animations/CragMove.png',
    frameSize: 512,
    frameCount: 12,
    columns: 4
  },
  hurt: {
    path: 'assets/animations/CragHurt.png',
    frameSize: 512,
    frameCount: 20,
    columns: 5
  }
};

const chaserSheets = {
  appear: null,
  move: null,
  hurt: null
};
let chaserSheetsRequested = false;

export function ensureChaserSheetLoaded() {
  if (chaserSheetsRequested) {
    return;
  }

  chaserSheetsRequested = true;
  for (const [name, settings] of Object.entries(CHASER_SHEETS)) {
    loadImage(settings.path, (loaded) => {
      chaserSheets[name] = loaded;
    });
  }
}

export function createChaser(settings) {
  const sprite = Sprite.withSensor(
    settings.x,
    settings.y,
    settings.width,
    settings.height,
    'kinematic'
  );

  sprite.draw = () => {};
  sprite.ignoreRays = true;
  sprite.isChaser = true;

  return {
    sprite,
    speed: START_SPEED,
    introRemaining: CINEMATIC_SECONDS,
    particles: [],
    particleEmitTimer: 0,
    stunRemaining: 0,
    hurtElapsed: 0,
    age: 0,
    chaseTime: 0,
    facingLeft: false
  };
}

export function deleteChaser(chaser) {
  for (const particle of chaser?.particles ?? []) {
    particle.delete();
  }

  chaser?.sprite.delete();
}

export function updateChaser(chaser, player) {
  if (!chaser || !player) {
    return false;
  }

  const sprite = chaser.sprite;
  chaser.age += FRAME_SECONDS;
  updateParticles(chaser);

  if (chaser.introRemaining > 0) {
    chaser.introRemaining = Math.max(
      0,
      chaser.introRemaining - FRAME_SECONDS
    );
    sprite.vel.x = 0;
    sprite.vel.y = 0;
    emitIntroParticles(chaser);
    return false;
  }

  if (chaser.stunRemaining > 0) {
    chaser.stunRemaining = Math.max(
      0,
      chaser.stunRemaining - FRAME_SECONDS
    );
    chaser.hurtElapsed += FRAME_SECONDS;
    sprite.vel.x *= 0.9;
    sprite.vel.y *= 0.9;
    emitActiveParticles(chaser);
    return false;
  }

  emitActiveParticles(chaser);

  chaser.speed = Math.min(
    MAX_SPEED,
    chaser.speed + SPEED_GAIN_PER_SECOND * FRAME_SECONDS
  );

  const dx = player.x - sprite.x;
  const dy = player.y - sprite.y;
  const distance = Math.sqrt(dx * dx + dy * dy) || 1;

  sprite.vel.x = (dx / distance) * chaser.speed;
  sprite.vel.y = (dy / distance) * chaser.speed;

  if (Math.abs(dx) > 1) {
    chaser.facingLeft = dx < 0;
  }

  chaser.chaseTime += FRAME_SECONDS;

  return overlaps(sprite, player);
}

function emitIntroParticles(chaser) {
  const progress = 1 - chaser.introRemaining / CINEMATIC_SECONDS;
  const desired = Math.floor(
    INTRO_START_PARTICLES +
      progress * (INTRO_END_PARTICLES - INTRO_START_PARTICLES)
  );
  const radius = 10 + progress * 80;
  const amount = Math.min(3, desired - chaser.particles.length);

  emitParticles(chaser, amount, radius);
}

function emitActiveParticles(chaser) {
  chaser.particleEmitTimer += FRAME_SECONDS;

  if (
    chaser.particleEmitTimer < PARTICLE_EMIT_INTERVAL ||
    chaser.particles.length >= ACTIVE_PARTICLE_COUNT
  ) {
    return;
  }

  chaser.particleEmitTimer = 0;
  emitParticles(chaser, 1, 8);
}

function emitParticles(chaser, count, radius) {
  if (count <= 0) {
    return;
  }

  const { sprite } = chaser;

  for (let i = 0; i < count; i++) {
    const angle = random(0, 360);
    const distance = random(radius * 0.7, radius);
    const particle = new Sprite(
      sprite.x + cos(angle) * distance,
      sprite.y + sin(angle) * distance,
      random(2, 5),
      'dynamic'
    );

    particle.color = random() > 0.5 ? '#1e0f25' : '#23101e';
    particle.opacity = random(0.45, 0.9);
    particle.gravityScale = 0.35;
    particle.friction = 0;
    particle.bounciness = 0.2;
    particle.rotationLock = true;
    particle.ignoreRays = true;
    particle.lifeRemaining = PARTICLE_LIFE_SECONDS;
    particle.vel.x = cos(angle) * random(1, 3);
    particle.vel.y = sin(angle) * random(1, 3);
    chaser.particles.push(particle);
  }
}

function updateParticles(chaser) {
  for (const particle of chaser.particles) {
    particle.lifeRemaining -= FRAME_SECONDS;
  }

  const expired = chaser.particles.filter(
    (particle) => particle.lifeRemaining <= 0
  );

  for (const particle of expired) {
    particle.delete();
  }

  chaser.particles = chaser.particles.filter(
    (particle) => particle.lifeRemaining > 0
  );
}

function overlaps(a, b) {
  return (
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 &&
    Math.abs(a.y - b.y) < (a.h + b.h) / 2
  );
}

// dynamite pushes the chaser away and temporarily disables pursuit.
export function knockbackChaser(chaser, blastX, blastY) {
  if (!chaser?.sprite || chaser.introRemaining > 0) {
    return;
  }

  const sprite = chaser.sprite;
  const dx = sprite.x - blastX;
  const dy = sprite.y - blastY;
  const distance = Math.sqrt(dx * dx + dy * dy);

  if (distance > KNOCKBACK_RADIUS) {
    return;
  }

  const strength = 1 - distance / KNOCKBACK_RADIUS;
  const length = distance || 1;
  const impulse = KNOCKBACK_FORCE * strength * strength;

  sprite.vel.x += (dx / length) * impulse;
  sprite.vel.y += (dy / length) * impulse - impulse * 0.35;
  if (chaser.stunRemaining <= 0) {
    chaser.hurtElapsed = 0;
  }
  chaser.stunRemaining = Math.max(
    chaser.stunRemaining,
    STUN_SECONDS * strength
  );
}

export function drawChaser(chaser, player) {
  if (!chaser) {
    return;
  }

  const intro = chaser.introRemaining > 0;
  const hurt = chaser.stunRemaining > 0;
  const requestedSheet = intro ? 'appear' : hurt ? 'hurt' : 'move';
  const sheetName = chaserSheets[requestedSheet]?.width
    ? requestedSheet
    : 'appear';
  const sheet = chaserSheets[sheetName];
  if (!sheet?.width) {
    return;
  }

  const sprite = chaser.sprite;
  const settings = CHASER_SHEETS[sheetName];
  let frameIndex;

  if (sheetName === 'appear') {
    const progress = intro
      ? 1 - chaser.introRemaining / CINEMATIC_SECONDS
      : 1;
    frameIndex = Math.min(
      settings.frameCount - 1,
      Math.max(0, Math.floor(progress * settings.frameCount))
    );
  } else {
    const elapsed = sheetName === 'hurt' ? chaser.hurtElapsed : chaser.chaseTime;
    frameIndex =
      Math.floor(elapsed / (FRAME_SECONDS * ANIMATION_FRAME_DELAY)) %
      settings.frameCount;
  }

  const col = frameIndex % settings.columns;
  const row = Math.floor(frameIndex / settings.columns);
  const sx = col * settings.frameSize;
  const sy = row * settings.frameSize;

  const drawW = sprite.w * VISUAL_SCALE;
  const drawH = drawW * SPRITE_FRAME_ASPECT;

  push();
  translate(sprite.x, sprite.y);
  if (!chaser.facingLeft) {
    scale(-1, 1);
  }
  imageMode(CENTER);
  image(
    sheet,
    0,
    0,
    drawW,
    drawH,
    sx,
    sy,
    settings.frameSize,
    settings.frameSize
  );
  pop();
}
