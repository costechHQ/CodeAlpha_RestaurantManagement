const MAX_LINES = 50;
const MAX_QUANTITY = 99;

// Returns an error message, or null when the order is valid
export function validateOrder({ table_id, items }) {
  if (!Number.isInteger(table_id) || table_id < 1) return 'table_id must be a whole number of 1 or more';
  if (!Array.isArray(items) || items.length === 0) return 'items must be a list with at least one item';
  if (items.length > MAX_LINES) return `an order can have at most ${MAX_LINES} different items`;

  for (const item of items) {
    if (item === null || typeof item !== 'object') return 'each item must be an object with menu_item_id and quantity';
    if (!Number.isInteger(item.menu_item_id) || item.menu_item_id < 1) {
      return 'each item needs a menu_item_id that is a whole number of 1 or more';
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > MAX_QUANTITY) {
      return `each item needs a quantity from 1 to ${MAX_QUANTITY}`;
    }
  }
  return null;
}
