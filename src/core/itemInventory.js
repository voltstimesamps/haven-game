export const INFINITE_USES = 'infinite';

// every item in the game, in slot order. key is the number key that selects it.
export const ITEM_DEFS = [
  { id: 'dynamite', key: '1', label: 'DYNAMITE' },
  { id: 'pogo', key: '2', label: 'POGO' },
  { id: 'c4', key: '3', label: 'C4' }
];

// levels without an "items" block get every item with infinite uses
const DEFAULT_ITEMS = Object.fromEntries(
  ITEM_DEFS.map((def) => [def.id, { uses: INFINITE_USES }])
);

// the defs this inventory actually has, in slot order
export function getAvailableItems(inventory) {
  if (!inventory) {
    return [];
  }

  const owned = inventory.getItemIds();
  return ITEM_DEFS.filter((def) => owned.includes(def.id));
}

export function createItemInventory(items) {
  const usesByItem = new Map(
    Object.entries(items ?? DEFAULT_ITEMS).map(([itemId, config]) => [
      itemId,
      config.uses
    ])
  );

  const canUse = (itemId) => {
    const uses = usesByItem.get(itemId);
    return uses === INFINITE_USES || (Number.isInteger(uses) && uses > 0);
  };

  return {
    getItemIds() {
      return [...usesByItem.keys()];
    },

    getUses(itemId) {
      return usesByItem.get(itemId);
    },

    canUse,

    consumeUse(itemId) {
      if (!canUse(itemId)) {
        return false;
      }

      const uses = usesByItem.get(itemId);
      if (uses !== INFINITE_USES) {
        usesByItem.set(itemId, uses - 1);
      }
      return true;
    }
  };
}
