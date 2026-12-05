// what is level? why is level? how is level? registry knows

import { getMapRows } from './grid.js';
import { INFINITE_USES } from '../core/itemInventory.js';

const registry = new Map();
const groups = new Map();
const EMPTY_TILE_CHARACTERS = new Set([' ', '.']);

const LEVELS_DIR = new URL('../maps/', import.meta.url);

// add all level filenames here
const LEVEL_IDS = [
  'menu',
  'campaign.1',
  'campaign.2',
  'campaign.3',
  'campaign.4',
  'campaign.5',
  'campaign.6'
];

let globalConfig = {};

async function fetchJson(filename) {
  const url = new URL(filename, LEVELS_DIR);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load ${url.href} (${res.status})`);
  }
  return res.json();
}

export async function loadLevels() {
  registry.clear();
  groups.clear();

  globalConfig = await fetchJson('global.json');

  await Promise.all(
    LEVEL_IDS.map(async (id) => {
      const data = await fetchJson(`${id}.json`);
      registerLevel({ ...data, id }, globalConfig);
    })
  );
}

export function registerLevel(level, globals = globalConfig) {
  const rawMap = Array.isArray(level?.tiles?.map)
    ? level.tiles.map.join('\n')
    : level?.tiles?.map;

  const merged = {
    objects: {},
    signs: [],
    intro: null,
    irisIn: false,
    ...globals,
    ...level,
    backdrop: level.backdrop
      ? {
          ...globals.backdrop,
          ...level.backdrop
        }
      : globals.backdrop,
    gui: {
      ...globals.gui,
      ...level.gui,
      theme: {
        ...globals.gui?.theme,
        ...level.gui?.theme,
        variants: {
          ...globals.gui?.theme?.variants,
          ...level.gui?.theme?.variants
        }
      }
    },
    player: {
      ...globals.player,
      ...level.player
    },
    tiles: {
      ...globals.tiles,
      ...level.tiles,
      definitions: {
        ...globals.tiles?.definitions,
        ...level.tiles?.definitions
      },
      map: typeof rawMap === 'string' ? rawMap.replace(/\r\n?/g, '\n') : rawMap
    }
  };

  validateLevel(merged);
  registry.set(merged.id, merged);

  // group by prefix before the first dot, example campaign.1 is in group campaign
  const groupName = merged.id.includes('.')
    ? merged.id.split('.')[0]
    : 'default';

  if (!groups.has(groupName)) {
    groups.set(groupName, []);
  }
  groups.get(groupName).push(merged.id);
}

export function getMenuGui() {
  const menuLevel = registry.get('menu');
  return menuLevel?.gui ?? globalConfig.gui ?? {};
}

export function getLevel(id) {
  const level = registry.get(id);

  if (!level) {
    throw new Error(`Unknown level ID: ${id}`);
  }

  return level;
}

export function listLevelIds() {
  return [...registry.keys()];
}

export function getLevelGroup(groupName) {
  return [...(groups.get(groupName) ?? [])].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
}

export function listLevelGroups() {
  return [...groups.keys()];
}

// check if levels were written correctly (headache saver 3000)
function validateLevel(level) {
  const name = level?.id ?? '(no id)';
  const fail = (message) => {
    throw new Error(`Level "${name}": ${message}`);
  };

  if (!level || typeof level.id !== 'string') fail('missing string "id".');

  if (level.items !== undefined) {
    if (
      !level.items ||
      typeof level.items !== 'object' ||
      Array.isArray(level.items)
    ) {
      fail('"items" must be an object.');
    }

    for (const [itemId, config] of Object.entries(level.items)) {
      if (!itemId.trim()) fail('"items" keys must not be empty.');
      if (!config || typeof config !== 'object' || Array.isArray(config)) {
        fail(`items.${itemId} must be an object.`);
      }
      if (!('uses' in config)) {
        fail(`items.${itemId}.uses is required.`);
      }
      if (
        config.uses !== INFINITE_USES &&
        (!Number.isInteger(config.uses) || config.uses < 0)
      ) {
        fail(
          `items.${itemId}.uses must be a non-negative integer or "infinite".`
        );
      }
    }
  }

  if (!level.tiles) fail('missing "tiles".');
  if (!(level.tiles.size > 0)) fail('tiles.size must be a positive number.');
  if (typeof level.tiles.map !== 'string') fail('tiles.map must be a string.');
  if (!level.tiles.definitions) fail('missing tiles.definitions.');
  if (!level.player?.tile) fail('missing player.tile.');

  const rows = getMapRows(level);

  rows.forEach((row, rowIndex) => {
    [...row].forEach((character, colIndex) => {
      if (
        !EMPTY_TILE_CHARACTERS.has(character) &&
        !(character in level.tiles.definitions)
      ) {
        fail(
          `map has "${character}" at row ${rowIndex}, col ${colIndex} ` +
          'but tiles.definitions has no entry for it.'
        );
      }
    });
  });

  if (level.intro === 'door' && !level.objects?.escapeDoor) {
    fail('intro "door" needs objects.escapeDoor.');
  }
}
