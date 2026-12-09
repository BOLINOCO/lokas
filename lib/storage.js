'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif'
};

const BUCKET = process.env.SUPABASE_BUCKET || 'boards';
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const UPLOAD_DIR = process.env.LOKAS_UPLOADS || path.join(__dirname, '..', 'uploads');

const remote = Boolean(SUPABASE_URL && SUPABASE_KEY);
let client = null;

function supabase() {
  if (!client) {
    // Chargé uniquement si la prod Supabase est configurée.
    const { createClient } = require('@supabase/supabase-js');
    client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
  }
  return client;
}

function safeName(mimetype) {
  const ext = EXTENSIONS[mimetype];
  if (!ext) throw new Error('Format d’image non supporté (JPG, PNG, WEBP, GIF, AVIF).');
  return `listings/${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
}

async function save(buffer, mimetype) {
  const name = safeName(mimetype);

  if (remote) {
    const { error } = await supabase()
      .storage
      .from(BUCKET)
      .upload(name, buffer, { contentType: mimetype, upsert: false });
    if (error) throw new Error(`Upload photo impossible : ${error.message}`);
    const { data } = supabase().storage.from(BUCKET).getPublicUrl(name);
    return data.publicUrl;
  }

  if (process.env.VERCEL) {
    throw new Error('Upload indisponible : configure SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY.');
  }

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const filename = path.basename(name);
  await fs.promises.writeFile(path.join(UPLOAD_DIR, filename), buffer);
  return `/uploads/${filename}`;
}

function remotePath(src) {
  if (!src) return null;
  const markers = [
    `/storage/v1/object/public/${BUCKET}/`,
    `/storage/v1/object/sign/${BUCKET}/`,
    `/storage/v1/object/authenticated/${BUCKET}/`
  ];
  for (const marker of markers) {
    const index = src.indexOf(marker);
    if (index >= 0) return decodeURIComponent(src.slice(index + marker.length).split('?')[0]);
  }
  return null;
}

async function remove(src) {
  if (!src) return;

  if (src.startsWith('/uploads/')) {
    await fs.promises.unlink(path.join(UPLOAD_DIR, path.basename(src))).catch(() => {});
    return;
  }

  if (remote) {
    const name = remotePath(src);
    if (name) await supabase().storage.from(BUCKET).remove([name]).catch(() => {});
  }
}

module.exports = {
  EXTENSIONS,
  remote,
  save,
  remove
};
