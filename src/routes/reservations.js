import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import db from '../db.js';
import { isDateTime } from '../utils/isDateTime.js';
import { requireAdmin } from '../utils/requireAdmin.js';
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

// substr(..., 1, 10) is the UTC date part of the stored time, e.g. 2027-01-10
const listReservations = db.query(`
  SELECT r.code, r.table_id, t.number AS table_number, r.name, r.phone, r.party_size, r.reserved_at, r.created_at
  FROM reservations r
  JOIN dining_tables t ON t.id = r.table_id
  WHERE ? IS NULL OR substr(r.reserved_at, 1, 10) = ?
  ORDER BY r.reserved_at, r.id
`);
const deleteByCode = db.query('DELETE FROM reservations WHERE code = ?');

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

// staff only: the bookings (with phone numbers) for one day, or all of them
router.get('/api/reservations', requireAdmin, (req, res) => {
  const { date } = req.query;

  if (date !== undefined && (typeof date !== 'string' || !isDateTime(`${date}T00:00Z`))) {
    return res.status(400).json({ error: 'date must be a real date like 2027-01-10' });
  }

  res.json(listReservations.all(date ?? null, date ?? null));
});

// the private code is the only thing needed to cancel, so no key
router.delete('/api/reservations/:code', (req, res) => {
  const { changes } = deleteByCode.run(req.params.code);

  if (changes === 0) {
    return res.status(404).json({ error: 'Reservation not found' });
  }

  res.status(204).end();
});

export default router;
