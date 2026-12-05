import {
  loadLevel,
  unloadLevel,
  updateLevel,
  drawLevel,
  drawLevelOverlay
} from '../level/level.js';
import { getLevelGroup, getMenuGui } from '../level/registry.js';

import { hudText, drawHealth, drawInventory } from './hud.js';
import {
  formatClock,
  tickClock,
  getClock,
  resetClock
} from './clock.js';
import { updateButtons, resolveGuiX } from './gui.js';
import {
  ensureTitleImageLoaded,
  drawTitleImage,
  buildMainMenuButtons,
  buildLevelSelectButtons,
  buildPauseButtons,
  buildCompleteButtons,
  drawMenuOverlay
} from './menus.js';
import { setCameraOffset, snapCamera } from './camera.js';

import { playMusic, stopMusic } from './music.js';
import { game } from './game.js';

function applyMenuCamera() {
  const camOffset = getMenuGui().cameraOffset ?? { x: 115, y: 0 };
  setCameraOffset(camOffset.x, camOffset.y);
  snapCamera();
}

let menuButtons = [];
let menuFocus = { index: 0 };

const menu = {
  async enter() {
    if (game.activeLevelId !== 'menu') {
      await loadLevel('menu', game);
      ensureTitleImageLoaded();
      await loadAll();
      playMusic('chill');
    }

    applyMenuCamera();
    menuFocus = { index: 0 };
    menuButtons = buildMainMenuButtons({
      onLevelSelect: () => setState('levelSelect'),
      onContinue: () => {
        const firstLevel = getLevelGroup('campaign').at(0) ?? 'campaign.1';
        startCampaignLevel(firstLevel);
      }
    });
  },

  update() {
    updateLevel(game);
    updateButtons(menuButtons, menuFocus);
  },

  draw() {
    drawLevel(game);
  },

  hud() {
    const mainCfg = getMenuGui().main ?? {};
    drawLevelOverlay(game, false);
    drawTitleImage();
    drawMenuOverlay(mainCfg.panel, menuButtons, menuFocus);

    if (mainCfg.hint) {
      hudText(
        mainCfg.hint.text,
        resolveGuiX(mainCfg.hint.x),
        height / 2 - (mainCfg.hint.bottomOffset ?? 28),
        mainCfg.hint.size ?? 12
      );
    }
  },

  exit() {
    setCameraOffset(0, 0);
    cursor(ARROW);
  }
};

let levelSelectButtons = [];
let levelSelectFocus = { index: 0 };

const levelSelect = {
  async enter() {
    if (game.activeLevelId !== 'menu') {
      await loadLevel('menu', game);
      await loadAll();
    }

    applyMenuCamera();
    levelSelectFocus = { index: 0 };
    levelSelectButtons = buildLevelSelectButtons({
      onSelectLevel: (levelId) => startCampaignLevel(levelId),
      onBack: () => setState('menu')
    });
  },

  update() {
    updateLevel(game);

    if (kb.presses('escape')) {
      setState('menu');
      return;
    }

    updateButtons(levelSelectButtons, levelSelectFocus);
  },

  draw() {
    drawLevel(game);
  },

  hud() {
    drawLevelOverlay(game, false);
    drawMenuOverlay(getMenuGui().levelSelect?.panel, levelSelectButtons, levelSelectFocus);
  },

  exit() {
    setCameraOffset(0, 0);
    cursor(ARROW);
  }
};

let selectedCampaignId = 'campaign.1';
let isPaused = false;
let pauseButtons = [];
let pauseFocus = { index: 0 };

function openPause() {
  isPaused = true;
  pauseFocus = { index: 0 };
  cursor(ARROW);

  pauseButtons = buildPauseButtons({
    onResume: () => {
      isPaused = false;
    },
    onRestart: () => {
      isPaused = false;
      setState('play');
    },
    onMenu: () => {
      isPaused = false;
      setState('menu');
    }
  });
}

const play = {
  async enter() {
    isPaused = false;
    setCameraOffset(0, 0);
    await loadLevel(selectedCampaignId, game);
    await loadAll();
    resetClock();
    stopMusic();
  },

  update() {
    if (game.entrance?.phase === 'done' && kb.presses('escape')) {
      if (isPaused) {
        isPaused = false;
      } else {
        openPause();
      }
      return;
    }

    if (isPaused) {
      updateButtons(pauseButtons, pauseFocus);
      return;
    }

    const result = updateLevel(game);

    if (game.chaseStarted) {
      tickClock();
    }

    if (result === 'complete') {
      const campaign = getLevelGroup('campaign');
      const idx = campaign.indexOf(selectedCampaignId);
      game.nextLevelId = idx !== -1 ? (campaign.at(idx + 1) ?? null) : null;
      setState('complete');
      return;
    }

    if (result === 'dead') {
      setState('play');
      return;
    }
  },

  draw() {
    drawLevel(game);
  },

  hud() {
    drawLevelOverlay(game, !isPaused);
    drawHealth(game.player);
    drawInventory(game.selectedItem, game.itemInventory);

    if (game.chaseStarted) {
      hudText('CRAG INCOMING', 0, -height / 2 + 40);
      hudText(formatClock(getClock()), 0, -height / 2 + 70);
    }

    if (isPaused) {
      drawMenuOverlay(getMenuGui().pause?.panel, pauseButtons, pauseFocus);
    }
  },

  exit() {
    isPaused = false;
    cursor(ARROW);
    unloadLevel(game);
  }
};

let completeButtons = [];
let completeFocus = { index: 0 };

const complete = {
  enter() {
    cursor(ARROW);
    completeFocus = { index: 0 };
    completeButtons = buildCompleteButtons(game.nextLevelId, {
      onNextLevel: () => startCampaignLevel(game.nextLevelId),
      onRestart: () => setState('play'),
      onLevelSelect: () => setState('levelSelect')
    });
  },

  update() {
    updateButtons(completeButtons, completeFocus);
  },

  draw() {
    background('#0a0605');
  },

  hud() {
    drawMenuOverlay(
      getMenuGui().complete?.panel,
      completeButtons,
      completeFocus,
      `TIME: ${formatClock(getClock())}`
    );
  },

  exit() {
    cursor(ARROW);
  }
};

const states = {
  menu,
  levelSelect,
  play,
  complete
};

let currentState = null;

export function startCampaignLevel(levelId) {
  selectedCampaignId = levelId;
  setState('play');
}

export async function setState(nextState) {
  const next = states[nextState];

  if (!next) {
    throw new Error(`Unknown state: ${nextState}`);
  }

  currentState?.exit?.();

  currentState = next;
  await currentState.enter?.();
}

export function updateState() {
  currentState?.update?.();
}

export function drawState() {
  currentState?.draw?.();
}

export function drawStateHud() {
  currentState?.hud?.();
}