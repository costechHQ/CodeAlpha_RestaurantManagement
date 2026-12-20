import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import db from '../db.js';
import { validateReservation } from '../utils/validateReservation.js';

const router = Router();

// a booking holds its table for 2 hours
const SLOT_MS = 2 * 60 * 60 * 1000;

const findTable = db.query('SELECT id, number, seats FROM dining_tables WHERE id = ?');
// times are stored as fixed-format UTC text, so comparing the text compares the times
const findClash = db.query(`
  SELECT id FROM reservations
  WHERE table_id = ? AND reserved_at > ? AND reserved_at < ?
`);
const insertReservation = db.query(`
  INSERT INTO reservations (table_id, code, name, phone, party_size, reserved_at)
  VALUES (?, ?, ?, ?, ?, ?)
  RETURNING code, table_id, name, phone, party_size, reserved_at, created_at
`);

// check and insert as one unit, so two bookings can't both take the same slot
const book = db.transaction((tableId, name, phone, partySize, reservedAt) => {
  const table = findTable.get(tableId);
  if (!table) return { status: 404, error: 'Table not found' };

  if (partySize > table.seats) {
    return { status: 400, error: `Table ${table.number} only seats ${table.seats}` };
  }

  // booked within 2 hours before or after = overlap (exactly 2 hours apart is fine)
  const time = Date.parse(reservedAt);
  const from = new Date(time - SLOT_MS).toISOString();
  const to = new Date(time + SLOT_MS).toISOString();

  if (findClash.get(tableId, from, to)) {
    return { status: 409, error: `Table ${table.number} is already booked around that time` };
  }

  const reservation = insertReservation.get(tableId, randomUUID(), name, phone, partySize, reservedAt);
  return { status: 201, body: { ...reservation, table_number: table.number } };
});

router.post('/api/reservations', (req, res) => {
  const body = req.body ?? {};
  const error = validateReservation(body);

  if (error) {
    return res.status(400).json({ error });
  }

  const result = book(
    body.table_id,
    body.name.trim(),
    body.phone.trim(),
    body.party_size,
    new Date(body.reserved_at).toISOString(), // store every time in UTC
  );

  if (result.error) {
    return res.status(result.status).json({ error: result.error });
  }

  res.status(201).json(result.body);
});

export default router;
