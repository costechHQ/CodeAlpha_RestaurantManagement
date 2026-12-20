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

// Same checks for an update, but every field is optional (send only what changes).
// Returns an error message, or null when the update is valid
export function validateMenuUpdate(body) {
  const { name, description, category, price_cents, available } = body;

  if (
    name === undefined && description === undefined && category === undefined &&
    price_cents === undefined && available === undefined
  ) {
    return 'send at least one of: name, description, category, price_cents, available';
  }

  if (name !== undefined && !isText(name)) return 'name must be text that is not empty';
  if (category !== undefined && !isText(category)) return 'category must be text that is not empty';
  if (description !== undefined && typeof description !== 'string') return 'description must be text';
  if (price_cents !== undefined && (!Number.isInteger(price_cents) || price_cents < 0)) {
    return 'price_cents must be a whole number of cents, 0 or more (1250 = 12.50)';
  }
  if (available !== undefined && typeof available !== 'boolean') return 'available must be true or false';
  return null;
}
