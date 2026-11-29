import { getLevel, getLevelGroup, getMenuGui } from '../level/registry.js';
import {
  createButton,
  buildButtonsFromConfig,
  resolveGuiX,
  drawPanel,
  drawButtons
} from './gui.js';

let titleImage = null;
let loadedTitlePath = null;

export function ensureTitleImageLoaded() {
  const logoPath = getMenuGui().main?.logo?.image;
  if (logoPath && loadedTitlePath !== logoPath) {
    titleImage = loadImage(logoPath);
    loadedTitlePath = logoPath;
  }
}

export function drawTitleImage() {
  const logoCfg = getMenuGui().main?.logo;
  if (!logoCfg || !titleImage || !titleImage.width) return;

  const drawW = logoCfg.maxWidth ?? 460;
  const drawH = titleImage.height * (drawW / titleImage.width);
  const logoY = -height / 2 + (logoCfg.topOffset ?? 175);

  push();
  noSmooth();
  imageMode(CENTER);
  image(titleImage, resolveGuiX(logoCfg.x), logoY, drawW, drawH);
  pop();
}

export function buildMainMenuButtons({ onLevelSelect, onContinue }) {
  const mainCfg = getMenuGui().main ?? {};
  return buildButtonsFromConfig(mainCfg.buttons, {
    levelSelect: onLevelSelect,
    continue: onContinue
  });
}

export function buildLevelSelectButtons({ onSelectLevel, onBack }) {
  const selectCfg = getMenuGui().levelSelect ?? {};
  const grid = selectCfg.grid ?? {};
  const backCfg = selectCfg.backButton ?? {};
  const campaignIds = getLevelGroup('campaign');

  const gridCenterX = resolveGuiX(grid.x ?? 'left');
  const cols = grid.cols ?? 3;
  const btnW = grid.buttonWidth ?? 96;
  const btnH = grid.buttonHeight ?? 44;
  const gapX = grid.gapX ?? 8;
  const gapY = grid.gapY ?? 8;
  const startX = gridCenterX - ((cols - 1) * (btnW + gapX)) / 2;
  const startY = grid.startY ?? -35;

  const buttons = campaignIds.map((levelId, i) => {
    const levelData = getLevel(levelId);
    const col = i % cols;
    const row = Math.floor(i / cols);

    return createButton({
      x: startX + col * (btnW + gapX),
      y: startY + row * (btnH + gapY),
      width: btnW,
      height: btnH,
      text: `LEVEL ${i + 1}`,
      subtext: levelData.title ?? levelId,
      variant: 'primary',
      onClick: () => onSelectLevel(levelId)
    });
  });

  buttons.push(
    createButton({
      x: backCfg.x ?? 'left',
      y: backCfg.y ?? 110,
      width: backCfg.width ?? 115,
      height: backCfg.height ?? 30,
      text: backCfg.text ?? '← BACK',
      variant: backCfg.variant ?? 'secondary',
      onClick: onBack
    })
  );

  return buttons;
}

export function buildPauseButtons({ onResume, onRestart, onMenu }) {
  return buildButtonsFromConfig(getMenuGui().pause?.buttons, {
    resume: onResume,
    restart: onRestart,
    menu: onMenu
  });
}

export function buildCompleteButtons(nextLevelId, { onNextLevel, onRestart, onLevelSelect }) {
  return buildButtonsFromConfig(
    getMenuGui().complete?.buttons,
    {
      nextLevel: onNextLevel,
      restart: onRestart,
      levelSelect: onLevelSelect
    },
    { hasNextLevel: Boolean(nextLevelId) }
  );
}

export function drawMenuOverlay(panelCfg, buttons, focusState, subtitleOverride = null) {
  if (panelCfg) {
    drawPanel(
      subtitleOverride ? { ...panelCfg, subtitle: subtitleOverride } : panelCfg
    );
  }
  drawButtons(buttons, focusState);
}
