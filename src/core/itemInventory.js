export const INFINITE_USES = 'infinite';

const DEFAULT_ITEMS = {
  dynamite: { uses: INFINITE_USES },
  pogo: { uses: INFINITE_USES },
  c4: { uses: INFINITE_USES}
};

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
