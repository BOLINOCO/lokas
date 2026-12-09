# LOKĀS — Brutal Surf Trading

Plateforme de location et de vente de planches de surf entre locaux en Guadeloupe.

- **`public/index.html`** — page manifeste : elle explique le projet, les spots, le crew et la plateforme. Aucune transaction ici.
- **`public/platform.html`** — la plateforme : marché d'annonces, comptes, publication de planches, réservation et paiement.

Direction artistique : **Bitume & Wax** — mur de béton continu, logo tête de mort/vendeur de wax, typographie pochoir, scotch, fiches papier et jaune acide `#E2FF00`.

## Stack

| Couche | Local | Production |
| --- | --- | --- |
| Front | HTML/CSS/JS vanilla, servi par Express | `public/**` servi par le CDN Vercel |
| API | Express (`server.js`) | Même app Express exécutée comme fonction Vercel |
| Base | SQLite (`node:sqlite`) | Supabase (API REST ou Postgres direct) |
| Photos | `uploads/` | Supabase Storage (bucket `boards`) |
| Paiement | Liquide uniquement | Liquide uniquement — Stripe « bientôt » |

Le serveur choisit automatiquement son backend : `DATABASE_URL` présent → Postgres, sinon `SUPABASE_URL` + clé → API Supabase (PostgREST), sinon SQLite en local. Sur Vercel, SQLite et le disque local ne sont pas utilisés.

## Lancer en local

```bash
npm install
npm start
# puis ouvrir http://localhost:8787
```

`npm run dev` relance automatiquement le serveur à chaque modification.

Au premier démarrage, la base SQLite `data/lokas.db` est créée et peuplée avec 3 annonces et 3 riders + un compte de démonstration.

- **Email** : `demo@lokas.gp`
- **Mot de passe** : `lokas971`

`SEED_DEMO=false` désactive ce peuplement.

### Variables d'environnement

Copier `.env.example` en `.env` pour le développement. Sur Vercel, les mêmes variables se configurent dans **Project → Settings → Environment Variables**.

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `PORT` | `8787` | Port HTTP local (ignoré par Vercel) |
| `LOKAS_STORE` | `auto` | Force le backend : `sqlite`, `pg` ou `supabase` |
| `DATABASE_URL` | — | Connexion Postgres directe (optionnelle). Prioritaire si présente |
| `SUPABASE_URL` | — | URL du projet Supabase (API + Storage), sans `/rest/v1/` |
| `SUPABASE_SERVICE_ROLE_KEY` | — | Clé secrète (`sb_secret_…` ou `service_role`), serveur uniquement |
| `SUPABASE_BUCKET` | `boards` | Bucket public des photos |
| `COOKIE_SECURE` | `false` | Force le cookie `Secure` (automatique sur Vercel) |
| `SEED_DEMO` | `true` | Peuple la base SQLite locale avec la démo |
| `LOKAS_DB` | `data/lokas.db` | Chemin SQLite alternatif |
| `LOKAS_UPLOADS` | `uploads/` | Dossier des photos en local |

## Parcours

1. Sur `index.html`, le bouton **OUVRIR LA PLATEFORME** mène à `platform.html`.
2. Marché : filtres **Tout / À louer / À vendre / Louer & vendre**, cartes avec l'étiquette d'offre en évidence (**À VENDRE**, **À LOUER**, **LOUER & VENDRE**).
3. Fiche annonce : specs, prix location/vente, sélection des dates, réservation ou achat.
4. Compte : inscription ou connexion. L'espace compte propose trois choix : **louer**, **vendre**, **louer & vendre**.
5. Publication : formulaire + photo optionnelle (JPG, PNG, WEBP, GIF, AVIF — 4 Mo max). Sans photo, un visuel LOKĀS est utilisé.
6. Paiement :
   - **Liquide en main propre** → commande `pending_cash`, 0 % de commission.
   - **En ligne (Stripe)** → affiché **« bientôt »** et désactivé. L'API refuse toute commande `stripe` avec un `409`.
7. Espace compte : stats, mes annonces (suppression), dernières demandes (location/achat, commission, référence).

## Passer en production (Supabase + GitHub + Vercel)

### 1. Supabase

1. Créer un projet sur [supabase.com](https://supabase.com).
2. **SQL Editor** → coller le contenu de `supabase/schema.sql` → exécuter. Cela crée les tables, les index, active RLS et crée le bucket public `boards`.
3. **Settings → Data API** : copier `Project URL` dans `SUPABASE_URL` (sans `/rest/v1/`).
4. **Settings → API Keys** : copier la clé `service_role` (ou `sb_secret_…`) dans `SUPABASE_SERVICE_ROLE_KEY`.

Avec ces deux variables, le serveur passe par l'API Supabase (PostgREST) : **aucun `DATABASE_URL` n'est nécessaire**, et c'est la voie recommandée pour Vercel (la connexion Postgres directe est en IPv6 et le pooler demande le mot de passe de la base).

Si tu préfères une connexion Postgres directe, ouvre **Connect → Transaction pooler** (port `6543`) et mets l'URI dans `DATABASE_URL`. En local, applique alors le schéma avec :

```bash
DATABASE_URL="postgresql://..." npm run db:setup
```

Le schéma est idempotent (`if not exists`), on peut le relancer sans risque.

> La base Postgres de production démarre vide. Crée le premier compte via le formulaire d'inscription de `platform.html` : il n'y a pas de seed de démonstration.

### 2. GitHub

```bash
git init
git add .
git commit -m "LOKĀS — plateforme prête pour la production"
git branch -M main
git remote add origin https://github.com/BOLINOCO/lokas.git
git push -u origin main
```

### 3. Vercel

1. [vercel.com/new](https://vercel.com/new) → importer le dépôt `BOLINOCO/lokas`.
2. Framework preset : **Express** (détecté automatiquement).
3. Ajouter les variables `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET` (et `DATABASE_URL` seulement si tu utilises Postgres direct).
4. Déployer, puis tester `https://<projet>.vercel.app/api/health` : la réponse doit indiquer `"database":"supabase"` (ou `"postgres"` avec `DATABASE_URL`).

CLI équivalente :

```bash
npx vercel          # preview
npx vercel --prod   # production
```

Vercel sert `public/**` en statique et exécute `server.js` comme fonction unique pour `/api/*`. `express.static()` est ignoré en production, c'est normal : le CDN s'en charge.

## Structure

```
lokas/
├── server.js               # app Express (API + static en local)
├── lib/
│   ├── auth.js             # scrypt, cookies, sessions
│   ├── store.js            # choix SQLite / Postgres / API Supabase
│   ├── store-sqlite.js     # backend local
│   ├── store-pg.js         # backend Postgres direct
│   ├── store-supabase.js   # backend API Supabase (PostgREST)
│   ├── storage.js          # uploads locaux ou Supabase Storage
│   └── store-missing.js    # erreur explicite si rien n'est configuré
├── supabase/schema.sql     # tables, index, RLS, bucket
├── scripts/db-setup.js     # applique le schéma via DATABASE_URL
├── public/
│   ├── index.html          # page manifeste (pas de transaction)
│   ├── platform.html       # marché, compte, modales annonce & paiement
│   ├── 404.html
│   ├── styles.css          # design system Bitume & Wax
│   ├── platform.css
│   ├── app.js              # interactions de la page manifeste
│   ├── platform.js         # API, auth, annonces, paiement, compte
│   └── assets/             # logo, photos de démo, polices
├── data/                   # SQLite local (non versionné)
├── uploads/                # photos locales (non versionné)
├── vercel.json
└── .env.example
```

## API

| Méthode | Route | Rôle |
| --- | --- | --- |
| `GET` | `/api/health` | État du serveur et backend de base |
| `POST` | `/api/auth/signup` | Créer un compte |
| `POST` | `/api/auth/login` | Se connecter |
| `POST` | `/api/auth/logout` | Se déconnecter |
| `GET` | `/api/auth/me` | Session courante |
| `GET` | `/api/listings` | Toutes les annonces |
| `GET` | `/api/listings/mine` | Mes annonces |
| `POST` | `/api/listings` | Publier (multipart, champ `photo`) |
| `DELETE` | `/api/listings/:id` | Supprimer une de mes annonces |
| `POST` | `/api/orders` | Créer une réservation/achat |
| `GET` | `/api/orders/mine` | Mes demandes |

Authentification : cookie httpOnly `lokas_session`, mots de passe hachés en `scrypt` avec sel par utilisateur, sessions stockées en base.

## Sécurité & limites

- `data/`, `uploads/`, `node_modules/`, `server.js` et `package.json` ne sont pas servis publiquement.
- Les prix et totaux sont recalculés côté serveur ; le client ne peut pas imposer un montant.
- RLS est activé sur toutes les tables : la clé `anon` ne peut rien lire. Seul le serveur, via la clé `service_role`, accède aux données.
- La clé `service_role` ne doit jamais être exposée au navigateur.
- **Stripe n'est pas encore branché** : le paiement en ligne est présenté comme « bientôt » et l'API le refuse. La commission de 2 % est prévue mais pas facturée.
- Pas encore de vérification d'email, de réinitialisation de mot de passe, de limitation de débit sur l'auth ni de modération des annonces.
- Les sessions n'ont pas de purge automatique (nettoyage à prévoir via un cron).
- Pour activer Stripe plus tard : Stripe Checkout ou PaymentIntents + webhook, commission de 2 % recalculée côté serveur.

## Personnalisation

- **Couleurs** : variables `--black`, `--concrete`, `--wax`, `--yellow` dans `public/styles.css`.
- **Textes** : directement dans `public/index.html` et `public/platform.html`.
- **Photos de démo** : remplacer les fichiers dans `public/assets/boards/` ou passer par l'upload de la plateforme.
- **Logo** : `public/assets/logo-skull-yellow.png`, `-black.png` et `-wax.png` sont dérivés de `public/assets/logo.JPG` ; remplacer le JPG puis régénérer ces PNG pour changer le logo.
- **Instagram / contact** : remplacer `https://instagram.com/lokas.gp` et `hello@lokas.gp` dans les pages.

## Notes techniques

- Aucun framework front, aucun build : HTML5 + CSS3 + JavaScript vanilla.
- Serveur : Express + `multer` (mémoire, 4 Mo max), `@supabase/supabase-js` (API + Storage), `pg` en option pour Postgres direct, `node:sqlite` pour le local.
- Les polices sont servies localement (`public/assets/fonts/`) : pas d'appel Google Fonts.
- Le site respecte `prefers-reduced-motion` sur la page manifeste.

---

Fait en Guadeloupe · 971.
