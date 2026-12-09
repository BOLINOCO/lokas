'use strict';

const usePostgres = Boolean(process.env.DATABASE_URL);

if (usePostgres) {
  module.exports = require('./store-pg');
} else if (process.env.VERCEL) {
  // Sur Vercel le disque est éphémère : SQLite n'est pas une option.
  module.exports = require('./store-missing');
} else {
  module.exports = require('./store-sqlite');
}
