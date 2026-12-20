// Middleware: lets the request through only with the right x-admin-key header
export function requireAdmin(req, res, next) {
  const adminKey = process.env.ADMIN_KEY; // Bun loads .env by itself

  // with no key configured, refuse everyone
  if (!adminKey || req.get('x-admin-key') !== adminKey) {
    return res.status(401).json({ error: 'A valid admin key is required' });
  }

  next();
}
