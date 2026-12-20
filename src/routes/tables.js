import { Router } from 'express';
import db from '../db.js';
import { requireAdmin } from '../utils/requireAdmin.js';
import { validateTable } from '../utils/validateTable.js';

const router = Router();

const listTables = db.query('SELECT * FROM dining_tables ORDER BY number');
const findByNumber = db.query('SELECT id FROM dining_tables WHERE number = ?');
const insertTable = db.query('INSERT INTO dining_tables (number, seats) VALUES (?, ?) RETURNING *');

router.get('/api/tables', (req, res) => {
  res.json(listTables.all());
});

router.post('/api/tables', requireAdmin, (req, res) => {
  const body = req.body ?? {};
  const error = validateTable(body);

  if (error) {
    return res.status(400).json({ error });
  }

  if (findByNumber.get(body.number)) {
    return res.status(409).json({ error: `Table ${body.number} already exists` });
  }

  res.status(201).json(insertTable.get(body.number, body.seats));
});

export default router;
