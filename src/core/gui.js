// all buttons and menus
import { getMenuGui } from '../level/registry.js';
import { playSound } from './sound.js';

const FALLBACK_THEME = {
  font: 'Trykker',
  panelAlpha: 0.65,
  panelBg: '#000000',
  panelBorder: '#6e2d2d',
  header: '#a23333',
  textMuted: '#b6a0a0',
  variants: {
    primary: {
      bg: '#a23333',
      hoverBg: '#bf3d3d',
      border: '#6e2d2d',
      hoverBorder: '#a23333',
      text: '#f5ebeb',
      subtext: '#b6a0a0'
    },
    secondary: {
      bg: '#6e2d2d',
      hoverBg: '#8c3939',
      border: '#a23333',
      hoverBorder: '#bf3d3d',
      text: '#b6a0a0',
      subtext: '#968282'
    },
    locked: {
      bg: '#160e0e',
      hoverBg: '#160e0e',
      border: '#381c1c',
      hoverBorder: '#381c1c',
      text: '#6e5e5e',
      subtext: '#524646'
    }
  }
};

function getTheme() {
  const menuTheme = getMenuGui()?.theme;
  return {
    ...FALLBACK_THEME,
    ...menuTheme,
    variants: {
      ...FALLBACK_THEME.variants,
      ...menuTheme?.variants
    }
  };
}

export function resolveGuiX(x) {
  if (typeof x === 'number') return x;
  if (x === 'left') {
    const offset = getMenuGui()?.leftColumnOffset ?? 0;
    return -width / 4 + offset;
  }
  return 0;
}

export function createButton({
  x = 0,
  y = 0,
  width = 168,
  height = 34,
  text = '',
  subtext = '',
  badge = '',
  variant = 'primary',
  disabled = false,
  onClick
}) {
  return {
    x: resolveGuiX(x),
    y,
    width,
    height,
    text,
    subtext,
    badge,
    variant: disabled ? 'locked' : variant,
    disabled,
    onClick,

    hovered: false,
    pressed: false
  };
}

export function buildButtonsFromConfig(buttonConfigs, actionHandlers, { hasNextLevel = true } = {}) {
  return (buttonConfigs ?? [])
    .filter((cfg) => !cfg.requiresNext || hasNextLevel)
    .map((cfg) =>
      createButton({
        x: cfg.x,
        y: !hasNextLevel && typeof cfg.yWhenNoNext === 'number' ? cfg.yWhenNoNext : cfg.y,
        width: cfg.width,
        height: cfg.height,
        text: cfg.text,
        subtext: cfg.subtext ?? '',
        badge: cfg.badge ?? '',
        variant: cfg.variant ?? 'primary',
        disabled: Boolean(cfg.disabled),
        onClick: () => actionHandlers[cfg.action]?.()
      })
    );
}

export function isButtonHovered(btn) {
  if (btn.disabled) return false;

  return (
    mouseX >= btn.x - btn.width / 2 &&
    mouseX <= btn.x + btn.width / 2 &&
    mouseY >= btn.y - btn.height / 2 &&
    mouseY <= btn.y + btn.height / 2
  );
}

export function updateButtons(buttons, focusState = null) {
  let hoveringAny = false;

  for (let i = 0; i < buttons.length; i++) {
    const btn = buttons.at(i);

    btn.hovered = isButtonHovered(btn);

    if (btn.hovered) {
      hoveringAny = true;
      if (focusState) focusState.index = i;

      if (mouse.pressing('left')) {
        btn.pressed = true;
      }

      if (mouse.released('left') && btn.pressed) {
        btn.pressed = false;
        playSound('play');
        btn.onClick?.();
        return true;
      }
    } else {
      btn.pressed = false;
    }
  }

  cursor(hoveringAny ? HAND : ARROW);

  if (focusState && buttons.length > 0) {
    const enabledIndices = buttons
      .map((b, i) => (!b.disabled ? i : -1))
      .filter((i) => i !== -1);

    if (enabledIndices.length > 0) {
      if (!enabledIndices.includes(focusState.index)) {
        focusState.index = enabledIndices.at(0);
      }

      const pos = enabledIndices.indexOf(focusState.index);

      if (kb.presses('down') || kb.presses('s')) {
        focusState.index = enabledIndices.at((pos + 1) % enabledIndices.length);
      } else if (kb.presses('up') || kb.presses('w')) {
        focusState.index = enabledIndices.at(
          (pos - 1 + enabledIndices.length) % enabledIndices.length
        );
      } else if (kb.presses('right') || kb.presses('d')) {
        focusState.index = enabledIndices.at((pos + 1) % enabledIndices.length);
      } else if (kb.presses('left') || kb.presses('a')) {
        focusState.index = enabledIndices.at(
          (pos - 1 + enabledIndices.length) % enabledIndices.length
        );
      } else if (kb.presses('enter')) {
        const activeBtn = buttons.at(focusState.index);
        if (activeBtn) {
          playSound('play');
          activeBtn.onClick?.();
          return true;
        }
      }
    }
  }

  return false;
}

export function drawPanel({
  x = 0,
  y = 0,
  width: w = 350,
  height: h = 290,
  title = '',
  subtitle = ''
} = {}) {
  const { font, panelAlpha, panelBg, panelBorder, header, textMuted } = getTheme();
  const px = resolveGuiX(x);

  push();
  rectMode(CENTER);
  textAlign(CENTER, CENTER);
  textFont('Trykker-Regular');

  drawingContext.globalAlpha = panelAlpha;
  fill(panelBg);
  stroke(panelBorder);
  strokeWeight(2);
  rect(px, y, w, h);

  drawingContext.globalAlpha = 1;

  if (title) {
    noStroke();
    fill(header);
    textSize(24);
    textFont('Trykker-Regular');
    text(title, px, y - h / 2 + 26);
  }

  if (subtitle) {
    noStroke();
    fill(textMuted);
    textSize(12);
    textFont('Trykker-Regular');
    text(subtitle, px, y - h / 2 + 48);
  }

  pop();
}

export function drawButtons(buttons, focusState = null) {
  const theme = getTheme();
  const { font, textMuted, panelBg } = theme;

  push();
  rectMode(CENTER);
  textAlign(CENTER, CENTER);
  textFont(font);

  buttons.forEach((btn, i) => {
    const palette = theme.variants[btn.variant] ?? theme.variants.primary;
    const isFocused = focusState && focusState.index === i && !btn.disabled;
    const isHighlighted = !btn.disabled && (btn.hovered || isFocused);

    fill(isHighlighted ? palette.hoverBg : palette.bg);
    stroke(isHighlighted ? (palette.hoverBorder ?? palette.border) : palette.border);
    strokeWeight(2);
    rect(btn.x, btn.y, btn.width, btn.height);

    if (btn.badge) {
      fill(panelBg);
      stroke(palette.border);
      strokeWeight(1.5);
      rect(btn.x + btn.width / 2 - 20, btn.y - btn.height / 2, 38, 15);

      noStroke();
      fill(textMuted);
      textSize(9);
      textFont('Trykker-Regular');
      text(btn.badge, btn.x + btn.width / 2 - 20, btn.y - btn.height / 2);
    }

    noStroke();
    fill(palette.text);

    if (btn.subtext) {
      textSize(15);
      textFont('Trykker-Regular');
      text(btn.text, btn.x, btn.y - 6);
      fill(palette.subtext);
      textSize(10);
      textFont('Trykker-Regular');
      text(btn.subtext, btn.x, btn.y + 8);
    } else {
      textSize(16);
      textFont('Trykker-Regular');
      text(btn.text, btn.x, btn.y);
    }
  });

  pop();
}
