const isText = (value) => typeof value === 'string' && value.trim() !== '';

// Returns an error message, or null when the menu item is valid
export function validateMenuItem({ name, description, category, price_cents }) {
  if (!isText(name)) return 'name is required';
  if (!isText(category)) return 'category is required';
  if (description !== undefined && typeof description !== 'string') return 'description must be text';
  if (!Number.isInteger(price_cents) || price_cents < 0) {
    return 'price_cents must be a whole number of cents, 0 or more (1250 = 12.50)';
  }
  return null;
}
