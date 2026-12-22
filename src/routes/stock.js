import { Router } from 'express';
import db from '../db.js';
import { requireAdmin } from '../utils/requireAdmin.js';

const router = Router();

const MAX_QUANTITY = 1000000;

// LEFT JOIN keeps menu items that have no stock row yet; COALESCE shows them as 0
const listStock = db.query(`
  SELECT m.id AS menu_item_id, m.name, COALESCE(s.quantity, 0) AS quantity
  FROM menu_items m
  LEFT JOIN stock s ON s.menu_item_id = m.id
  ORDER BY m.id
`);
const findStock = db.query(`
  SELECT m.id AS menu_item_id, m.name, COALESCE(s.quantity, 0) AS quantity
  FROM menu_items m
  LEFT JOIN stock s ON s.menu_item_id = m.id
  WHERE m.id = ?
`);
const findMenuItem = db.query('SELECT id FROM menu_items WHERE id = ?');
// upsert: insert a new row, or update the quantity when the item already has one
const saveStock = db.query(`
  INSERT INTO stock (menu_item_id, quantity) VALUES (?, ?)
  ON CONFLICT (menu_item_id) DO UPDATE SET quantity = excluded.quantity, updated_at = datetime('now')
`);

router.get('/api/stock', requireAdmin, (req, res) => {
  res.json(listStock.all());
});

router.put('/api/stock/:menuItemId', requireAdmin, (req, res) => {
  if (!/^\d+$/.test(req.params.menuItemId)) {
    return res.status(400).json({ error: 'Menu item id must be a whole number' });
  }

  const quantity = req.body?.quantity;
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY) {
    return res.status(400).json({ error: `quantity must be a whole number from 0 to ${MAX_QUANTITY}` });
  }

  const menuItemId = Number(req.params.menuItemId);
  if (!findMenuItem.get(menuItemId)) {
    return res.status(404).json({ error: 'Menu item not found' });
  }

  saveStock.run(menuItemId, quantity);
  res.json(findStock.get(menuItemId));
});

export default router;
