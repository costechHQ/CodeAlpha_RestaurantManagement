# CodeAlpha Restaurant Management System

A JSON API for running a restaurant: staff manage the menu and the tables, staff track stock, guests book tables, and orders move from the kitchen to the bill. Built for the CodeAlpha Backend Development internship.

## Tech stack

- [Bun](https://bun.com) (runtime and test runner)
- Express 5
- SQLite through `bun:sqlite`

## Install and run

```bash
bun install
```

Staff actions need an admin key. Put one in a `.env` file in the project folder (git ignores it). In PowerShell:

```powershell
Set-Content .env "ADMIN_KEY=$(bun -e 'console.log(crypto.randomUUID())')" -Encoding ascii
```

Then start the server:

```bash
bun run dev     # restarts on file changes
bun run start   # runs once
```

The API is at <http://localhost:3000>. Set `PORT` to use another port. The database file `restaurant.db` is created on first run, in the project folder. An older `restaurant.db` keeps all its data; the new `stock` table is added when the server starts.

## How it works

- **Staff key:** endpoints marked *(staff)* need the key from `.env` in an `x-admin-key` header. If `ADMIN_KEY` is not set, nobody can use them. Everything else is open.
- **Money:** prices are whole cents (`1250` means 12.50), so there are no rounding errors. Send and receive `price_cents`, never decimals.
- **Order prices:** an order keeps the price from the moment it was placed. Changing the menu later does not change old orders.
- **Stock:** staff set how many of each dish are left. Placing an order checks the stock and uses it up, in the same step as saving the order. If any dish is short, the whole order is refused and nothing changes. Cancelling an order gives its stock back, once only. A dish that was never given a stock amount counts as 0, so set stock before taking orders.
- **Hiding, not deleting:** staff set `available` to `false` to take a dish off the menu. Old orders still show it.
- **Reservations:** each booking holds its table for 2 hours. Two bookings on the same table less than 2 hours apart clash (exactly 2 hours apart is fine). The party must fit the table's seats, and the time must be in the future.
- **Reservation code:** booking returns a private `code`. Whoever has it can cancel that booking, so guests need no account. Keep it safe.
- **Order stages:** `placed` → `preparing` → `served` → `paid`. An order can be `cancelled` while `placed` or `preparing`. `paid` and `cancelled` are final, and stages cannot be skipped.
- **Times:** send a date, time and timezone, like `2027-06-12T18:00:00Z` or `2027-06-12T19:00+01:00`. Times are stored and returned in UTC, and a "day" means a UTC day.

## Endpoints

The examples use Git Bash syntax and assume your key is in `$KEY`:

```bash
KEY=$(grep ADMIN_KEY .env | cut -d= -f2 | tr -d '\r')
```

Ids, codes and dates will differ on your machine. Errors always look like `{ "error": "message" }`. A request body that is not valid JSON gets `400`, and a missing or wrong staff key gets `401` `{ "error": "A valid admin key is required" }`.

### `GET /health`

```bash
curl http://localhost:3000/health
```

`200` `{ "status": "ok" }`

### Menu

#### `GET /api/menu`

Lists the available items, sorted by category and name. Add `?category=Mains` to show one category (any capitals).

```bash
curl "http://localhost:3000/api/menu?category=mains"
```

`200`

```json
[
  {
    "id": 1,
    "name": "Jollof Rice",
    "description": "With chicken",
    "category": "Mains",
    "price_cents": 1250,
    "available": true,
    "created_at": "2026-12-20 17:10:50"
  }
]
```

#### `POST /api/menu` *(staff)*

```bash
curl -X POST http://localhost:3000/api/menu \
  -H 'Content-Type: application/json' \
  -H "x-admin-key: $KEY" \
  -d '{"name":"Jollof Rice","description":"With chicken","category":"Mains","price_cents":1250}'
```

`201` the new item, in the shape above. `name`, `category` and `price_cents` are required.
`400` if a field is missing or `price_cents` is not a whole number of 0 or more, for example `{ "error": "price_cents must be a whole number of cents, 0 or more (1250 = 12.50)" }`.

#### `PATCH /api/menu/:id` *(staff)*

Send only the fields to change: `name`, `description`, `category`, `price_cents`, `available`.

```bash
curl -X PATCH http://localhost:3000/api/menu/1 \
  -H 'Content-Type: application/json' \
  -H "x-admin-key: $KEY" \
  -d '{"price_cents":1500,"available":false}'
```

`200` the updated item. `400` for an empty body or a bad value or id. `404` `{ "error": "Menu item not found" }`.

### Tables

#### `GET /api/tables`

```bash
curl http://localhost:3000/api/tables
```

`200` the tables, sorted by number:

```json
[{ "id": 1, "number": 5, "seats": 4 }]
```

#### `POST /api/tables` *(staff)*

`number` is the label on the table, `id` is what the other endpoints use as `table_id`.

```bash
curl -X POST http://localhost:3000/api/tables \
  -H 'Content-Type: application/json' \
  -H "x-admin-key: $KEY" \
  -d '{"number":5,"seats":4}'
```

`201` `{ "id": 1, "number": 5, "seats": 4 }`
`400` for a bad number or seats. `409` `{ "error": "Table 5 already exists" }`.

### Reservations

#### `POST /api/reservations`

```bash
curl -X POST http://localhost:3000/api/reservations \
  -H 'Content-Type: application/json' \
  -d '{"table_id":1,"name":"Ada Obi","phone":"+234 801 234 5678","party_size":2,"reserved_at":"2027-06-12T18:00:00Z"}'
```

`201`

```json
{
  "code": "15a098d8-f369-46f1-aaa2-bebf04b482f7",
  "table_id": 1,
  "name": "Ada Obi",
  "phone": "+234 801 234 5678",
  "party_size": 2,
  "reserved_at": "2027-06-12T18:00:00.000Z",
  "created_at": "2026-12-20 17:14:49",
  "table_number": 5
}
```

Save the `code` to cancel later. (Use a date in the future, or you get a `400`.)

- `400` for a missing or invalid field, a time in the past, or a party bigger than the table, for example `{ "error": "Table 5 only seats 4" }`.
- `404` `{ "error": "Table not found" }`.
- `409` `{ "error": "Table 5 is already booked around that time" }`.

#### `GET /api/reservations` *(staff)*

All bookings, earliest first, with phone numbers. Add `?date=2027-06-12` for one day.

```bash
curl -H "x-admin-key: $KEY" "http://localhost:3000/api/reservations?date=2027-06-12"
```

`200` an array of bookings (the same fields as above). `400` if `date` is not a real date like `2027-06-12`.

#### `DELETE /api/reservations/:code`

Cancels a booking and frees the table for that time.

```bash
curl -X DELETE http://localhost:3000/api/reservations/15a098d8-f369-46f1-aaa2-bebf04b482f7
```

`204` with no body. `404` `{ "error": "Reservation not found" }`.

### Orders

#### `POST /api/orders`

Each item is a menu item and a quantity from 1 to 99. The same item listed twice is added up.

```bash
curl -X POST http://localhost:3000/api/orders \
  -H 'Content-Type: application/json' \
  -d '{"table_id":1,"items":[{"menu_item_id":1,"quantity":2},{"menu_item_id":2,"quantity":1}]}'
```

`201`

```json
{
  "id": 1,
  "table_id": 1,
  "status": "placed",
  "created_at": "2026-12-20 17:18:12",
  "table_number": 5,
  "items": [
    { "menu_item_id": 1, "name": "Jollof Rice", "quantity": 2, "unit_price_cents": 1250, "line_total_cents": 2500 },
    { "menu_item_id": 2, "name": "Suya", "quantity": 1, "unit_price_cents": 800, "line_total_cents": 800 }
  ],
  "total_cents": 3300
}
```

- `400` for a missing table, an empty or invalid item list, or a bad quantity.
- `404` if the table or a menu item does not exist, for example `{ "error": "Menu item 99 not found" }`.
- `409` if an item is not available, for example `{ "error": "Chapman is not available" }`.
- `409` if there is not enough stock, for example `{ "error": "Not enough Suya in stock (1 left, 2 requested)" }`. A dish with no stock amount counts as 0 left.
- If any item fails, no order is saved at all and no stock is used.

#### `GET /api/orders/:id`

```bash
curl http://localhost:3000/api/orders/1
```

`200` the order, in the shape above. `404` `{ "error": "Order not found" }`. `400` if the id is not a number.

#### `GET /api/orders` *(staff)*

All orders, oldest first. Add `?status=placed` (or `preparing`, `served`, `paid`, `cancelled`) to filter.

```bash
curl -H "x-admin-key: $KEY" "http://localhost:3000/api/orders?status=placed"
```

`200` an array of orders. `400` for an unknown status.

#### `PATCH /api/orders/:id/status` *(staff)*

```bash
curl -X PATCH http://localhost:3000/api/orders/1/status \
  -H 'Content-Type: application/json' \
  -H "x-admin-key: $KEY" \
  -d '{"status":"preparing"}'
```

`200` the updated order. Moving an order to `cancelled` also puts its dishes back into stock. A second cancel is refused with `409`, so stock is never added twice.
`400` for an unknown status. `404` if the order does not exist.
`409` if the move is not allowed, for example `{ "error": "Cannot move an order from placed to served; it can only become: preparing or cancelled" }`.

### Stock

#### `GET /api/stock` *(staff)*

Every menu item with how many are left. Items with no stock amount yet show `0`.

```bash
curl -H "x-admin-key: $KEY" http://localhost:3000/api/stock
```

`200`

```json
[
  { "menu_item_id": 1, "name": "Jollof Rice", "quantity": 20 },
  { "menu_item_id": 2, "name": "Suya", "quantity": 1 }
]
```

#### `PUT /api/stock/:menuItemId` *(staff)*

Sets the amount left for a dish (it replaces the old amount, it does not add to it). `quantity` is a whole number from 0 to 1000000.

```bash
curl -X PUT http://localhost:3000/api/stock/1 \
  -H 'Content-Type: application/json' \
  -H "x-admin-key: $KEY" \
  -d '{"quantity":20}'
```

`200` `{ "menu_item_id": 1, "name": "Jollof Rice", "quantity": 20 }`
`400` for a quantity that is negative, not a whole number or too big: `{ "error": "quantity must be a whole number from 0 to 1000000" }`. `404` `{ "error": "Menu item not found" }`.

An order that is too big for the stock:

```bash
curl -X POST http://localhost:3000/api/orders \
  -H 'Content-Type: application/json' \
  -d '{"table_id":1,"items":[{"menu_item_id":1,"quantity":2},{"menu_item_id":2,"quantity":2}]}'
```

`409` `{ "error": "Not enough Suya in stock (1 left, 2 requested)" }`. No order is saved and the Jollof Rice stock is untouched.

## Tests

```bash
bun test
```

The tests use an in-memory database and their own admin key, so your `restaurant.db` and `.env` are not used.

## Project layout

```
src/server.js          Express app
src/db.js              SQLite connection and tables
src/routes/            menu, stock, tables, reservations and orders routes
src/utils/             admin check, input validation, order stages
tests/                 bun tests
```
