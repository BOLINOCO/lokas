'use strict';

try {
  require('dotenv').config();
} catch (error) {
  // optionnel
}

const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL manquant. Renseigne la chaîne Postgres de Supabase (Settings → Database).');
  process.exit(1);
}

const isLocal = /localhost|127\.0\.0\.1/.test(connectionString);
const schema = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'schema.sql'), 'utf8');

(async () => {
  const client = new Client({
    connectionString,
    ssl: isLocal ? undefined : { rejectUnauthorized: false }
  });

  try {
    await client.connect();
    await client.query(schema);
    console.log('Schéma LOKĀS appliqué : tables + bucket boards.');
  } catch (error) {
    console.error('Échec du schéma :', error.message);
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
})();
