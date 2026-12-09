/* =========================================================
   LOKĀS — serveur plateforme
   Express + Supabase Postgres/Storage en prod, SQLite en local.
   ========================================================= */
'use strict';

try {
  require('dotenv').config();
} catch (error) {
  // dotenv est optionnel (les variables sont fournies par Vercel en prod).
}

const express = require('express');
const multer = require('multer');
const crypto = require('node:crypto');
const path = require('node:path');

const auth = require('./lib/auth');
const store = require('./lib/store');
const storage = require('./lib/storage');

const ROOT = __dirname;
const STATIC_DIR = path.join(ROOT, 'public');
const UPLOAD_DIR = process.env.LOKAS_UPLOADS || path.join(ROOT, 'uploads');
const PORT = Number(process.env.PORT || 8787);
const IS_VERCEL = Boolean(process.env.VERCEL);

/* ---------- Helpers ---------- */
const now = () => Date.now();
const clean = (value) => (typeof value === 'string' ? value.trim() : '');
const emailOk = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const route = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

const ready = store.init().catch((error) => {
  console.error('[store] initialisation impossible :', error.message);
});

function publicUser(user) {
  return { id: user.id, pseudo: user.pseudo, email: user.email, createdAt: user.created_at };
}

function publicListing(row) {
  return {
    id: row.id,
    title: row.title,
    shape: row.shape,
    size: row.size,
    volume: row.volume || '',
    condition: row.condition,
    spot: row.spot,
    offerType: row.offer_type,
    rentPrice: row.rent_price,
    salePrice: row.sale_price,
    description: row.description,
    photo: row.photo_path || '/assets/boards/placeholder.svg',
    owner: row.owner,
    ownerId: row.user_id,
    createdAt: row.created_at
  };
}

async function currentUser(req) {
  const token = auth.parseCookies(req.headers.cookie).lokas_session;
  if (!token) return null;
  return store.findUserBySession(token, now());
}

async function requireAuth(req, res, next) {
  try {
    const user = await currentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Connecte-toi pour continuer.' });
      return;
    }
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

async function createSession(userId, res) {
  const token = auth.randomToken();
  const createdAt = now();
  await store.createSession({
    token,
    userId,
    createdAt,
    expiresAt: createdAt + auth.SESSION_MAX_AGE * 1000
  });
  res.setHeader('Set-Cookie', auth.sessionCookie(token));
}

/* ---------- Upload ---------- */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!storage.EXTENSIONS[file.mimetype]) {
      cb(new Error('Format d’image non supporté (JPG, PNG, WEBP, GIF, AVIF).'));
      return;
    }
    cb(null, true);
  }
});

/* ---------- App ---------- */
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Statique local uniquement : sur Vercel, public/ est servi par le CDN.
if (!IS_VERCEL) {
  app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));
  app.use(express.static(STATIC_DIR, { extensions: ['html'] }));
}

// Sur Vercel, "/" arrive dans la fonction Express (le CDN ne fait pas
// de résolution d'index pour la racine) : on sert explicitement l'accueil.
app.get('/', (req, res) => {
  res.sendFile(path.join(STATIC_DIR, 'index.html'), (error) => {
    // Si le fichier n'est pas dans le bundle de la fonction, on redirige
    // vers la version servie par le CDN.
    if (error && !res.headersSent) res.redirect(302, '/index.html');
  });
});

/* ---------- Santé ---------- */
app.get('/api/health', route(async (req, res) => {
  await store.init();
  res.json({ ok: true, database: store.kind });
}));

/* ---------- Auth ---------- */
app.post('/api/auth/signup', route(async (req, res) => {
  const pseudo = clean(req.body.pseudo);
  const email = clean(req.body.email).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (pseudo.length < 2) return res.status(400).json({ error: 'Pseudo trop court (2 caractères minimum).' });
  if (!emailOk(email)) return res.status(400).json({ error: 'Email invalide.' });
  if (password.length < 6) return res.status(400).json({ error: 'Mot de passe trop court (6 caractères minimum).' });

  if (await store.findUserByEmail(email)) {
    return res.status(409).json({ error: 'Un compte existe déjà avec cet email.' });
  }

  const { hash, salt } = auth.hashPassword(password);
  const user = await store.createUser({ pseudo, email, hash, salt, createdAt: now() });
  await createSession(user.id, res);
  res.status(201).json({ user: publicUser(user) });
}));

app.post('/api/auth/login', route(async (req, res) => {
  const email = clean(req.body.email).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const user = await store.findUserByEmail(email);

  if (!user || !auth.verifyPassword(password, user.password_hash, user.password_salt)) {
    return res.status(401).json({ error: 'Email ou mot de passe incorrect.' });
  }

  await createSession(user.id, res);
  res.json({ user: publicUser(user) });
}));

app.post('/api/auth/logout', route(async (req, res) => {
  const token = auth.parseCookies(req.headers.cookie).lokas_session;
  if (token) await store.deleteSession(token);
  res.setHeader('Set-Cookie', auth.sessionCookie('', 0));
  res.json({ ok: true });
}));

app.get('/api/auth/me', route(async (req, res) => {
  const user = await currentUser(req);
  res.json({ user: user ? publicUser(user) : null });
}));

/* ---------- Annonces ---------- */
app.get('/api/listings', route(async (req, res) => {
  const rows = await store.listListings();
  res.json({ listings: rows.map(publicListing) });
}));

app.get('/api/listings/mine', requireAuth, route(async (req, res) => {
  const rows = await store.listUserListings(req.user.id);
  res.json({ listings: rows.map(publicListing) });
}));

app.post('/api/listings', requireAuth, upload.single('photo'), route(async (req, res) => {
  const title = clean(req.body.title);
  const shape = clean(req.body.shape);
  const size = clean(req.body.size);
  const volume = clean(req.body.volume);
  const condition = clean(req.body.condition);
  const spot = clean(req.body.spot);
  const offerType = clean(req.body.offerType);
  const description = clean(req.body.description);
  const rentPrice = Number(req.body.rentPrice);
  const salePrice = Number(req.body.salePrice);

  if (!title || !shape || !size || !condition || !spot || !description) {
    return res.status(400).json({ error: 'Complète tous les champs obligatoires.' });
  }
  if (!['location', 'vente', 'both'].includes(offerType)) {
    return res.status(400).json({ error: 'Type d’offre invalide.' });
  }
  if (offerType !== 'vente' && (!Number.isFinite(rentPrice) || rentPrice < 5 || rentPrice > 300)) {
    return res.status(400).json({ error: 'Prix de location invalide (5 à 300 € / jour).' });
  }
  if (offerType !== 'location' && (!Number.isFinite(salePrice) || salePrice < 50 || salePrice > 5000)) {
    return res.status(400).json({ error: 'Prix de vente invalide (50 à 5000 €).' });
  }

  const photoPath = req.file
    ? await storage.save(req.file.buffer, req.file.mimetype)
    : '/assets/boards/placeholder.svg';

  const listing = await store.createListing({
    userId: req.user.id,
    title,
    shape,
    size,
    volume: volume || null,
    condition,
    spot,
    offerType,
    rentPrice: offerType === 'vente' ? null : Math.round(rentPrice),
    salePrice: offerType === 'location' ? null : Math.round(salePrice),
    description,
    photoPath,
    createdAt: now()
  });

  res.status(201).json({ listing: publicListing(listing) });
}));

app.delete('/api/listings/:id', requireAuth, route(async (req, res) => {
  const id = Number(req.params.id);
  const row = await store.getListing(id);
  if (!row) return res.status(404).json({ error: 'Annonce introuvable.' });
  if (row.user_id !== req.user.id) return res.status(403).json({ error: 'Cette annonce ne t’appartient pas.' });

  await store.deleteListing(id);
  await storage.remove(row.photo_path);
  res.json({ ok: true });
}));

/* ---------- Commandes / paiement ---------- */
app.post('/api/orders', requireAuth, route(async (req, res) => {
  const listingId = Number(req.body.listingId);
  const mode = clean(req.body.mode);
  const paymentMethod = clean(req.body.paymentMethod);
  const listing = await store.getListing(listingId);

  if (!listing) return res.status(404).json({ error: 'Annonce introuvable.' });
  if (!['rent', 'buy'].includes(mode)) return res.status(400).json({ error: 'Type de commande invalide.' });
  if (paymentMethod === 'stripe') {
    return res.status(409).json({ error: 'Le paiement en ligne arrive bientôt. Choisis le paiement en liquide.' });
  }
  if (paymentMethod !== 'cash') return res.status(400).json({ error: 'Moyen de paiement invalide.' });
  if (mode === 'rent' && listing.offer_type === 'vente') return res.status(400).json({ error: 'Cette planche n’est pas à louer.' });
  if (mode === 'buy' && listing.offer_type === 'location') return res.status(400).json({ error: 'Cette planche n’est pas à vendre.' });

  let startDate = null;
  let endDate = null;
  let days = 1;
  let total = 0;

  if (mode === 'rent') {
    startDate = clean(req.body.startDate);
    endDate = clean(req.body.endDate);
    const start = Date.parse(`${startDate}T00:00:00Z`);
    const end = Date.parse(`${endDate}T00:00:00Z`);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
      return res.status(400).json({ error: 'Dates de location invalides.' });
    }
    days = Math.round((end - start) / 86400000) + 1;
    if (days > 60) return res.status(400).json({ error: 'Location limitée à 60 jours.' });
    total = Number(listing.rent_price) * days;
  } else {
    total = Number(listing.sale_price);
  }

  const reference = `LK-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const orderId = await store.createOrder({
    listingId,
    userId: req.user.id,
    mode,
    startDate,
    endDate,
    total,
    paymentMethod,
    status: 'pending_cash',
    reference,
    commissionCents: 0,
    createdAt: now()
  });

  res.status(201).json({
    order: {
      id: orderId,
      reference,
      total,
      days,
      mode,
      paymentMethod,
      status: 'pending_cash',
      startDate,
      endDate,
      listingTitle: listing.title,
      commission: 0,
      net: total
    }
  });
}));

app.get('/api/orders/mine', requireAuth, route(async (req, res) => {
  const rows = await store.listOrders(req.user.id);
  res.json({ orders: rows.map((row) => ({
    id: row.id,
    reference: row.reference,
    total: row.total,
    mode: row.mode,
    paymentMethod: row.payment_method,
    status: row.status,
    startDate: row.start_date,
    endDate: row.end_date,
    listingTitle: row.title,
    commission: (row.commission_cents || 0) / 100,
    net: row.total - ((row.commission_cents || 0) / 100),
    createdAt: row.created_at
  })) });
}));

/* ---------- 404 / erreurs ---------- */
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Route inconnue.' });
  res.status(404).sendFile(path.join(STATIC_DIR, '404.html'), (error) => {
    if (error && !res.headersSent) res.end();
  });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  console.error(error);
  const message = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE'
    ? 'Image trop lourde (4 Mo maximum).'
    : error.message || 'Erreur serveur.';
  const status = error instanceof multer.MulterError ? 400 : (error.status || 500);
  res.status(status).json({ error: message });
});

/* ---------- Démarrage local ---------- */
if (require.main === module) {
  ready.then(() => {
    app.listen(PORT, () => {
      console.log(`LOKĀS tourne sur http://localhost:${PORT}`);
      console.log(`Base : ${store.kind}`);
      console.log(`Stockage photos : ${storage.remote ? 'Supabase Storage' : 'local (uploads/)'}`);
    });
  }).catch((error) => {
    console.error('Impossible de démarrer :', error.message);
    process.exit(1);
  });
}

module.exports = app;
