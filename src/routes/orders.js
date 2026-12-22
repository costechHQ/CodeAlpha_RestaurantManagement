import { Router } from 'express';
import db from '../db.js';
import { requireAdmin } from '../utils/requireAdmin.js';
import { NEXT_STATUSES, ORDER_STATUSES } from '../utils/orderStatus.js';
import { validateOrder } from '../utils/validateOrder.js';

const router = Router();

const findTable = db.query('SELECT id, number FROM dining_tables WHERE id = ?');
const findMenuItem = db.query('SELECT id, name, price_cents, available FROM menu_items WHERE id = ?');
const findStock = db.query('SELECT quantity FROM stock WHERE menu_item_id = ?');
// AND quantity >= ? is a safety net: stock can never go below zero
const takeStock = db.query(`
  UPDATE stock SET quantity = quantity - ?, updated_at = datetime('now')
  WHERE menu_item_id = ? AND quantity >= ?
`);
const insertOrder = db.query('INSERT INTO orders (table_id) VALUES (?) RETURNING id, table_id, status, created_at');
const insertLine = db.query(`
  INSERT INTO order_items (order_id, menu_item_id, quantity, unit_price_cents)
  VALUES (?, ?, ?, ?)
`);

const ORDER_COLUMNS = `
  SELECT o.id, o.table_id, t.number AS table_number, o.status, o.created_at
  FROM orders o
  JOIN dining_tables t ON t.id = o.table_id
`;
// "? IS NULL OR ..." lets one query handle both "all" and "one status"
const listOrders = db.query(`${ORDER_COLUMNS} WHERE ? IS NULL OR o.status = ? ORDER BY o.id`);
const findOrder = db.query(`${ORDER_COLUMNS} WHERE o.id = ?`);
const findLines = db.query(`
  SELECT oi.menu_item_id, m.name, oi.quantity, oi.unit_price_cents,
         oi.quantity * oi.unit_price_cents AS line_total_cents
  FROM order_items oi
  JOIN menu_items m ON m.id = oi.menu_item_id
  WHERE oi.order_id = ?
  ORDER BY oi.id
`);

// the AND status = ? part makes sure nobody changed the order since we read it
const updateStatus = db.query('UPDATE orders SET status = ? WHERE id = ? AND status = ?');
const findQuantities = db.query('SELECT menu_item_id, quantity FROM order_items WHERE order_id = ?');
const putStockBack = db.query(`
  INSERT INTO stock (menu_item_id, quantity) VALUES (?, ?)
  ON CONFLICT (menu_item_id) DO UPDATE SET quantity = quantity + excluded.quantity, updated_at = datetime('now')
`);

// Change the status and, for a cancel, give the stock back, as one unit.
// updateStatus only changes the row if the status is still the one we read, so only
// the first cancel gets changes = 1; a second cancel changes nothing and returns stock never.
const changeStatus = db.transaction((id, from, to) => {
  if (updateStatus.run(to, id, from).changes !== 1) return false;

  if (to === 'cancelled') {
    for (const { menu_item_id, quantity } of findQuantities.all(id)) {
      putStockBack.run(menu_item_id, quantity);
    }
  }
  return true;
});

// add the items and the total to an order row
function withItems(order) {
  const items = findLines.all(order.id);
  const total_cents = items.reduce((sum, line) => sum + line.line_total_cents, 0);
  return { ...order, items, total_cents };
}

// Everything or nothing: if any item is bad or out of stock, no order is saved and no stock is used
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
    // a dish with no stock row counts as 0 left
    const inStock = findStock.get(menuItemId)?.quantity ?? 0;
    if (inStock < quantity) {
      return { status: 409, error: `Not enough ${menuItem.name} in stock (${inStock} left, ${quantity} requested)` };
    }
    lines.push({ menuItem, quantity });
  }

  const order = insertOrder.get(tableId);
  const orderItems = lines.map(({ menuItem, quantity }) => {
    // copy today's price onto the order line, so later price changes don't affect it
    insertLine.run(order.id, menuItem.id, quantity, menuItem.price_cents);
    // reduce stock in the same transaction as the order: both are saved, or neither
    if (takeStock.run(quantity, menuItem.id, quantity).changes !== 1) {
      throw new Error(`Stock for menu item ${menuItem.id} changed while placing the order`);
    }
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

// staff only: all orders, oldest first, optionally only one status
router.get('/api/orders', requireAdmin, (req, res) => {
  const { status } = req.query;

  if (status !== undefined && !ORDER_STATUSES.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${ORDER_STATUSES.join(', ')}` });
  }

  res.json(listOrders.all(status ?? null, status ?? null).map(withItems));
});

router.get('/api/orders/:id', (req, res) => {
  if (!/^\d+$/.test(req.params.id)) {
    return res.status(400).json({ error: 'Order id must be a whole number' });
  }

  const order = findOrder.get(Number(req.params.id));

  if (!order) {
    return res.status(404).json({ error: 'Order not found' });
  }

  res.json(withItems(order));
});

// staff only: move an order along (placed -> preparing -> served -> paid, or cancelled)
router.patch('/api/orders/:id/status', requireAdmin, (req, res) => {
  if (!/^\d+$/.test(req.params.id)) {
    return res.status(400).json({ error: 'Order id must be a whole number' });
  }

  const { status } = req.body ?? {};

  if (!ORDER_STATUSES.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${ORDER_STATUSES.join(', ')}` });
  }

  const id = Number(req.params.id);
  const order = findOrder.get(id);

  if (!order) {
    return res.status(404).json({ error: 'Order not found' });
  }

  if (!NEXT_STATUSES[order.status].includes(status)) {
    const allowed = NEXT_STATUSES[order.status];
    const hint = allowed.length ? `it can only become: ${allowed.join(' or ')}` : 'it is final';
    return res.status(409).json({ error: `Cannot move an order from ${order.status} to ${status}; ${hint}` });
  }

  if (!changeStatus(id, order.status, status)) {
    return res.status(409).json({ error: 'The order was changed by someone else; check its status and try again' });
  }

  res.json(withItems(findOrder.get(id)));
});

export default router;
