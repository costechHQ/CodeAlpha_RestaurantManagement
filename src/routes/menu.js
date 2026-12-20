import { Router } from 'express';
import db from '../db.js';
import { requireAdmin } from '../utils/requireAdmin.js';
import { validateMenuItem, validateMenuUpdate } from '../utils/validateMenuItem.js';

const router = Router();

// "? IS NULL OR ..." lets one query handle both "all" and "one category"
const listAvailable = db.query(`
  SELECT * FROM menu_items
  WHERE available = 1 AND (? IS NULL OR category = ? COLLATE NOCASE)
  ORDER BY category, name
`);
const insertItem = db.query(`
  INSERT INTO menu_items (name, description, category, price_cents)
  VALUES (?, ?, ?, ?)
  RETURNING *
`);

// COALESCE(?, column) keeps the old value when the new one is null (not sent)
const updateItem = db.query(`
  UPDATE menu_items SET
    name = COALESCE(?, name),
    description = COALESCE(?, description),
    category = COALESCE(?, category),
    price_cents = COALESCE(?, price_cents),
    available = COALESCE(?, available)
  WHERE id = ?
  RETURNING *
`);

// SQLite stores true/false as 1/0, so turn it back into a real boolean
const toJson = (item) => ({ ...item, available: item.available === 1 });

router.get('/api/menu', (req, res) => {
  const { category } = req.query;

  if (category !== undefined && typeof category !== 'string') {
    return res.status(400).json({ error: 'category must be a single value' });
  }

  res.json(listAvailable.all(category ?? null, category ?? null).map(toJson));
});

router.post('/api/menu', requireAdmin, (req, res) => {
  const body = req.body ?? {};
  const error = validateMenuItem(body);

  if (error) {
    return res.status(400).json({ error });
  }

  const { name, description = '', category, price_cents } = body;
  const item = insertItem.get(name.trim(), description.trim(), category.trim(), price_cents);

  res.status(201).json(toJson(item));
});

router.patch('/api/menu/:id', requireAdmin, (req, res) => {
  if (!/^\d+$/.test(req.params.id)) {
    return res.status(400).json({ error: 'Menu item id must be a whole number' });
  }

  const body = req.body ?? {};
  const error = validateMenuUpdate(body);

  if (error) {
    return res.status(400).json({ error });
  }

  const { name, description, category, price_cents, available } = body;
  const item = updateItem.get(
    name?.trim() ?? null,
    description?.trim() ?? null,
    category?.trim() ?? null,
    price_cents ?? null,
    available === undefined ? null : Number(available), // true/false -> 1/0
    Number(req.params.id),
  );

  if (!item) {
    return res.status(404).json({ error: 'Menu item not found' });
  }

  res.json(toJson(item));
});

export default router;
