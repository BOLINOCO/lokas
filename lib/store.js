'use strict';

/* Choix du backend de données.

   1. LOKAS_STORE explicite : sqlite | pg | supabase
   2. DATABASE_URL          → Postgres (Supabase direct / pooler)
   3. SUPABASE_URL + clé    → API Supabase (PostgREST), sans DATABASE_URL
   4. Vercel                → erreur explicite (pas de disque persistant)
   5. Local                 → SQLite
*/

const forced = process.env.LOKAS_STORE;
const hasPg = Boolean(process.env.DATABASE_URL);
const hasSupabase = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

let store;

if (forced === 'sqlite') {
  store = require('./store-sqlite');
} else if (forced === 'pg') {
  store = require('./store-pg');
} else if (forced === 'supabase') {
  store = require('./store-supabase');
} else if (hasPg) {
  store = require('./store-pg');
} else if (hasSupabase) {
  store = require('./store-supabase');
} else if (process.env.VERCEL) {
  store = require('./store-missing');
} else {
  store = require('./store-sqlite');
}

module.exports = store;
