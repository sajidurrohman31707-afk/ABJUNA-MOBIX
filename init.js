require('dotenv').config();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');

const dbPath = process.env.SQLITE_DB_PATH || path.join(__dirname, '../../data/abjuna_mobix.sqlite');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new Database(dbPath);
const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
db.exec(schema);

// Seed core & upcoming categories
const categories = [
  ['premium-cases', 'Premium Mobile Cases', 'Core flagship collection', 'active', 1],
  ['iphone-cases', 'iPhone Cases', 'Precision-molded cases for iPhone series', 'active', 2],
  ['samsung-cases', 'Samsung Cases', 'Engineered protection for Galaxy S & Ultra series', 'active', 3],
  ['other-cases', 'Other Smartphone Cases', 'Curated cases for OnePlus, Pixel & more', 'active', 4],
  ['transparent-cases', 'Transparent Cases', 'Anti-yellowing optical clarity cases', 'active', 5],
  ['luxury-cases', 'Luxury Cases', 'Leather, aramid & machined metal finishes', 'active', 6],
  ['protective-cases', 'Protective Cases', 'Shock-absorbing reinforced drop armor', 'active', 7],
  ['designer-cases', 'Designer Cases', 'Minimalist frosted & architectural finishes', 'active', 8],
  ['chargers', 'Chargers', 'Fast GaN adapters (coming soon)', 'upcoming', 9],
  ['cables', 'Cables', 'Braided USB-C & Lightning cables (coming soon)', 'upcoming', 10],
  ['earphones', 'Earphones', 'Audio accessories (coming soon)', 'upcoming', 11],
  ['screen-protectors', 'Screen Protectors', 'Tempered optical glass (coming soon)', 'upcoming', 12],
  ['mobile-accessories', 'Mobile Accessories', 'Stands, rings & daily essentials (coming soon)', 'upcoming', 13],
];

const insertCat = db.prepare(`
  INSERT OR IGNORE INTO categories (slug, name, description, status, sort_order)
  VALUES (?, ?, ?, ?, ?)
`);
for (const c of categories) insertCat.run(...c);

// Bootstrap admin account if configured via environment variable
const adminEmail = process.env.ADMIN_BOOTSTRAP_EMAIL;
const adminPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD;
if (adminEmail && adminPassword && adminPassword.length >= 12) {
  const exists = db.prepare('SELECT id FROM admin_users WHERE email = ?').get(adminEmail);
  if (!exists) {
    const hash = bcrypt.hashSync(adminPassword, 12);
    db.prepare(`
      INSERT INTO admin_users (email, full_name, password_hash, role)
      VALUES (?, ?, ?, 'superadmin')
    `).run(adminEmail, 'ABJUNA MOBIX Admin', hash);
    console.log('Initialized superadmin account for:', adminEmail);
  }
} else {
  console.log('Note: Set ADMIN_BOOTSTRAP_EMAIL and ADMIN_BOOTSTRAP_PASSWORD (12+ chars) in .env to create the initial admin user.');
}

// Seed clearly labeled DEMO products only if products table is empty
const prodCount = db.prepare('SELECT COUNT(*) AS count FROM products').get().count;
if (prodCount === 0) {
  const catId = (slug) => db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug)?.id || null;
  const demoProducts = [
    {
      sku: 'AMX-OB-001',
      slug: 'obsidian-matte-magsafe-case',
      name: 'Obsidian Matte MagSafe Case',
      category_id: catId('iphone-cases'),
      price_inr: 1499,
      discount_price_inr: 1199,
      description: 'DEMO PRODUCT: Soft-touch matte elastomer shell with precision-machined anodized camera bezel and integrated magnetic array.',
      specifications_json: JSON.stringify({ Material: 'Matte TPU + Anodized Alloy', Thickness: '1.8 mm', Weight: '34 g', MagSafe: 'Integrated N52 Ring' }),
      compatible_models_json: JSON.stringify(['iPhone 16 Pro Max', 'iPhone 16 Pro', 'iPhone 15 Pro Max', 'iPhone 15 Pro', 'iPhone 14 Pro']),
      colors_json: JSON.stringify([{ name: 'Obsidian Black', hex: '#141414' }, { name: 'Graphite', hex: '#3A3A3C' }]),
      stock_qty: 24,
      is_featured: 1, is_bestseller: 1, is_new_arrival: 1, is_demo: 1, popularity_score: 96,
      img: '/images/case-obsidian.jpg'
    },
    {
      sku: 'AMX-CR-002',
      slug: 'crystal-mag-clear-case',
      name: 'Crystal Mag Optical Clear Case',
      category_id: catId('transparent-cases'),
      price_inr: 999,
      discount_price_inr: 799,
      description: 'DEMO PRODUCT: Anti-yellowing polycarbonate backplate paired with shock-dispersing corners and aligned magnetic ring.',
      specifications_json: JSON.stringify({ Material: 'Optical PC + TPU Bumper', Clarity: 'Anti-Yellowing UV Coat', Thickness: '1.6 mm', Weight: '28 g' }),
      compatible_models_json: JSON.stringify(['iPhone 16 Pro Max', 'iPhone 16', 'iPhone 15', 'iPhone 14', 'Samsung S24 Ultra']),
      colors_json: JSON.stringify([{ name: 'Crystal Clear', hex: '#E8ECEF' }]),
      stock_qty: 38,
      is_featured: 1, is_bestseller: 1, is_new_arrival: 0, is_demo: 1, popularity_score: 92,
      img: '/images/case-crystal.jpg'
    },
    {
      sku: 'AMX-LT-003',
      slug: 'heritage-saddle-leather-case',
      name: 'Heritage Saddle Leather Case',
      category_id: catId('luxury-cases'),
      price_inr: 2299,
      discount_price_inr: 1899,
      description: 'DEMO PRODUCT: Two-tone pebble-grain leather wrap with microfiber interior lining and tactile metal buttons.',
      specifications_json: JSON.stringify({ Material: 'Full-Grain Leather Finish', Lining: 'Soft Microfiber', Frame: 'Raised Metal Bezel', Weight: '38 g' }),
      compatible_models_json: JSON.stringify(['iPhone 16 Pro Max', 'iPhone 16 Pro', 'iPhone 15 Pro Max', 'iPhone 15 Pro']),
      colors_json: JSON.stringify([{ name: 'Espresso / Saddle', hex: '#4B3228' }, { name: 'Midnight Brown', hex: '#2D201B' }]),
      stock_qty: 12,
      is_featured: 1, is_bestseller: 1, is_new_arrival: 1, is_demo: 1, popularity_score: 90,
      img: '/images/case-leather.jpg'
    },
    {
      sku: 'AMX-CB-004',
      slug: 'armor-aramid-carbon-galaxy-case',
      name: 'Armor Aramid Carbon Case',
      category_id: catId('samsung-cases'),
      price_inr: 1999,
      discount_price_inr: 1599,
      description: 'DEMO PRODUCT: Woven aramid-textured back with reinforced charcoal corner bumpers tailored for flagship triple-camera phones.',
      specifications_json: JSON.stringify({ Material: 'Aramid Weave + Reinforced TPU', DropProtection: 'Raised Corner Air Pockets', Grip: 'Micro-Ridged Sides', Weight: '36 g' }),
      compatible_models_json: JSON.stringify(['Samsung S25 Ultra', 'Samsung S24 Ultra', 'Samsung S24+', 'Samsung S23 Ultra']),
      colors_json: JSON.stringify([{ name: 'Carbon Charcoal', hex: '#252627' }]),
      stock_qty: 18,
      is_featured: 1, is_bestseller: 0, is_new_arrival: 1, is_demo: 1, popularity_score: 88,
      img: '/images/case-carbon.jpg'
    },
    {
      sku: 'AMX-TF-005',
      slug: 'titanium-frost-designer-case',
      name: 'Titanium Frost Minimalist Case',
      category_id: catId('designer-cases'),
      price_inr: 1299,
      discount_price_inr: null,
      description: 'DEMO PRODUCT: Translucent frosted matte backplate with brushed silver-tone camera surround for an understated industrial profile.',
      specifications_json: JSON.stringify({ Material: 'Frosted Polycarbonate', Finish: 'Anti-Fingerprint Matte', Thickness: '1.5 mm', Weight: '29 g' }),
      compatible_models_json: JSON.stringify(['iPhone 16 Pro', 'iPhone 16', 'iPhone 15 Pro', 'Samsung S24', 'OnePlus 13']),
      colors_json: JSON.stringify([{ name: 'Titanium Frost', hex: '#9A9B9D' }]),
      stock_qty: 20,
      is_featured: 0, is_bestseller: 0, is_new_arrival: 1, is_demo: 1, popularity_score: 84,
      img: '/images/case-titanium.jpg'
    },
    {
      sku: 'AMX-SB-006',
      slug: 'studio-slate-silicone-case',
      name: 'Studio Slate Silicone Case',
      category_id: catId('other-cases'),
      price_inr: 899,
      discount_price_inr: 699,
      description: 'DEMO PRODUCT: Silky matte liquid-silicone finish designed for comfortable all-day grip across leading Android and iPhone models.',
      specifications_json: JSON.stringify({ Material: 'Liquid Silicone', Lining: 'Microfiber', Buttons: 'Covered Tactile', Weight: '31 g' }),
      compatible_models_json: JSON.stringify(['OnePlus 13', 'OnePlus 12', 'Google Pixel 9 Pro', 'iPhone 15', 'Samsung S24']),
      colors_json: JSON.stringify([{ name: 'Deep Slate Blue', hex: '#394E61' }, { name: 'Stone', hex: '#8A8985' }]),
      stock_qty: 30,
      is_featured: 0, is_bestseller: 1, is_new_arrival: 0, is_demo: 1, popularity_score: 85,
      img: '/images/case-slate.jpg'
    },
    {
      sku: 'AMX-SD-007',
      slug: 'dune-shield-protective-case',
      name: 'Dune Shield Protective Case',
      category_id: catId('protective-cases'),
      price_inr: 1599,
      discount_price_inr: 1299,
      description: 'DEMO PRODUCT: Rugged matte sandstone armor featuring ribbed grip zones and impact-absorbing black corner guards.',
      specifications_json: JSON.stringify({ Material: 'Dual-Layer PC + TPU', Grip: 'Ribbed Tactical Sides', Corners: 'Impact Bumpers', Weight: '46 g' }),
      compatible_models_json: JSON.stringify(['iPhone 16 Pro Max', 'iPhone 15 Pro Max', 'Samsung S24 Ultra', 'Google Pixel 9 Pro XL']),
      colors_json: JSON.stringify([{ name: 'Sandstone / Black', hex: '#B9AE9D' }]),
      stock_qty: 15,
      is_featured: 0, is_bestseller: 0, is_new_arrival: 1, is_demo: 1, popularity_score: 81,
      img: '/images/case-sandstone.jpg'
    },
  ];

  const insP = db.prepare(`
    INSERT INTO products (sku, slug, name, category_id, price_inr, discount_price_inr, description, specifications_json, compatible_models_json, colors_json, stock_qty, is_featured, is_bestseller, is_new_arrival, is_demo, popularity_score)
    VALUES (@sku, @slug, @name, @category_id, @price_inr, @discount_price_inr, @description, @specifications_json, @compatible_models_json, @colors_json, @stock_qty, @is_featured, @is_bestseller, @is_new_arrival, @is_demo, @popularity_score)
  `);
  const insImg = db.prepare(`INSERT INTO product_images (product_id, url, alt_text, sort_order, is_primary) VALUES (?, ?, ?, 0, 1)`);

  for (const p of demoProducts) {
    const info = insP.run(p);
    insImg.run(info.lastInsertRowid, p.img, `${p.name} — ABJUNA MOBIX demo product image`);
  }
  console.log(`Seeded ${demoProducts.length} clearly labeled demo products.`);
}

console.log('Database ready at:', dbPath);
