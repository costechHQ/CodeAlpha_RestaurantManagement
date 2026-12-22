import { Database } from 'bun:sqlite';
import { join } from 'node:path';

// tests set DB_PATH so they never touch the real database
const db = new Database(process.env.DB_PATH || join(import.meta.dir, '../restaurant.db'), { create: true });

// SQLite ignores foreign keys unless this is switched on
db.run('PRAGMA foreign_keys = ON');

// prices are whole cents (1250 = 12.50), so there are no rounding errors
db.run(`
  CREATE TABLE IF NOT EXISTS menu_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL,
    price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
    available INTEGER NOT NULL DEFAULT 1 CHECK (available IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

// "tables" is a SQL keyword, so this one is called dining_tables
db.run(`
  CREATE TABLE IF NOT EXISTS dining_tables (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number INTEGER NOT NULL UNIQUE,
    seats INTEGER NOT NULL CHECK (seats > 0)
  )
`);

db.run(`
  CREATE TABLE IF NOT EXISTS reservations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    table_id INTEGER NOT NULL REFERENCES dining_tables(id),
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    party_size INTEGER NOT NULL CHECK (party_size > 0),
    reserved_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

// speeds up the "is this table free at this time?" check
db.run('CREATE INDEX IF NOT EXISTS idx_reservations_table_time ON reservations (table_id, reserved_at)');

db.run(`
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    table_id INTEGER NOT NULL REFERENCES dining_tables(id),
    status TEXT NOT NULL DEFAULT 'placed'
      CHECK (status IN ('placed', 'preparing', 'served', 'paid', 'cancelled')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

// unit_price_cents is a copy of the price at order time, so later menu changes don't alter old orders
db.run(`
  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    menu_item_id INTEGER NOT NULL REFERENCES menu_items(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0)
  )
`);

// how many of each menu item the kitchen has left; one row per item.
// A menu item with no row here counts as 0 in stock.
// CREATE TABLE IF NOT EXISTS leaves old data alone, so an existing restaurant.db keeps working
db.run(`
  CREATE TABLE IF NOT EXISTS stock (
    menu_item_id INTEGER PRIMARY KEY REFERENCES menu_items(id),
    quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

export default db;
