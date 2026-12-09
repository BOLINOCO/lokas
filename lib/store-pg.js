'use strict';

/* Postgres / Supabase (production) — même interface que store-sqlite. */

const { Pool, types } = require('pg');

// BIGINT (epoch ms) -> number JS.
types.setTypeParser(20, (value) => Number(value));

const connectionString = process.env.DATABASE_URL;
const isLocal = !connectionString || /localhost|127\.0\.0\.1/.test(connectionString);

const pool = new Pool({
  connectionString,
  max: Number(process.env.PG_POOL_MAX || (process.env.VERCEL ? 1 : 3)),
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 10_000,
  ssl: isLocal ? undefined : { rejectUnauthorized: false }
});

pool.on('error', (error) => {
  console.error('[pg] erreur de pool', error.message);
});

let ready = null;

async function init() {
  if (!ready) {
    ready = pool.query('select 1').catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}

const listingQuery = `
  SELECT l.*, u.pseudo AS owner
  FROM listings l
  JOIN users u ON u.id = l.user_id
`;

async function findUserByEmail(email) {
  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  return rows[0] || null;
}

async function findUserBySession(token, at) {
  const { rows } = await pool.query(`
    SELECT u.id, u.pseudo, u.email, u.created_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = $1 AND s.expires_at > $2
  `, [token, at]);
  return rows[0] || null;
}

async function createUser({ pseudo, email, hash, salt, createdAt }) {
  const { rows } = await pool.query(`
    INSERT INTO users (pseudo, email, password_hash, password_salt, created_at)
    VALUES ($1, $2, $3, $4, $5)
    RETURNING id, pseudo, email, created_at
  `, [pseudo, email, hash, salt, createdAt]);
  return rows[0];
}

async function createSession({ token, userId, createdAt, expiresAt }) {
  await pool.query(
    'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES ($1, $2, $3, $4)',
    [token, userId, createdAt, expiresAt]
  );
}

async function deleteSession(token) {
  await pool.query('DELETE FROM sessions WHERE token = $1', [token]);
}

async function listListings() {
  const { rows } = await pool.query(`${listingQuery} ORDER BY l.created_at DESC, l.id DESC`);
  return rows;
}

async function listUserListings(userId) {
  const { rows } = await pool.query(
    `${listingQuery} WHERE l.user_id = $1 ORDER BY l.created_at DESC, l.id DESC`,
    [userId]
  );
  return rows;
}

async function getListing(id) {
  const { rows } = await pool.query(`${listingQuery} WHERE l.id = $1`, [id]);
  return rows[0] || null;
}

async function createListing(data) {
  const { rows } = await pool.query(`
    INSERT INTO listings
      (user_id, title, shape, size, volume, condition, spot, offer_type, rent_price, sale_price, description, photo_path, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
    RETURNING id
  `, [
    data.userId, data.title, data.shape, data.size, data.volume, data.condition,
    data.spot, data.offerType, data.rentPrice, data.salePrice, data.description,
    data.photoPath, data.createdAt
  ]);
  return getListing(rows[0].id);
}

async function deleteListing(id) {
  await pool.query('DELETE FROM listings WHERE id = $1', [id]);
}

async function createOrder(data) {
  const { rows } = await pool.query(`
    INSERT INTO orders
      (listing_id, user_id, mode, start_date, end_date, total, payment_method, status, reference, commission_cents, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    RETURNING id
  `, [
    data.listingId, data.userId, data.mode, data.startDate, data.endDate,
    data.total, data.paymentMethod, data.status, data.reference, data.commissionCents, data.createdAt
  ]);
  return rows[0].id;
}

async function listOrders(userId) {
  const { rows } = await pool.query(`
    SELECT o.*, l.title
    FROM orders o
    JOIN listings l ON l.id = o.listing_id
    WHERE o.user_id = $1
    ORDER BY o.created_at DESC
    LIMIT 8
  `, [userId]);
  return rows;
}

module.exports = {
  kind: 'postgres',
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
