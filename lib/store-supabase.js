'use strict';

/* Supabase (PostgREST + Storage) — même interface que store-sqlite.
   Utilise la clé service_role : RLS est contournée côté serveur. */

const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

let client = null;

function sb() {
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
  }
  return client;
}

function fail(error, context) {
  throw new Error(`${context} : ${error.message}`);
}

function withOwner(row) {
  if (!row) return null;
  const { owner, users, ...rest } = row;
  return { ...rest, owner: owner?.pseudo || users?.pseudo || null };
}

async function init() {
  const { error } = await sb().from('users').select('id').limit(1);
  if (error) fail(error, 'Connexion Supabase');
}

async function findUserById(id) {
  const { data, error } = await sb()
    .from('users')
    .select('id, pseudo, email, created_at')
    .eq('id', id)
    .maybeSingle();
  if (error) fail(error, 'Lecture utilisateur');
  return data || null;
}

async function findUserByEmail(email) {
  const { data, error } = await sb()
    .from('users')
    .select('*')
    .eq('email', email)
    .maybeSingle();
  if (error) fail(error, 'Lecture utilisateur');
  return data || null;
}

async function findUserBySession(token, at) {
  const { data, error } = await sb()
    .from('sessions')
    .select('user_id')
    .eq('token', token)
    .gt('expires_at', at)
    .maybeSingle();
  if (error) fail(error, 'Lecture session');
  if (!data) return null;
  return findUserById(data.user_id);
}

async function createUser({ pseudo, email, hash, salt, createdAt }) {
  const { data, error } = await sb()
    .from('users')
    .insert({
      pseudo,
      email,
      password_hash: hash,
      password_salt: salt,
      created_at: createdAt
    })
    .select('id, pseudo, email, created_at')
    .single();
  if (error) fail(error, 'Création utilisateur');
  return data;
}

async function createSession({ token, userId, createdAt, expiresAt }) {
  const { error } = await sb().from('sessions').insert({
    token,
    user_id: userId,
    created_at: createdAt,
    expires_at: expiresAt
  });
  if (error) fail(error, 'Création session');
}

async function deleteSession(token) {
  const { error } = await sb().from('sessions').delete().eq('token', token);
  if (error) fail(error, 'Suppression session');
}

const LISTING_SELECT = '*, owner:users(pseudo)';

async function listListings() {
  const { data, error } = await sb()
    .from('listings')
    .select(LISTING_SELECT)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });
  if (error) fail(error, 'Lecture annonces');
  return (data || []).map(withOwner);
}

async function listUserListings(userId) {
  const { data, error } = await sb()
    .from('listings')
    .select(LISTING_SELECT)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });
  if (error) fail(error, 'Lecture annonces');
  return (data || []).map(withOwner);
}

async function getListing(id) {
  const { data, error } = await sb()
    .from('listings')
    .select(LISTING_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) fail(error, 'Lecture annonce');
  return withOwner(data);
}

async function createListing(data) {
  const { data: created, error } = await sb()
    .from('listings')
    .insert({
      user_id: data.userId,
      title: data.title,
      shape: data.shape,
      size: data.size,
      volume: data.volume,
      condition: data.condition,
      spot: data.spot,
      offer_type: data.offerType,
      rent_price: data.rentPrice,
      sale_price: data.salePrice,
      description: data.description,
      photo_path: data.photoPath,
      created_at: data.createdAt
    })
    .select('id')
    .single();
  if (error) fail(error, 'Création annonce');
  return getListing(created.id);
}

async function deleteListing(id) {
  const { error } = await sb().from('listings').delete().eq('id', id);
  if (error) fail(error, 'Suppression annonce');
}

async function createOrder(data) {
  const { data: created, error } = await sb()
    .from('orders')
    .insert({
      listing_id: data.listingId,
      user_id: data.userId,
      mode: data.mode,
      start_date: data.startDate,
      end_date: data.endDate,
      total: data.total,
      payment_method: data.paymentMethod,
      status: data.status,
      reference: data.reference,
      commission_cents: data.commissionCents,
      created_at: data.createdAt
    })
    .select('id')
    .single();
  if (error) fail(error, 'Création commande');
  return created.id;
}

async function listOrders(userId) {
  const { data, error } = await sb()
    .from('orders')
    .select('*, listings(title)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(8);
  if (error) fail(error, 'Lecture commandes');
  return (data || []).map(({ listings, ...row }) => ({
    ...row,
    title: listings?.title || null
  }));
}

module.exports = {
  kind: 'supabase',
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
