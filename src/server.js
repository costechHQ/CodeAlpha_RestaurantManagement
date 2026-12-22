import express from 'express';
import './db.js';
import menuRouter from './routes/menu.js';
import tablesRouter from './routes/tables.js';
import reservationsRouter from './routes/reservations.js';
import ordersRouter from './routes/orders.js';
import stockRouter from './routes/stock.js';

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// a test route to prove the server works
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.use(menuRouter);
app.use(tablesRouter);
app.use(reservationsRouter);
app.use(ordersRouter);
app.use(stockRouter);

// express.json() throws on a malformed body: answer with JSON instead of an HTML error page
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body must be valid JSON' });
  }
  next(err);
});

// start listening only when run directly, so tests can import the app
if (import.meta.main) {
  app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
}

export default app;
