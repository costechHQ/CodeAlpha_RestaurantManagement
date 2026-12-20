import { Router } from 'express';
import db from '../db.js';
import { requireAdmin } from '../utils/requireAdmin.js';
import { validateMenuItem } from '../utils/validateMenuItem.js';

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

export default router;
