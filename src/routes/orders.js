import { Router } from 'express';
import db from '../db.js';
import { validateOrder } from '../utils/validateOrder.js';

const router = Router();

const findTable = db.query('SELECT id, number FROM dining_tables WHERE id = ?');
const findMenuItem = db.query('SELECT id, name, price_cents, available FROM menu_items WHERE id = ?');
const insertOrder = db.query('INSERT INTO orders (table_id) VALUES (?) RETURNING id, table_id, status, created_at');
const insertLine = db.query(`
  INSERT INTO order_items (order_id, menu_item_id, quantity, unit_price_cents)
  VALUES (?, ?, ?, ?)
`);

// Everything or nothing: if any item is bad, no order is saved
const placeOrder = db.transaction((tableId, items) => {
  const table = findTable.get(tableId);
  if (!table) return { status: 404, error: 'Table not found' };

  // the same dish listed twice becomes one line with the quantities added up
  const quantities = new Map();
  for (const { menu_item_id, quantity } of items) {
    quantities.set(menu_item_id, (quantities.get(menu_item_id) ?? 0) + quantity);
  }

  const lines = [];
  for (const [menuItemId, quantity] of quantities) {
    const menuItem = findMenuItem.get(menuItemId);
    if (!menuItem) return { status: 404, error: `Menu item ${menuItemId} not found` };
    if (!menuItem.available) return { status: 409, error: `${menuItem.name} is not available` };
    lines.push({ menuItem, quantity });
  }

  const order = insertOrder.get(tableId);
  const orderItems = lines.map(({ menuItem, quantity }) => {
    // copy today's price onto the order line, so later price changes don't affect it
    insertLine.run(order.id, menuItem.id, quantity, menuItem.price_cents);
    return {
      menu_item_id: menuItem.id,
      name: menuItem.name,
      quantity,
      unit_price_cents: menuItem.price_cents,
      line_total_cents: menuItem.price_cents * quantity,
    };
  });

  const total_cents = orderItems.reduce((sum, line) => sum + line.line_total_cents, 0);
  return { status: 201, body: { ...order, table_number: table.number, items: orderItems, total_cents } };
});

router.post('/api/orders', (req, res) => {
  const body = req.body ?? {};
  const error = validateOrder(body);

  if (error) {
    return res.status(400).json({ error });
  }

  const result = placeOrder(body.table_id, body.items);

  if (result.error) {
    return res.status(result.status).json({ error: result.error });
  }

  res.status(201).json(result.body);
});

export default router;
