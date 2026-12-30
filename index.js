require('dotenv').config();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { body, param, query, validationResult } = require('express-validator');
const Database = require('better-sqlite3');

const { applySecurityMiddleware, authLimiter, orderLimiter } = require('./middleware/security');
const { requireAdmin, requireRole, COOKIE_NAME } = require('./middleware/auth');

const app = express();
const PORT = Number(process.env.PORT || 4000);
const SITE_URL = (process.env.SITE_URL || 'http://localhost:' + PORT).replace(/\/$/, '');
const WHATSAPP_NUMBER = process.env.WHATSAPP_BUSINESS_NUMBER || '919957557127';

// Database connection
const dbPath = process.env.SQLITE_DB_PATH || path.join(__dirname, '../data/abjuna_mobix.sqlite');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new Database(dbPath);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

// Secure upload directory & strict MIME filter
const uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, '../uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
      const ext = file.mimetype === 'image/png' ? '.png' : file.mimetype === 'image/webp' ? '.webp' : '.jpg';
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: Number(process.env.MAX_UPLOAD_MB || 4) * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, ALLOWED_MIME.has(file.mimetype)),
});

applySecurityMiddleware(app);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Static assets
app.use('/uploads', express.static(uploadDir, { maxAge: '7d', index: false }));
app.use(express.static(path.join(__dirname, '../public'), { maxAge: '1d' }));

function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ error: 'Validation failed', details: errors.array() });
  }
  next();
}

function hydrateProduct(row) {
  if (!row) return null;
  const images = db.prepare('SELECT id, url, alt_text, is_primary FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order ASC').all(row.id);
  return {
    id: row.id,
    sku: row.sku,
    slug: row.slug,
    name: row.name,
    brand: row.brand,
    category_id: row.category_id,
    category_name: row.category_name || '',
    category_slug: row.category_slug || '',
    price: row.price_inr,
    discountPrice: row.discount_price_inr,
    description: row.description,
    specifications: JSON.parse(row.specifications_json || '{}'),
    compatibleModels: JSON.parse(row.compatible_models_json || '[]'),
    colors: JSON.parse(row.colors_json || '[]'),
    stock: row.stock_qty,
    isFeatured: Boolean(row.is_featured),
    isBestseller: Boolean(row.is_bestseller),
    isNewArrival: Boolean(row.is_new_arrival),
    isDemo: Boolean(row.is_demo),
    popularity: row.popularity_score,
    images: images.map(i => i.url),
  };
}

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', brand: 'ABJUNA MOBIX', paymentMode: process.env.PAYMENT_GATEWAY || 'whatsapp_only' });
});

// Public categories
app.get('/api/categories', (req, res) => {
  const rows = db.prepare('SELECT id, slug, name, description, status, sort_order FROM categories ORDER BY sort_order ASC').all();
  res.json({ categories: rows });
});

// Public products with search, filtering, and sorting
app.get('/api/products', [
  query('q').optional().isString().trim().isLength({ max: 120 }),
  query('category').optional().isString().trim(),
  query('model').optional().isString().trim(),
  query('minPrice').optional().isFloat({ min: 0 }),
  query('maxPrice').optional().isFloat({ min: 0 }),
  query('inStock').optional().isBoolean(),
  query('sort').optional().isIn(['newest', 'price_asc', 'price_desc', 'popular']),
  validate,
], (req, res) => {
  let sql = `
    SELECT p.*, c.name AS category_name, c.slug AS category_slug
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    WHERE 1=1
  `;
  const params = [];

  if (req.query.q) {
    sql += ` AND (p.name LIKE ? OR p.description LIKE ? OR p.compatible_models_json LIKE ? OR p.sku LIKE ?)`;
    const like = `%${req.query.q}%`;
    params.push(like, like, like, like);
  }
  if (req.query.category && req.query.category !== 'all') {
    sql += ` AND c.slug = ?`;
    params.push(req.query.category);
  }
  if (req.query.model) {
    sql += ` AND p.compatible_models_json LIKE ?`;
    params.push(`%${req.query.model}%`);
  }
  if (req.query.minPrice !== undefined) {
    sql += ` AND COALESCE(p.discount_price_inr, p.price_inr) >= ?`;
    params.push(Number(req.query.minPrice));
  }
  if (req.query.maxPrice !== undefined) {
    sql += ` AND COALESCE(p.discount_price_inr, p.price_inr) <= ?`;
    params.push(Number(req.query.maxPrice));
  }
  if (req.query.inStock === 'true') {
    sql += ` AND p.stock_qty > 0`;
  }

  const orderMap = {
    price_asc: 'COALESCE(p.discount_price_inr, p.price_inr) ASC',
    price_desc: 'COALESCE(p.discount_price_inr, p.price_inr) DESC',
    newest: 'p.created_at DESC',
    popular: 'p.popularity_score DESC',
  };
  sql += ` ORDER BY ${orderMap[req.query.sort] || orderMap.popular}`;

  const rows = db.prepare(sql).all(...params);
  res.json({ products: rows.map(hydrateProduct) });
});

app.get('/api/products/:slug', [param('slug').isString().trim().isLength({ max: 140 }), validate], (req, res) => {
  const row = db.prepare(`
    SELECT p.*, c.name AS category_name, c.slug AS category_slug
    FROM products p LEFT JOIN categories c ON c.id = p.category_id
    WHERE p.slug = ?
  `).get(req.params.slug);
  if (!row) return res.status(404).json({ error: 'Product not found' });
  res.json({ product: hydrateProduct(row) });
});

// Public order submission (WhatsApp confirmation workflow)
app.post('/api/orders', orderLimiter, [
  body('customer.fullName').isString().trim().isLength({ min: 2, max: 120 }),
  body('customer.phone').matches(/^[6-9]\d{9}$/),
  body('customer.email').optional({ checkFalsy: true }).isEmail().normalizeEmail(),
  body('customer.address').isString().trim().isLength({ min: 5, max: 300 }),
  body('customer.city').isString().trim().isLength({ min: 2, max: 80 }),
  body('customer.state').isString().trim().isLength({ min: 2, max: 80 }),
  body('customer.pinCode').matches(/^\d{6}$/),
  body('notes').optional().isString().trim().isLength({ max: 500 }),
  body('items').isArray({ min: 1, max: 30 }),
  body('items.*.productId').isInt({ min: 1 }),
  body('items.*.quantity').isInt({ min: 1, max: 20 }),
  validate,
], (req, res) => {
  const { customer, items, notes } = req.body;
  const orderCode = `AMX-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  const createTx = db.transaction(() => {
    let subtotal = 0;
    const resolvedItems = [];

    for (const item of items) {
      const prod = db.prepare('SELECT id, name, slug, price_inr, discount_price_inr, stock_qty FROM products WHERE id = ?').get(item.productId);
      if (!prod) throw new Error(`Product ${item.productId} not found`);
      if (prod.stock_qty < item.quantity) throw new Error(`Insufficient stock for ${prod.name}`);
      const unitPrice = prod.discount_price_inr !== null ? prod.discount_price_inr : prod.price_inr;
      const lineTotal = unitPrice * item.quantity;
      subtotal += lineTotal;
      resolvedItems.push({
        productId: prod.id,
        name: prod.name,
        slug: prod.slug,
        model: String(item.selectedModel || '').slice(0, 80),
        color: String(item.selectedColor || '').slice(0, 60),
        unitPrice,
        quantity: item.quantity,
        lineTotal,
      });
    }

    const shipping = subtotal >= 1499 ? 0 : 79;
    const total = subtotal + shipping;

    const custInfo = db.prepare(`
      INSERT INTO customers (full_name, phone, email, address, city, state, pin_code)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(customer.fullName, customer.phone, customer.email || null, customer.address, customer.city, customer.state, customer.pinCode);

    const ordInfo = db.prepare(`
      INSERT INTO orders (order_code, customer_id, subtotal_inr, shipping_inr, total_inr, payment_method, payment_status, status, notes)
      VALUES (?, ?, ?, ?, ?, 'whatsapp_confirm', 'awaiting_business_confirmation', 'Pending', ?)
    `).run(orderCode, custInfo.lastInsertRowid, subtotal, shipping, total, notes || '');

    const insItem = db.prepare(`
      INSERT INTO order_items (order_id, product_id, product_name, selected_model, selected_color, unit_price_inr, quantity, line_total_inr)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const ri of resolvedItems) {
      insItem.run(ordInfo.lastInsertRowid, ri.productId, ri.name, ri.model, ri.color, ri.unitPrice, ri.quantity, ri.lineTotal);
    }

    return { orderCode, subtotal, shipping, total, items: resolvedItems };
  });

  try {
    const result = createTx();
    const lines = [
      'Hello ABJUNA MOBIX!',
      `Order Request: ${result.orderCode}`,
      '',
      ...result.items.map(i => `• ${i.name} (${i.model || 'Standard'}, ${i.color || 'Default'}) x${i.quantity} — ₹${i.lineTotal}`),
      '',
      `Subtotal: ₹${result.subtotal}`,
      `Delivery: ${result.shipping === 0 ? 'Free' : '₹' + result.shipping}`,
      `Total: ₹${result.total}`,
      '',
      `Customer: ${customer.fullName} (${customer.phone})`,
      `Address: ${customer.address}, ${customer.city}, ${customer.state} - ${customer.pinCode}`,
      notes ? `Notes: ${notes}` : '',
      '',
      'Please confirm availability and ordering details.',
    ].filter(Boolean);

    const whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join('\n'))}`;
    res.status(201).json({
      orderCode: result.orderCode,
      status: 'Pending',
      message: 'Order request saved. Your order is NOT confirmed until ABJUNA MOBIX confirms on WhatsApp.',
      whatsappUrl,
      summary: result,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Public enquiries & newsletter
app.post('/api/enquiries', [
  body('customerName').isString().trim().isLength({ min: 1, max: 120 }),
  body('email').optional({ checkFalsy: true }).isEmail().normalizeEmail(),
  body('phone').optional({ checkFalsy: true }).isString().trim().isLength({ max: 20 }),
  body('message').isString().trim().isLength({ min: 2, max: 1000 }),
  body('source').optional().isIn(['website', 'whatsapp', 'newsletter', 'assistant']),
  validate,
], (req, res) => {
  db.prepare(`
    INSERT INTO customer_enquiries (customer_name, phone, email, message, source)
    VALUES (?, ?, ?, ?, ?)
  `).run(req.body.customerName, req.body.phone || null, req.body.email || null, req.body.message, req.body.source || 'website');
  res.status(201).json({ ok: true });
});

// Modular AI Customer Assistant (database-grounded, zero frontend API keys)
app.post('/api/assistant', [
  body('message').isString().trim().isLength({ min: 1, max: 500 }),
  validate,
], async (req, res) => {
  const userMsg = req.body.message.toLowerCase();
  const products = db.prepare(`
    SELECT p.*, c.name AS category_name, c.slug AS category_slug
    FROM products p LEFT JOIN categories c ON c.id = p.category_id
  `).all().map(hydrateProduct);

  const matched = products.filter(p =>
    userMsg.includes(p.name.toLowerCase()) ||
    p.compatibleModels.some(m => userMsg.includes(m.toLowerCase().split(' ')[0])) ||
    (userMsg.includes('clear') && p.category_slug === 'transparent-cases') ||
    (userMsg.includes('transparent') && p.category_slug === 'transparent-cases') ||
    (userMsg.includes('leather') && p.category_slug === 'luxury-cases') ||
    (userMsg.includes('samsung') && p.category_slug === 'samsung-cases') ||
    (userMsg.includes('iphone') && p.category_slug === 'iphone-cases') ||
    (userMsg.includes('protect') && p.category_slug === 'protective-cases')
  ).slice(0, 4);

  const provider = process.env.AI_PROVIDER || 'local';
  if (provider === 'gemini' && process.env.GEMINI_API_KEY) {
    // External AI provider hook — keep all keys strictly server-side
    const catalogContext = products.map(p => ({
      name: p.name,
      category: p.category_name,
      price_inr: p.discountPrice ?? p.price,
      stock: p.stock,
      models: p.compatibleModels,
    }));
    // Placeholder safe return until user enables outbound Gemini REST call with their key
    return res.json({
      provider: 'gemini-ready',
      reply: `Gemini server-side integration is configured. Matching live catalogue items: ${matched.map(m => `${m.name} (₹${m.discountPrice ?? m.price})`).join(', ') || 'browse all cases in the catalogue'}.`,
      matches: matched,
      whatsappUrl: `https://wa.me/${WHATSAPP_NUMBER}`,
      catalogSize: catalogContext.length,
    });
  }

  let reply = 'I can help you check prices, phone model compatibility, and stock from our live catalogue. ';
  if (matched.length > 0) {
    reply = 'Here are matching products directly from our catalogue: ' +
      matched.map(m => `${m.name} — ₹${m.discountPrice ?? m.price} (${m.stock > 0 ? m.stock + ' in stock' : 'Out of stock'})`).join(' • ') +
      '. Ask about any specific model or confirm directly on WhatsApp.';
  } else if (userMsg.includes('order') || userMsg.includes('buy') || userMsg.includes('whatsapp')) {
    reply = 'To order: select your case, phone model, and color, add it to your cart, complete the delivery form at checkout, and tap Send Order on WhatsApp (+91 9957557127). Orders are confirmed only after our team replies.';
  } else {
    reply += `We currently list ${products.length} mobile case styles. Try asking about "iPhone 16 Pro", "Samsung S24 Ultra", "transparent case", or "leather case".`;
  }

  res.json({
    provider: 'local-database',
    reply,
    matches: matched,
    whatsappUrl: `https://wa.me/${WHATSAPP_NUMBER}`,
  });
});

// Admin authentication
app.post('/api/auth/login', authLimiter, [
  body('email').isEmail().normalizeEmail(),
  body('password').isString().isLength({ min: 8 }),
  validate,
], (req, res) => {
  if (!process.env.JWT_SECRET) return res.status(500).json({ error: 'JWT_SECRET is not configured on the server.' });
  const user = db.prepare('SELECT * FROM admin_users WHERE email = ? AND is_active = 1').get(req.body.email);
  if (!user || !bcrypt.compareSync(req.body.password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  const ttlHours = Number(process.env.SESSION_TTL_HOURS || 12);
  const token = jwt.sign({ sub: user.id, email: user.email, role: user.role }, process.env.JWT_SECRET, { expiresIn: `${ttlHours}h` });
  db.prepare(`UPDATE admin_users SET last_login_at = datetime('now') WHERE id = ?`).run(user.id);

  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: ttlHours * 60 * 60 * 1000,
  });
  res.json({ admin: { id: user.id, email: user.email, fullName: user.full_name, role: user.role } });
});

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production' });
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAdmin, (req, res) => {
  res.json({ admin: req.admin });
});

// Protected Admin endpoints
app.get('/api/admin/analytics', requireAdmin, (req, res) => {
  const totalOrders = db.prepare('SELECT COUNT(*) AS c FROM orders').get().c;
  const pendingOrders = db.prepare(`SELECT COUNT(*) AS c FROM orders WHERE status = 'Pending'`).get().c;
  const totalProducts = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;
  const salesSum = db.prepare(`SELECT COALESCE(SUM(total_inr), 0) AS s FROM orders WHERE status NOT IN ('Cancelled')`).get().s;
  const enquiries = db.prepare('SELECT COUNT(*) AS c FROM customer_enquiries').get().c;
  res.json({ totalOrders, pendingOrders, totalProducts, salesSum, enquiries });
});

app.get('/api/admin/orders', requireAdmin, (req, res) => {
  const orders = db.prepare(`
    SELECT o.*, c.full_name, c.phone, c.email, c.address, c.city, c.state, c.pin_code
    FROM orders o JOIN customers c ON c.id = o.customer_id
    ORDER BY o.created_at DESC
  `).all();
  const itemStmt = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
  res.json({ orders: orders.map(o => ({ ...o, items: itemStmt.all(o.id) })) });
});

app.patch('/api/admin/orders/:id/status', requireAdmin, [
  param('id').isInt({ min: 1 }),
  body('status').isIn(['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled']),
  validate,
], (req, res) => {
  const info = db.prepare(`UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(req.body.status, req.params.id);
  if (!info.changes) return res.status(404).json({ error: 'Order not found' });
  res.json({ ok: true, status: req.body.status });
});

app.get('/api/admin/enquiries', requireAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM customer_enquiries ORDER BY created_at DESC').all();
  res.json({ enquiries: rows });
});

app.post('/api/admin/products', requireAdmin, requireRole('superadmin', 'admin'), upload.array('images', 5), [
  body('sku').isString().trim().isLength({ min: 2, max: 40 }),
  body('name').isString().trim().isLength({ min: 2, max: 140 }),
  body('price').isFloat({ min: 0 }),
  body('stock').isInt({ min: 0 }),
  validate,
], (req, res) => {
  const slug = req.body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') + '-' + Date.now().toString(36).slice(-4);
  const info = db.prepare(`
    INSERT INTO products (sku, slug, name, category_id, price_inr, discount_price_inr, description, stock_qty, is_featured, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
  `).run(
    req.body.sku, slug, req.body.name, req.body.categoryId || null,
    Number(req.body.price), req.body.discountPrice ? Number(req.body.discountPrice) : null,
    req.body.description || '', Number(req.body.stock), req.body.isFeatured ? 1 : 0
  );
  if (req.files?.length) {
    const insImg = db.prepare('INSERT INTO product_images (product_id, url, alt_text, sort_order, is_primary) VALUES (?, ?, ?, ?, ?)');
    req.files.forEach((f, idx) => insImg.run(info.lastInsertRowid, `/uploads/${f.filename}`, req.body.name, idx, idx === 0 ? 1 : 0));
  }
  res.status(201).json({ id: info.lastInsertRowid, slug });
});

app.delete('/api/admin/products/:id', requireAdmin, requireRole('superadmin', 'admin'), [param('id').isInt({ min: 1 }), validate], (req, res) => {
  const info = db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  if (!info.changes) return res.status(404).json({ error: 'Product not found' });
  res.json({ ok: true });
});

// SEO endpoints: sitemap.xml & robots.txt
app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/admin/\nSitemap: ${SITE_URL}/sitemap.xml\n`);
});

app.get('/sitemap.xml', (req, res) => {
  const products = db.prepare('SELECT slug, updated_at FROM products').all();
  const urls = [
    `<url><loc>${SITE_URL}/</loc><priority>1.0</priority></url>`,
    ...products.map(p => `<url><loc>${SITE_URL}/#product/${encodeURIComponent(p.slug)}</loc><lastmod>${(p.updated_at || '').slice(0, 10)}</lastmod><priority>0.8</priority></url>`),
  ];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`);
});

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

app.use((err, req, res, next) => {
  if (process.env.NODE_ENV !== 'production') console.error(err);
  res.status(err.status || 500).json({ error: 'Request could not be processed.' });
});

app.listen(PORT, () => {
  console.log(`ABJUNA MOBIX server listening on port ${PORT}`);
});
