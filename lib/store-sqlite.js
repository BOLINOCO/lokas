'use strict';

/* SQLite local (dev) — même interface que store-pg. */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('./auth');

const DB_FILE = process.env.LOKAS_DB || path.join(__dirname, '..', 'data', 'lokas.db');

let db = null;
let initialized = false;

function connect() {
  if (db) return db;
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  db = new DatabaseSync(DB_FILE);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pseudo TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      shape TEXT NOT NULL,
      size TEXT NOT NULL,
      volume TEXT,
      condition TEXT NOT NULL,
      spot TEXT NOT NULL,
      offer_type TEXT NOT NULL CHECK (offer_type IN ('location', 'vente', 'both')),
      rent_price INTEGER,
      sale_price INTEGER,
      description TEXT NOT NULL,
      photo_path TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mode TEXT NOT NULL CHECK (mode IN ('rent', 'buy')),
      start_date TEXT,
      end_date TEXT,
      total INTEGER NOT NULL,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'stripe')),
      status TEXT NOT NULL,
      reference TEXT NOT NULL UNIQUE,
      commission_cents INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  return db;
}

function seed() {
  const marker = db.prepare('SELECT value FROM meta WHERE key = ?').get('seed_version');
  if (marker) return;

  const createdAt = Date.now();
  const users = [
    { pseudo: "Kev'", email: 'kev@lokas.gp' },
    { pseudo: 'Maïa', email: 'maia@lokas.gp' },
    { pseudo: 'Jo', email: 'jo@lokas.gp' },
    { pseudo: 'Demo Rider', email: 'demo@lokas.gp', password: 'lokas971' }
  ];

  const ids = {};
  users.forEach((user) => {
    const { hash, salt } = hashPassword(user.password || crypto.randomBytes(24).toString('hex'));
    const result = db.prepare(`
      INSERT INTO users (pseudo, email, password_hash, password_salt, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(user.pseudo, user.email, hash, salt, createdAt);
    ids[user.email] = Number(result.lastInsertRowid);
  });

  const listings = [
    {
      email: 'kev@lokas.gp',
      title: 'THE MOULE PUNCH',
      shape: 'Shortboard',
      size: "5'10\"",
      volume: '28,5 L',
      condition: '8/10',
      spot: 'Le Moule',
      offer: 'both',
      rent: 25,
      sale: 520,
      desc: "Vive et forgiving, shapeée pour les beach breaks du Moule. Elle pardonne les appuis engagés et reste joueuse de 1 m à 2 m. Une shortboard polyvalente, testée et approuvée par le crew.",
      photo: '/assets/boards/the-moule-punch.png'
    },
    {
      email: 'maia@lokas.gp',
      title: 'SAINTE-ANNE FISH',
      shape: 'Fish',
      size: "5'6\"",
      volume: '32 L',
      condition: '9/10',
      spot: 'Sainte-Anne',
      offer: 'location',
      rent: 20,
      sale: null,
      desc: "Une fish joueuse et rapide, parfaite pour les petites vagues de Sainte-Anne. Elle flotte bien, se paddle facilement et garde de la vitesse dans le mou. Idéale pour tester une autre approche du surf.",
      photo: '/assets/boards/sainte-anne-fish.png'
    },
    {
      email: 'jo@lokas.gp',
      title: 'SAINT-FRANÇOIS LOG',
      shape: 'Longboard',
      size: "9'2\"",
      volume: '68 L',
      condition: '7/10',
      spot: 'Saint-François',
      offer: 'vente',
      rent: null,
      sale: 480,
      desc: "Le longboard de balade et de petites séries. Stable, glisse longtemps, idéal pour apprendre à trimmer ou pour les sessions cool du spot de la Pointe des Châteaux. Une planche qui met tout le monde d'accord.",
      photo: '/assets/boards/saint-francois-log.png'
    }
  ];

  const insert = db.prepare(`
    INSERT INTO listings
      (user_id, title, shape, size, volume, condition, spot, offer_type, rent_price, sale_price, description, photo_path, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  listings.forEach((listing, index) => {
    insert.run(
      ids[listing.email], listing.title, listing.shape, listing.size, listing.volume,
      listing.condition, listing.spot, listing.offer, listing.rent, listing.sale,
      listing.desc, listing.photo, createdAt + index
    );
  });

  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('seed_version', '1');
}

async function init() {
  if (initialized) return;
  connect();
  if (process.env.SEED_DEMO !== 'false') seed();
  initialized = true;
}

const listingQuery = `
  SELECT l.*, u.pseudo AS owner
  FROM listings l
  JOIN users u ON u.id = l.user_id
`;

async function findUserByEmail(email) {
  return connect().prepare('SELECT * FROM users WHERE email = ?').get(email) || null;
}

async function findUserBySession(token, at) {
  return connect().prepare(`
    SELECT u.id, u.pseudo, u.email, u.created_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > ?
  `).get(token, at) || null;
}

async function createUser({ pseudo, email, hash, salt, createdAt }) {
  const result = connect().prepare(`
    INSERT INTO users (pseudo, email, password_hash, password_salt, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(pseudo, email, hash, salt, createdAt);
  return { id: Number(result.lastInsertRowid), pseudo, email, created_at: createdAt };
}

async function createSession({ token, userId, createdAt, expiresAt }) {
  connect().prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, userId, createdAt, expiresAt);
}

async function deleteSession(token) {
  connect().prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

async function listListings() {
  return connect().prepare(`${listingQuery} ORDER BY l.created_at DESC, l.id DESC`).all();
}

async function listUserListings(userId) {
  return connect().prepare(`${listingQuery} WHERE l.user_id = ? ORDER BY l.created_at DESC, l.id DESC`).all(userId);
}

async function getListing(id) {
  return connect().prepare(`${listingQuery} WHERE l.id = ?`).get(id) || null;
}

async function createListing(data) {
  const result = connect().prepare(`
    INSERT INTO listings
      (user_id, title, shape, size, volume, condition, spot, offer_type, rent_price, sale_price, description, photo_path, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.userId, data.title, data.shape, data.size, data.volume, data.condition,
    data.spot, data.offerType, data.rentPrice, data.salePrice, data.description,
    data.photoPath, data.createdAt
  );
  return getListing(Number(result.lastInsertRowid));
}

async function deleteListing(id) {
  connect().prepare('DELETE FROM listings WHERE id = ?').run(id);
}

async function createOrder(data) {
  const result = connect().prepare(`
    INSERT INTO orders
      (listing_id, user_id, mode, start_date, end_date, total, payment_method, status, reference, commission_cents, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.listingId, data.userId, data.mode, data.startDate, data.endDate,
    data.total, data.paymentMethod, data.status, data.reference, data.commissionCents, data.createdAt
  );
  return Number(result.lastInsertRowid);
}

async function listOrders(userId) {
  return connect().prepare(`
    SELECT o.*, l.title
    FROM orders o
    JOIN listings l ON l.id = o.listing_id
    WHERE o.user_id = ?
    ORDER BY o.created_at DESC
    LIMIT 8
  `).all(userId);
}

module.exports = {
  kind: 'sqlite',
  init,
  findUserByEmail,
  findUserBySession,
  createUser,
  createSession,
  deleteSession,
  listListings,
  listUserListings,
  getListing,
  createListing,
  deleteListing,
  createOrder,
  listOrders
};
