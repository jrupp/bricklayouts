/*!
 * Copyright (c) 2026 BrickLayouts. All rights reserved.
 */

/**
 * Removes every component built from one of the given MOC aliases. Removing
 * only their textures would leave them naming a missing alias, which throws on
 * import. Group entries are left alone: cleanupGroupDeserialization discards
 * any that end up with no members.
 * @param {Object} layoutData The serialized layout, modified in place
 * @param {Set<string>} aliases
 * @returns {number} How many distinct MOCs were actually dropped
 */
export function stripMocComponents(layoutData, aliases) {
  const dropped = new Set();
  layoutData.layers.forEach((layer) => {
    layer.components = (layer.components || []).filter((component) => {
      if (!aliases.has(component.type)) {
        return true;
      }
      dropped.add(component.type);
      return false;
    });
  });
  return dropped.size;
}
