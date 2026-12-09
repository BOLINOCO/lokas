'use strict';

const missing = async () => {
  throw new Error('Base non configurée. Ajoute DATABASE_URL (Supabase Postgres) dans les variables Vercel.');
};

module.exports = new Proxy({ kind: 'missing' }, {
  get(target, prop) {
    if (prop === 'kind') return 'missing';
    return missing;
  }
});
