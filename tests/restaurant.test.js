import { test, expect, beforeAll, afterAll } from 'bun:test';

let server;
let base;
const ADMIN_KEY = 'test-admin-key';
const staff = { 'x-admin-key': ADMIN_KEY };

beforeAll(async () => {
  // set before importing the app: db.js opens a throwaway in-memory database
  process.env.DB_PATH = ':memory:';
  process.env.ADMIN_KEY = ADMIN_KEY;
  const { default: app } = await import('../src/server.js');
  server = app.listen(0); // 0 = any free port
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://localhost:${server.address().port}`;
});

afterAll(() => server.close());

const send = (method, path, body, headers = {}) =>
  fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

// helpers that create what a test needs; each test makes its own data
let tableNumber = 0;
async function createTable(seats = 4) {
  const res = await send('POST', '/api/tables', { number: ++tableNumber, seats }, staff);
  return res.json();
}

// every new dish starts with plenty of stock, so orders work; stock tests pass their own amount
async function createMenuItem({ stock = 100, ...overrides } = {}) {
  const item = { name: 'Jollof Rice', category: 'Mains', price_cents: 1250, ...overrides };
  const created = await (await send('POST', '/api/menu', item, staff)).json();
  await send('PUT', `/api/stock/${created.id}`, { quantity: stock }, staff);
  return created;
}

// a time in the future (reservations can't be in the past), e.g. 30 days from now at 18:00 UTC
function futureTime(hour = 18, days = 30) {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  date.setUTCHours(hour, 0, 0, 0);
  return date.toISOString();
}

const reserve = (tableId, reservedAt, partySize = 2) =>
  send('POST', '/api/reservations', {
    table_id: tableId,
    name: 'Ada',
    phone: '+234 801 234 5678',
    party_size: partySize,
    reserved_at: reservedAt,
  });

const order = (tableId, items) => send('POST', '/api/orders', { table_id: tableId, items });
const setStatus = (id, status) => send('PATCH', `/api/orders/${id}/status`, { status }, staff);

// ---------- menu ----------

test('menu changes need the admin key', async () => {
  const body = { name: 'X', category: 'Y', price_cents: 100 };

  expect((await send('POST', '/api/menu', body)).status).toBe(401);
  expect((await send('POST', '/api/menu', body, { 'x-admin-key': 'nope' })).status).toBe(401);
  expect((await send('PATCH', '/api/menu/1', { price_cents: 1 })).status).toBe(401);
});

test('creates a menu item priced in cents', async () => {
  const res = await send('POST', '/api/menu', { name: ' Suya ', category: 'Starters', price_cents: 800 }, staff);
  const item = await res.json();

  expect(res.status).toBe(201);
  expect(item).toMatchObject({ name: 'Suya', category: 'Starters', price_cents: 800, available: true });
});

test('rejects an invalid menu item with 400', async () => {
  const bad = [
    { name: '' },
    { category: undefined },
    { price_cents: 12.5 },
    { price_cents: -1 },
    { price_cents: '100' },
  ];

  for (const overrides of bad) {
    const body = { name: 'X', category: 'Y', price_cents: 100, ...overrides };
    const res = await send('POST', '/api/menu', body, staff);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBeString();
  }
});

test('lists the menu, filters by category and hides unavailable items', async () => {
  const dessert = await createMenuItem({ name: 'Puff puff', category: 'Dessert Test' });
  const hidden = await createMenuItem({ name: 'Hidden dish', category: 'Dessert Test' });
  await send('PATCH', `/api/menu/${hidden.id}`, { available: false }, staff);

  const menu = await (await fetch(`${base}/api/menu?category=dessert test`)).json();

  expect(menu.map((item) => item.id)).toEqual([dessert.id]);
});

test('updates only the fields that are sent', async () => {
  const item = await createMenuItem({ description: 'With chicken' });
  const res = await send('PATCH', `/api/menu/${item.id}`, { price_cents: 1500 }, staff);

  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ name: 'Jollof Rice', description: 'With chicken', price_cents: 1500 });
});

test('rejects bad menu updates', async () => {
  const item = await createMenuItem();

  expect((await send('PATCH', `/api/menu/${item.id}`, {}, staff)).status).toBe(400);
  expect((await send('PATCH', `/api/menu/${item.id}`, { price_cents: 9.99 }, staff)).status).toBe(400);
  expect((await send('PATCH', `/api/menu/${item.id}`, { available: 'no' }, staff)).status).toBe(400);
  expect((await send('PATCH', '/api/menu/abc', { price_cents: 1 }, staff)).status).toBe(400);
  expect((await send('PATCH', '/api/menu/99999', { price_cents: 1 }, staff)).status).toBe(404);
});

// ---------- tables ----------

test('adds and lists tables, and rejects a repeated number', async () => {
  const table = await createTable(6);
  expect(table).toMatchObject({ seats: 6 });

  const list = await (await fetch(`${base}/api/tables`)).json();
  expect(list.some((t) => t.id === table.id)).toBe(true);

  const repeat = await send('POST', '/api/tables', { number: table.number, seats: 2 }, staff);
  expect(repeat.status).toBe(409);

  expect((await send('POST', '/api/tables', { number: 500, seats: 0 }, staff)).status).toBe(400);
  expect((await send('POST', '/api/tables', { number: 501, seats: 2 })).status).toBe(401);
});

// ---------- reservations ----------

test('books a table', async () => {
  const table = await createTable();
  const res = await reserve(table.id, futureTime(18));
  const booking = await res.json();

  expect(res.status).toBe(201);
  expect(booking.code).toBeString();
  expect(booking).toMatchObject({ table_id: table.id, table_number: table.number, party_size: 2 });
});

test('refuses bookings less than 2 hours apart but allows exactly 2 hours', async () => {
  const table = await createTable();
  await reserve(table.id, futureTime(18));

  expect((await reserve(table.id, futureTime(18))).status).toBe(409);
  const clash = new Date(Date.parse(futureTime(19)) + 59 * 60 * 1000).toISOString(); // 19:59
  expect((await reserve(table.id, clash)).status).toBe(409);

  expect((await reserve(table.id, futureTime(20))).status).toBe(201);
  expect((await reserve(table.id, futureTime(16))).status).toBe(201);

  const other = await createTable();
  expect((await reserve(other.id, futureTime(18))).status).toBe(201);
});

test('rejects bad reservations', async () => {
  const table = await createTable(2);

  expect((await reserve(table.id, futureTime(18), 3)).status).toBe(400); // too many people
  expect((await reserve(99999, futureTime(18))).status).toBe(404);
  expect((await reserve(table.id, '2020-01-01T18:00:00Z')).status).toBe(400); // in the past
  expect((await reserve(table.id, '2027-02-30T18:00:00Z')).status).toBe(400); // not a real date
  expect((await send('POST', '/api/reservations', {})).status).toBe(400);
});

test('lists a day of reservations for staff and cancels by code', async () => {
  const table = await createTable();
  const reservedAt = futureTime(18, 45);
  const { code } = await (await reserve(table.id, reservedAt)).json();
  const date = reservedAt.slice(0, 10);

  expect((await send('GET', `/api/reservations?date=${date}`)).status).toBe(401);
  expect((await send('GET', '/api/reservations?date=tomorrow', undefined, staff)).status).toBe(400);

  const list = await (await send('GET', `/api/reservations?date=${date}`, undefined, staff)).json();
  expect(list.some((r) => r.code === code)).toBe(true);

  expect((await send('DELETE', `/api/reservations/${code}`)).status).toBe(204);
  expect((await send('DELETE', `/api/reservations/${code}`)).status).toBe(404);

  // the slot is free again
  expect((await reserve(table.id, reservedAt)).status).toBe(201);
});

// ---------- orders ----------

test('places an order, adds up the total and merges repeated items', async () => {
  const table = await createTable();
  const jollof = await createMenuItem({ price_cents: 1250 });
  const suya = await createMenuItem({ name: 'Suya', price_cents: 800 });

  const res = await order(table.id, [
    { menu_item_id: jollof.id, quantity: 2 },
    { menu_item_id: suya.id, quantity: 1 },
    { menu_item_id: jollof.id, quantity: 1 },
  ]);
  const placed = await res.json();

  expect(res.status).toBe(201);
  expect(placed).toMatchObject({ status: 'placed', table_number: table.number, total_cents: 4550 });
  expect(placed.items).toHaveLength(2);
  expect(placed.items[0]).toMatchObject({ name: 'Jollof Rice', quantity: 3, line_total_cents: 3750 });
});

test('an order keeps the price from when it was placed', async () => {
  const table = await createTable();
  const item = await createMenuItem({ price_cents: 1000 });
  const { id } = await (await order(table.id, [{ menu_item_id: item.id, quantity: 2 }])).json();

  await send('PATCH', `/api/menu/${item.id}`, { price_cents: 9999 }, staff);

  const saved = await (await fetch(`${base}/api/orders/${id}`)).json();
  expect(saved.items[0].unit_price_cents).toBe(1000);
  expect(saved.total_cents).toBe(2000);
});

test('rejects bad orders and saves nothing', async () => {
  const table = await createTable();
  const item = await createMenuItem();
  const hidden = await createMenuItem({ name: 'Off menu' });
  await send('PATCH', `/api/menu/${hidden.id}`, { available: false }, staff);

  expect((await order(table.id, [])).status).toBe(400);
  expect((await order(table.id, [{ menu_item_id: item.id, quantity: 0 }])).status).toBe(400);
  expect((await order(table.id, 'jollof')).status).toBe(400);
  expect((await order(99999, [{ menu_item_id: item.id, quantity: 1 }])).status).toBe(404);
  expect((await order(table.id, [{ menu_item_id: 99999, quantity: 1 }])).status).toBe(404);
  expect((await order(table.id, [{ menu_item_id: hidden.id, quantity: 1 }])).status).toBe(409);

  // one good item and one bad item: the whole order is refused
  const mixed = await order(table.id, [
    { menu_item_id: item.id, quantity: 1 },
    { menu_item_id: 99999, quantity: 1 },
  ]);
  expect(mixed.status).toBe(404);

  const all = await (await send('GET', '/api/orders', undefined, staff)).json();
  expect(all.filter((o) => o.table_id === table.id)).toHaveLength(0);
});

test('views one order and lists orders for staff', async () => {
  const table = await createTable();
  const item = await createMenuItem();
  const { id } = await (await order(table.id, [{ menu_item_id: item.id, quantity: 1 }])).json();

  expect((await fetch(`${base}/api/orders/${id}`)).status).toBe(200);
  expect((await fetch(`${base}/api/orders/99999`)).status).toBe(404);
  expect((await fetch(`${base}/api/orders/abc`)).status).toBe(400);

  expect((await send('GET', '/api/orders')).status).toBe(401);
  expect((await send('GET', '/api/orders?status=lost', undefined, staff)).status).toBe(400);

  const placed = await (await send('GET', '/api/orders?status=placed', undefined, staff)).json();
  expect(placed.some((o) => o.id === id)).toBe(true);
});

test('moves an order through the stages and refuses skipping', async () => {
  const table = await createTable();
  const item = await createMenuItem();
  const { id } = await (await order(table.id, [{ menu_item_id: item.id, quantity: 1 }])).json();

  expect((await setStatus(id, 'served')).status).toBe(409); // can't skip preparing
  expect((await setStatus(id, 'lost')).status).toBe(400);
  expect((await send('PATCH', `/api/orders/${id}/status`, { status: 'preparing' })).status).toBe(401);

  for (const status of ['preparing', 'served', 'paid']) {
    const res = await setStatus(id, status);
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe(status);
  }

  expect((await setStatus(id, 'preparing')).status).toBe(409); // paid is final
  expect((await setStatus(99999, 'paid')).status).toBe(404);
});

test('an order can be cancelled before it is served, not after', async () => {
  const table = await createTable();
  const item = await createMenuItem();
  const first = await (await order(table.id, [{ menu_item_id: item.id, quantity: 1 }])).json();
  const second = await (await order(table.id, [{ menu_item_id: item.id, quantity: 1 }])).json();

  expect((await setStatus(first.id, 'cancelled')).status).toBe(200);
  expect((await setStatus(first.id, 'preparing')).status).toBe(409); // cancelled is final

  await setStatus(second.id, 'preparing');
  await setStatus(second.id, 'served');
  expect((await setStatus(second.id, 'cancelled')).status).toBe(409);
});

// ---------- stock ----------

async function stockOf(menuItemId) {
  const list = await (await send('GET', '/api/stock', undefined, staff)).json();
  return list.find((row) => row.menu_item_id === menuItemId).quantity;
}

test('staff can view and set stock, and bad input is refused', async () => {
  const item = await createMenuItem({ stock: 0 });
  expect(await stockOf(item.id)).toBe(0);

  const set = await send('PUT', `/api/stock/${item.id}`, { quantity: 12 }, staff);
  expect(set.status).toBe(200);
  expect(await set.json()).toMatchObject({ menu_item_id: item.id, quantity: 12 });
  expect(await stockOf(item.id)).toBe(12);

  expect((await send('GET', '/api/stock')).status).toBe(401);
  expect((await send('PUT', `/api/stock/${item.id}`, { quantity: 1 })).status).toBe(401);
  for (const quantity of [-1, 1.5, '5', undefined, 1e30]) {
    expect((await send('PUT', `/api/stock/${item.id}`, { quantity }, staff)).status).toBe(400);
  }
  expect((await send('PUT', '/api/stock/999999', { quantity: 1 }, staff)).status).toBe(404);
  expect(await stockOf(item.id)).toBe(12);
});

test('placing an order lowers stock', async () => {
  const table = await createTable();
  const item = await createMenuItem({ stock: 10 });

  const res = await order(table.id, [
    { menu_item_id: item.id, quantity: 3 },
    { menu_item_id: item.id, quantity: 2 }, // repeated dish: 3 + 2 = 5 in total
  ]);

  expect(res.status).toBe(201);
  expect(await stockOf(item.id)).toBe(5);
});

test('an order is refused when stock is short, and nothing changes', async () => {
  const table = await createTable();
  const plenty = await createMenuItem({ name: 'Plenty', stock: 10 });
  const scarce = await createMenuItem({ name: 'Scarce', stock: 1 });
  const unstocked = await createMenuItem({ name: 'Never stocked', stock: 0 });
  const before = await (await send('GET', '/api/orders', undefined, staff)).json();

  // one dish is fine, the other is short: the whole order must be refused
  const short = await order(table.id, [
    { menu_item_id: plenty.id, quantity: 2 },
    { menu_item_id: scarce.id, quantity: 2 },
  ]);
  expect(short.status).toBe(409);
  expect((await short.json()).error).toContain('Scarce');

  const none = await order(table.id, [{ menu_item_id: unstocked.id, quantity: 1 }]);
  expect(none.status).toBe(409);

  expect(await stockOf(plenty.id)).toBe(10);
  expect(await stockOf(scarce.id)).toBe(1);
  const after = await (await send('GET', '/api/orders', undefined, staff)).json();
  expect(after.length).toBe(before.length);

  // ordering exactly what is left works and takes stock to zero
  expect((await order(table.id, [{ menu_item_id: scarce.id, quantity: 1 }])).status).toBe(201);
  expect(await stockOf(scarce.id)).toBe(0);
  expect((await order(table.id, [{ menu_item_id: scarce.id, quantity: 1 }])).status).toBe(409);
});

test('cancelling an order puts stock back, and a second cancel adds nothing', async () => {
  const table = await createTable();
  const item = await createMenuItem({ stock: 10 });
  const other = await createMenuItem({ name: 'Side', stock: 4 });
  const placed = await (
    await order(table.id, [
      { menu_item_id: item.id, quantity: 4 },
      { menu_item_id: other.id, quantity: 2 },
    ])
  ).json();
  expect(await stockOf(item.id)).toBe(6);
  expect(await stockOf(other.id)).toBe(2);

  expect((await setStatus(placed.id, 'cancelled')).status).toBe(200);
  expect(await stockOf(item.id)).toBe(10);
  expect(await stockOf(other.id)).toBe(4);

  // cancelling again (twice) is refused and does not add stock a second time
  expect((await setStatus(placed.id, 'cancelled')).status).toBe(409);
  expect((await setStatus(placed.id, 'cancelled')).status).toBe(409);
  expect(await stockOf(item.id)).toBe(10);
  expect(await stockOf(other.id)).toBe(4);
});

test('an order that has been served keeps its stock used', async () => {
  const table = await createTable();
  const item = await createMenuItem({ stock: 5 });
  const placed = await (await order(table.id, [{ menu_item_id: item.id, quantity: 2 }])).json();

  await setStatus(placed.id, 'preparing');
  await setStatus(placed.id, 'served');
  expect((await setStatus(placed.id, 'cancelled')).status).toBe(409);
  expect(await stockOf(item.id)).toBe(3);
});
