'use strict';
require('dotenv').config();

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const cookieSession = require('cookie-session');
const multer = require('multer');
const ExcelJS = require('exceljs');
const { DatabaseSync } = require('node:sqlite');

// ───────────────────────── Konfigurasi ─────────────────────────
const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 3000;
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
const APP_NAME = (process.env.APP_NAME || 'Pendataan Warga').trim();
const CLIENT_ID = process.env.DISCORD_CLIENT_ID || '';
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || '';
const SESSION_SECRET = process.env.SESSION_SECRET || '';
const ADMIN_IDS = new Set((process.env.ADMIN_DISCORD_IDS || '').split(',').map((s) => s.trim()).filter(Boolean));
const REQUIRED_GUILD_ID = (process.env.REQUIRED_GUILD_ID || '').trim();
const WEBHOOK_URL = (process.env.DISCORD_WEBHOOK_URL || '').trim();
const BOT_TOKEN = (process.env.DISCORD_BOT_TOKEN || '').trim();
const REJECT_CHANNEL_ID = (process.env.DISCORD_REJECT_CHANNEL_ID || '').trim();
const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB) || 8;
const DEV_LOGIN = !IS_PROD && process.env.DEV_LOGIN === '1';
const REDIRECT_URI = `${BASE_URL}/auth/discord/callback`;
const TZ = 'Asia/Jakarta';

if (!SESSION_SECRET || SESSION_SECRET.length < 16) {
  console.error('[FATAL] SESSION_SECRET belum diisi / terlalu pendek (min 16 karakter). Cek file .env');
  process.exit(1);
}
if (!CLIENT_ID || !CLIENT_SECRET) console.warn('[WARN] DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET belum diisi — login Discord tidak akan berfungsi.');
if (ADMIN_IDS.size === 0) console.warn('[WARN] ADMIN_DISCORD_IDS kosong — belum ada yang bisa membuka dashboard admin.');
if (!BOT_TOKEN) console.warn('[WARN] DISCORD_BOT_TOKEN belum diisi — user tidak akan dapat DM Discord saat datanya diverifikasi / ditolak.');

// ───────────────────────── Kategori pendataan ─────────────────────────
// Citizen ID & Nama IC selalu ada di semua kategori. Tambah kategori baru cukup di sini.
const JENIS_RUMAH = [
  'Bungalow',
  'Perumas A', 'Perumas B', 'Perumas C', 'Perumas D', 'Perumas E', 'Perumas F',
  'GVR A', 'GVR B',
  'SSV A', 'SSV B',
  'MSV',
  'OBR',
];
const KATEGORI = {
  rumah: {
    label: 'Pendataan Ulang Rumah',
    short: 'Rumah',
    icon: '🏠',
    color: '#34d399',
    fields: [
      { key: 'jenis_rumah', label: 'Jenis Rumah', type: 'select', options: JENIS_RUMAH },
      { key: 'nomor_rumah', label: 'Nomor Rumah', placeholder: 'Contoh: 1234 / A1', max: 16, pattern: '^[A-Za-z0-9-]+$', patternMsg: 'Nomor rumah hanya boleh huruf/angka (contoh: 1234 atau A1).' },
      { key: 'nama_rumah', label: 'Nama Rumah / Identifier', placeholder: 'Contoh: Rose House / 32057', max: 64 },
    ],
    photos: [
      { key: 'foto_playtime', label: 'Foto Keaktifan (/checkplaytime)', example: '/contoh/playtime.png', hint: 'Ketik /checkplaytime di kota, lalu screenshot panel yang menampilkan Nama, Status Aktif, Progress, dan Waktu Bermain.' },
      { key: 'foto_rumah', label: 'Foto Menu Housing (Nama Rumah / Identifier)', example: '/contoh/housing.png', hint: 'Buka menu Housing rumahmu, screenshot halaman Home yang menampilkan Nama Rumah/Identifier dan Owner.' },
    ],
    pengumuman: 'Pendataan ulang kepemilikan rumah untuk mengonfirmasi status kepemilikan dan keaktifan akun. Pemilik rumah yang tidak melakukan pendataan ulang hingga batas waktu dianggap tidak memperpanjang kepemilikan, sehingga hak kepemilikan rumah dapat dicabut. Data yang sudah terverifikasi akan ditandai ✅. Tidak menerima komplain atau perubahan data setelah masa pendataan berakhir.',
  },
  kendaraan: {
    label: 'Kendaraan One and Only',
    short: 'Kendaraan',
    icon: '🚗',
    color: '#e879f9',
    fields: [{ key: 'merk_mobil', label: 'Merk Mobil', placeholder: 'Contoh: Nissan GT-R R35', max: 64 }],
    photos: [],
    pengumuman: 'Bagi kalian yang memiliki kendaraan One and Only, segera lakukan pendataan ulang agar kendaraan tidak dinonaktifkan dari server.',
  },
  ped: {
    label: 'Ped Custom',
    short: 'Ped Custom',
    icon: '🧍',
    color: '#38bdf8',
    fields: [{ key: 'nama_ped', label: 'Nama Ped', placeholder: 'Nama ped custom kamu', max: 64 }],
    photos: [],
    pengumuman: 'Bagi kalian yang memiliki Ped Custom, segera lakukan pendataan ulang agar Ped kalian tidak dinonaktifkan dari server.',
  },
  halfped: {
    label: 'Custom Head / Half Ped',
    short: 'Head / Half Ped',
    icon: '🎭',
    color: '#818cf8',
    fields: [],
    photos: [],
    pengumuman: 'Maintenance bulanan bagi kalian yang memiliki Custom Head atau Half Ped. Segera lakukan maintenance agar Custom Head / Half Ped kalian tidak dinonaktifkan dari server.',
  },
};
const KAT_KEYS = Object.keys(KATEGORI);
const STATUS = ['pending', 'verified', 'rejected'];

// ───────────────────────── Database ─────────────────────────
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'database.sqlite'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kategori TEXT NOT NULL,
    periode TEXT NOT NULL,
    discord_id TEXT NOT NULL,
    discord_username TEXT NOT NULL,
    discord_name TEXT,
    citizen_id TEXT NOT NULL,
    nama_ic TEXT NOT NULL,
    data TEXT NOT NULL DEFAULT '{}',
    fotos TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending',
    catatan TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_sub_kat ON submissions(kategori, periode);
  CREATE INDEX IF NOT EXISTS idx_sub_discord ON submissions(discord_id);
  CREATE TABLE IF NOT EXISTS photos (
    filename TEXT PRIMARY KEY,
    submission_id INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    kategori TEXT PRIMARY KEY,
    aktif INTEGER NOT NULL DEFAULT 1,
    periode TEXT,
    mulai TEXT,
    selesai TEXT,
    pengumuman TEXT
  );
`);
for (const k of KAT_KEYS) {
  db.prepare('INSERT OR IGNORE INTO settings (kategori, aktif, pengumuman) VALUES (?, 1, ?)').run(k, KATEGORI[k].pengumuman);
}

const defaultPeriode = () => new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: TZ });
const getSetting = (k) => db.prepare('SELECT * FROM settings WHERE kategori = ?').get(k);
function openState(s, now = Date.now()) {
  if (!s.aktif) return 'closed';
  if (s.mulai && now < Date.parse(s.mulai)) return 'upcoming';
  if (s.selesai && now >= Date.parse(s.selesai)) return 'ended';
  return 'open';
}
function hydrate(r) {
  return { ...r, data: JSON.parse(r.data || '{}'), fotos: JSON.parse(r.fotos || '{}') };
}
function kategoriPublic() {
  return KAT_KEYS.map((key) => {
    const k = KATEGORI[key];
    const s = getSetting(key);
    return {
      key, label: k.label, short: k.short, icon: k.icon, color: k.color || '#22c3f3', fields: k.fields, photos: k.photos,
      pengumuman: s.pengumuman || '', periode: s.periode || defaultPeriode(),
      mulai: s.mulai, selesai: s.selesai, aktif: !!s.aktif, state: openState(s),
    };
  });
}
const wib = (utc) => new Date(utc.replace(' ', 'T') + 'Z').toLocaleString('id-ID', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' });

// ───────────────────────── App ─────────────────────────
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use(cookieSession({
  name: 'sess',
  keys: [SESSION_SECRET],
  maxAge: 7 * 24 * 60 * 60 * 1000,
  httpOnly: true,
  sameSite: 'lax',
  secure: BASE_URL.startsWith('https://'),
}));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});

const isAdmin = (req) => !!req.session?.user && ADMIN_IDS.has(req.session.user.id);
function requireLogin(req, res, next) {
  if (!req.session?.user) return res.status(401).json({ error: 'Silakan login dengan Discord terlebih dahulu.' });
  next();
}
function requireAdmin(req, res, next) {
  if (!req.session?.user) return res.status(401).json({ error: 'Belum login.' });
  if (!isAdmin(req)) return res.status(403).json({ error: 'Kamu bukan admin.' });
  next();
}
// Username / display name Discord bisa diganti user, tetapi Discord ID tidak pernah berubah.
// Perbarui nama di semua data milik ID tersebut agar dashboard & Excel selalu menampilkan nama terbaru.
function syncDiscordProfile(id, username, name) {
  if (!id || !username) return 0;
  const info = db.prepare(
    'UPDATE submissions SET discord_username = ?, discord_name = ? WHERE discord_id = ? AND (discord_username IS NOT ? OR discord_name IS NOT ?)'
  ).run(username, name, id, username, name);
  const n = Number(info.changes);
  if (n) console.log(`[Profil] nama Discord ${id} diperbarui → @${username} (${name}) di ${n} data`);
  return n;
}
function avatarUrl(u) {
  if (u.avatar) return `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128`;
  let idx = 0;
  try { idx = Number((BigInt(u.id) >> 22n) % 6n); } catch { /* id non-numerik */ }
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

// ───────────────────────── Auth Discord ─────────────────────────
app.get('/auth/discord', (req, res) => {
  if (!CLIENT_ID) return res.status(500).send('DISCORD_CLIENT_ID belum dikonfigurasi di server.');
  const state = crypto.randomBytes(16).toString('hex');
  req.session.oauthState = state;
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: REQUIRED_GUILD_ID ? 'identify guilds' : 'identify',
    state,
    prompt: 'none',
  });
  res.redirect(`https://discord.com/oauth2/authorize?${params}`);
});

app.get('/auth/discord/callback', async (req, res) => {
  const { code, state, error } = req.query;
  if (error) return res.redirect('/?error=' + encodeURIComponent('Login dibatalkan.'));
  if (!code || !state || state !== req.session.oauthState) {
    return res.redirect('/?error=' + encodeURIComponent('Sesi login tidak valid, silakan coba lagi.'));
  }
  req.session.oauthState = null;
  try {
    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: 'authorization_code',
        code: String(code), redirect_uri: REDIRECT_URI,
      }),
    });
    if (!tokenRes.ok) throw new Error('token ' + tokenRes.status + ' ' + (await tokenRes.text()));
    const token = await tokenRes.json();
    const auth = { Authorization: `${token.token_type} ${token.access_token}` };

    const meRes = await fetch('https://discord.com/api/users/@me', { headers: auth });
    if (!meRes.ok) throw new Error('users/@me ' + meRes.status);
    const me = await meRes.json();

    if (REQUIRED_GUILD_ID) {
      const gRes = await fetch('https://discord.com/api/users/@me/guilds', { headers: auth });
      const guilds = gRes.ok ? await gRes.json() : [];
      if (!Array.isArray(guilds) || !guilds.some((g) => g.id === REQUIRED_GUILD_ID)) {
        return res.redirect('/?error=' + encodeURIComponent('Kamu harus join server Discord kami terlebih dahulu.'));
      }
    }
    req.session.user = { id: me.id, username: me.username, name: me.global_name || me.username, avatar: me.avatar || null };
    syncDiscordProfile(me.id, me.username, req.session.user.name);
    res.redirect('/');
  } catch (e) {
    console.error('[OAuth] gagal:', e.message);
    res.redirect('/?error=' + encodeURIComponent('Gagal login Discord. Coba lagi.'));
  }
});

if (DEV_LOGIN) {
  console.warn('[WARN] DEV_LOGIN aktif — /auth/dev bisa login tanpa Discord. JANGAN dipakai di production.');
  app.get('/auth/dev', (req, res) => {
    const id = String(req.query.id || '100000000000000001').slice(0, 20);
    const name = String(req.query.name || 'DevUser').slice(0, 32);
    req.session.user = { id, username: name.toLowerCase(), name, avatar: null };
    syncDiscordProfile(id, req.session.user.username, name);
    res.redirect('/');
  });
}

app.get('/auth/logout', (req, res) => {
  req.session = null;
  res.redirect('/');
});

app.get('/api/me', (req, res) => {
  const u = req.session?.user;
  res.json({
    appName: APP_NAME,
    user: u ? { ...u, avatarUrl: avatarUrl(u) } : null,
    isAdmin: isAdmin(req),
    kategori: u ? kategoriPublic() : [],
    maxUploadMb: MAX_UPLOAD_MB,
    devLogin: DEV_LOGIN,
    dmNotif: !!BOT_TOKEN,
  });
});

// ───────────────────────── Validasi & upload ─────────────────────────
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

const MIME_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${MIME_EXT[file.mimetype]}`),
  }),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 4, fields: 30 },
  fileFilter: (req, file, cb) => {
    if (MIME_EXT[file.mimetype]) return cb(null, true);
    const err = new Error('bad type');
    err.code = 'BAD_TYPE';
    cb(err);
  },
});
const removeFile = (name) => name && fs.unlink(path.join(UPLOAD_DIR, path.basename(name)), () => {});

function loadKategori(req, res, next) {
  const key = req.params.kategori;
  if (!KATEGORI[key]) return res.status(404).json({ error: 'Kategori tidak dikenal.' });
  req.kat = { key, ...KATEGORI[key] };
  next();
}
function uploadFor(req, res, next) {
  upload.fields(req.kat.photos.map((p) => ({ name: p.key, maxCount: 1 })))(req, res, (err) => {
    if (!err) return next();
    for (const f of Object.values(req.files || {}).flat()) removeFile(f.filename);
    const msg =
      err.code === 'LIMIT_FILE_SIZE' ? `Ukuran foto maksimal ${MAX_UPLOAD_MB} MB.` :
      err.code === 'BAD_TYPE' ? 'File harus berupa gambar (JPG, PNG, WEBP, atau GIF).' :
      'Upload foto gagal.';
    res.status(400).json({ error: msg });
  });
}

// ───────────────────────── Notifikasi webhook (opsional) ─────────────────────────
async function notifyWebhook(kat, row, user) {
  if (!WEBHOOK_URL) return;
  try {
    const fields = [['Citizen ID', row.citizen_id], ['Nama IC', row.nama_ic]];
    for (const f of kat.fields) fields.push([f.label, row.data[f.key]]);
    fields.push(['Periode', row.periode]);
    const embed = {
      title: `${kat.icon} ${kat.label} — Data Baru #${row.id}`,
      color: 0x5865f2,
      fields: fields.map(([name, value]) => ({ name, value: String(value || '-').slice(0, 1024), inline: true })),
      author: { name: `${user.name} (@${user.username})`, icon_url: avatarUrl(user) },
      footer: { text: `Discord ID: ${user.id}` },
      timestamp: new Date().toISOString(),
    };
    const form = new FormData();
    const files = Object.values(row.fotos);
    for (let i = 0; i < files.length; i++) {
      form.append(`files[${i}]`, await fs.openAsBlob(path.join(UPLOAD_DIR, files[i])), files[i]);
    }
    if (files[0]) embed.image = { url: `attachment://${files[0]}` };
    form.append('payload_json', JSON.stringify({ embeds: [embed], allowed_mentions: { parse: [] } }));
    const r = await fetch(WEBHOOK_URL, { method: 'POST', body: form });
    if (!r.ok) console.warn('[Webhook] gagal:', r.status, await r.text());
  } catch (e) {
    console.warn('[Webhook] error:', e.message);
  }
}

// ───────────────────────── Notifikasi status ke user (Bot Discord) ─────────────────────────
// Kirim DM ke user yang mengisi form saat datanya diverifikasi atau ditolak admin.
// Syarat: DISCORD_BOT_TOKEN diisi & bot sudah di-invite ke server yang sama dengan user.
// Khusus penolakan: jika DM user tertutup dan DISCORD_REJECT_CHANNEL_ID diisi,
// notifikasi dikirim ke channel itu sambil mention user.
const NOTIFY_STATUS = ['verified', 'rejected'];
async function discordBot(pathname, body) {
  const r = await fetch(`https://discord.com/api/v10${pathname}`, {
    method: 'POST',
    headers: { Authorization: `Bot ${BOT_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(j.message || `HTTP ${r.status}`);
    e.code = j.code;
    throw e;
  }
  return j;
}

function statusEmbed(r, withData) {
  const kat = KATEGORI[r.kategori];
  const ok = r.status === 'verified';
  const fields = [];
  if (withData) {
    const list = [['Citizen ID', r.citizen_id], ['Nama IC', r.nama_ic], ...kat.fields.map((f) => [f.label, r.data[f.key]]), ['Periode', r.periode]];
    for (const [name, value] of list) fields.push({ name, value: String(value || '-').slice(0, 1024), inline: true });
  }
  if (ok) {
    fields.push({ name: 'Status', value: '✅ Data kamu sudah tercatat dan terverifikasi. Tidak perlu melakukan apa-apa lagi.' });
    if (r.catatan) fields.push({ name: '📝 Catatan Admin', value: String(r.catatan).slice(0, 1024) });
  } else {
    fields.push({ name: '📝 Alasan Penolakan', value: String(r.catatan || 'Tidak ada catatan dari admin.').slice(0, 1024) });
    const masihBuka = openState(getSetting(r.kategori)) === 'open';
    fields.push({
      name: 'Langkah Selanjutnya',
      value: masihBuka
        ? `Silakan perbaiki data kamu lalu kirim ulang lewat ${BASE_URL}`
        : 'Masa pendataan ini sudah ditutup. Hubungi admin jika ada pertanyaan.',
    });
  }
  const embed = {
    title: `${ok ? '✅' : '❌'} ${kat.icon} ${kat.label} — Data #${r.id} ${ok ? 'Terverifikasi' : 'Ditolak'}`,
    description: `Halo **${r.discord_name || r.discord_username}**, data yang kamu kirim di **${APP_NAME}** ${ok ? 'sudah **diverifikasi** oleh admin. Terima kasih!' : 'ditolak oleh admin.'}`,
    color: ok ? 0x57f287 : 0xed4245,
    fields,
    footer: { text: APP_NAME },
    timestamp: new Date().toISOString(),
  };
  if (/^https?:\/\//.test(BASE_URL)) embed.url = BASE_URL;
  return embed;
}

async function notifyStatus(raw) {
  if (!BOT_TOKEN) return { sent: false, reason: 'DISCORD_BOT_TOKEN belum diisi di server.' };
  const r = hydrate(raw);
  if (!NOTIFY_STATUS.includes(r.status)) return { sent: false, reason: 'Status ini tidak dikirimi notifikasi.' };
  try {
    const dm = await discordBot('/users/@me/channels', { recipient_id: r.discord_id });
    // Respons Discord memuat profil terbaru user → sekalian perbarui nama yang tersimpan
    const u = dm.recipients?.find((x) => x.id === r.discord_id);
    if (u?.username) {
      r.discord_username = u.username;
      r.discord_name = u.global_name || u.username;
      syncDiscordProfile(u.id, r.discord_username, r.discord_name);
    }
    await discordBot(`/channels/${dm.id}/messages`, { embeds: [statusEmbed(r, true)], allowed_mentions: { parse: [] } });
    return { sent: true, via: 'dm' };
  } catch (e) {
    console.warn(`[DM] gagal kirim ke ${r.discord_id} (data #${r.id}, ${r.status}):`, e.code || '', e.message);
    if (REJECT_CHANNEL_ID && r.status === 'rejected') {
      try {
        await discordBot(`/channels/${REJECT_CHANNEL_ID}/messages`, {
          content: `<@${r.discord_id}> data kamu ditolak admin. (DM kamu tertutup, jadi notifikasinya dikirim di sini.)`,
          embeds: [statusEmbed(r, false)], // data pribadi tidak ditampilkan di channel publik
          allowed_mentions: { users: [r.discord_id] },
        });
        return { sent: true, via: 'channel' };
      } catch (e2) {
        console.warn('[DM] fallback channel juga gagal:', e2.code || '', e2.message);
      }
    }
    const reason = e.code === 50007
      ? 'DM user tertutup atau user tidak satu server dengan bot.'
      : e.code === 10013 ? 'User Discord tidak ditemukan.' : e.message;
    return { sent: false, reason };
  }
}

// ───────────────────────── API User ─────────────────────────
app.post('/api/submit/:kategori', requireLogin, loadKategori, (req, res, next) => {
  const state = openState(getSetting(req.kat.key));
  if (state !== 'open') {
    const msg = state === 'upcoming' ? 'Pendataan ini belum dibuka.' : 'Pendataan ini sudah ditutup.';
    return res.status(403).json({ error: msg });
  }
  next();
}, uploadFor, (req, res) => {
  const u = req.session.user;
  const kat = req.kat;
  const files = req.files || {};
  const fail = (msg) => {
    for (const f of Object.values(files).flat()) removeFile(f.filename);
    res.status(400).json({ error: msg });
  };

  const citizen_id = clean(req.body.citizen_id, 32);
  const nama_ic = clean(req.body.nama_ic, 64);
  if (!citizen_id) return fail('Citizen ID wajib diisi.');
  if (!/^[A-Za-z0-9_-]+$/.test(citizen_id)) return fail('Citizen ID hanya boleh huruf, angka, "-" atau "_".');
  if (!nama_ic) return fail('Nama IC wajib diisi.');

  const data = {};
  for (const f of kat.fields) {
    const v = clean(req.body[f.key], f.max || 64);
    if (!v) return fail(`${f.label} wajib diisi.`);
    if (f.options && !f.options.includes(v)) return fail(`${f.label} tidak valid.`);
    if (f.pattern && !new RegExp(f.pattern).test(v)) return fail(f.patternMsg || `${f.label} tidak valid.`);
    data[f.key] = v;
  }
  const fotos = {};
  for (const p of kat.photos) {
    const f = files[p.key]?.[0];
    if (!f) return fail(`${p.label} wajib diupload.`);
    fotos[p.key] = f.filename;
  }

  const periode = getSetting(kat.key).periode || defaultPeriode();
  const dataJson = JSON.stringify(data);
  const dup = db.prepare(
    "SELECT id FROM submissions WHERE kategori = ? AND periode = ? AND citizen_id = ? AND data = ? AND status != 'rejected'"
  ).get(kat.key, periode, citizen_id, dataJson);
  if (dup) return fail(`Data ini sudah pernah dikirim untuk periode ${periode} (#${dup.id}).`);

  let id;
  db.exec('BEGIN');
  try {
    id = Number(db.prepare(`
      INSERT INTO submissions (kategori, periode, discord_id, discord_username, discord_name, citizen_id, nama_ic, data, fotos)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(kat.key, periode, u.id, u.username, u.name, citizen_id, nama_ic, dataJson, JSON.stringify(fotos)).lastInsertRowid);
    for (const fn of Object.values(fotos)) db.prepare('INSERT INTO photos (filename, submission_id) VALUES (?, ?)').run(fn, id);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }

  notifyWebhook(kat, { id, citizen_id, nama_ic, data, fotos, periode }, u);
  res.json({ ok: true, id });
});

app.get('/api/my', requireLogin, (req, res) => {
  res.json(db.prepare('SELECT * FROM submissions WHERE discord_id = ? ORDER BY id DESC').all(req.session.user.id).map(hydrate));
});

// User boleh membatalkan datanya sendiri selama masih "Menunggu" dan pendataan masih dibuka
app.delete('/api/my/:id', requireLogin, (req, res) => {
  const row = db.prepare('SELECT * FROM submissions WHERE id = ?').get(Number(req.params.id));
  if (!row || row.discord_id !== req.session.user.id) return res.status(404).json({ error: 'Data tidak ditemukan.' });
  if (row.status !== 'pending') return res.status(400).json({ error: 'Data yang sudah diproses admin tidak bisa dibatalkan.' });
  if (openState(getSetting(row.kategori)) !== 'open') return res.status(400).json({ error: 'Masa pendataan sudah berakhir, data tidak bisa diubah.' });
  deleteSubmission(row);
  res.json({ ok: true });
});

function deleteSubmission(row) {
  db.prepare('DELETE FROM submissions WHERE id = ?').run(row.id);
  db.prepare('DELETE FROM photos WHERE submission_id = ?').run(row.id);
  for (const fn of Object.values(JSON.parse(row.fotos || '{}'))) removeFile(fn);
}

// Foto hanya bisa dilihat oleh pemilik data atau admin
app.get('/foto/:name', requireLogin, (req, res) => {
  const name = path.basename(req.params.name);
  const row = db.prepare('SELECT s.discord_id FROM photos p JOIN submissions s ON s.id = p.submission_id WHERE p.filename = ?').get(name);
  if (!row) return res.status(404).send('Foto tidak ditemukan.');
  if (!isAdmin(req) && row.discord_id !== req.session.user.id) return res.status(403).send('Akses ditolak.');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(path.join(UPLOAD_DIR, name), (err) => err && !res.headersSent && res.status(404).end());
});

// ───────────────────────── API Admin ─────────────────────────
app.get('/api/admin/stats', requireAdmin, (req, res) => {
  const out = {};
  for (const k of KAT_KEYS) out[k] = { total: 0, pending: 0, verified: 0, rejected: 0 };
  for (const r of db.prepare('SELECT kategori, status, COUNT(*) n FROM submissions GROUP BY kategori, status').all()) {
    if (!out[r.kategori]) continue;
    out[r.kategori][r.status] = r.n;
    out[r.kategori].total += r.n;
  }
  const users = db.prepare('SELECT COUNT(DISTINCT discord_id) n FROM submissions').get().n;
  res.json({ kategori: out, users });
});

app.get('/api/admin/list/:kategori', requireAdmin, loadKategori, (req, res) => {
  const q = clean(req.query.q, 64);
  const status = clean(req.query.status, 16);
  const periode = clean(req.query.periode, 64);
  const where = ['kategori = ?'];
  const params = [req.kat.key];
  if (q) {
    const cols = ['citizen_id', 'nama_ic', 'data', 'discord_id', 'discord_username', 'discord_name'];
    where.push('(' + cols.map((c) => `${c} LIKE ?`).join(' OR ') + ')');
    cols.forEach(() => params.push(`%${q}%`));
  }
  if (STATUS.includes(status)) { where.push('status = ?'); params.push(status); }
  if (periode) { where.push('periode = ?'); params.push(periode); }
  const rows = db.prepare(`SELECT * FROM submissions WHERE ${where.join(' AND ')} ORDER BY id DESC`).all(...params).map(hydrate);
  const periodes = db.prepare('SELECT DISTINCT periode FROM submissions WHERE kategori = ? ORDER BY id DESC').all(req.kat.key).map((r) => r.periode);
  res.json({ rows, periodes });
});

app.patch('/api/admin/item/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const status = clean(req.body?.status, 16);
    if (!STATUS.includes(status)) return res.status(400).json({ error: 'Status tidak valid.' });
    const catatan = req.body?.catatan === undefined ? null : clean(req.body.catatan, 300);
    const notify = req.body?.notify !== false; // default: kirim DM
    const prev = db.prepare('SELECT status, catatan FROM submissions WHERE id = ?').get(id);
    if (!prev) return res.status(404).json({ error: 'Data tidak ditemukan.' });
    if (status === 'rejected' && !(catatan ?? prev.catatan ?? '').trim()) {
      return res.status(400).json({ error: 'Alasan penolakan wajib diisi.' });
    }
    db.prepare(
      "UPDATE submissions SET status = ?, catatan = COALESCE(?, catatan), updated_at = datetime('now') WHERE id = ?"
    ).run(status, catatan, id);
    // Kirim DM hanya saat status BERUBAH menjadi verified / ditolak (dan admin tidak mematikannya)
    let notif;
    if (notify && NOTIFY_STATUS.includes(status) && prev.status !== status) {
      notif = await notifyStatus(db.prepare('SELECT * FROM submissions WHERE id = ?').get(id));
    }
    res.json({ ok: true, notif });
  } catch (e) { next(e); }
});

// Kirim ulang notifikasi status (mis. setelah user membuka DM-nya)
app.post('/api/admin/item/:id/notify', requireAdmin, async (req, res, next) => {
  try {
    const row = db.prepare('SELECT * FROM submissions WHERE id = ?').get(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Data tidak ditemukan.' });
    if (!NOTIFY_STATUS.includes(row.status)) return res.status(400).json({ error: 'Notifikasi hanya untuk data yang sudah diverifikasi atau ditolak.' });
    res.json({ ok: true, notif: await notifyStatus(row) });
  } catch (e) { next(e); }
});

app.delete('/api/admin/item/:id', requireAdmin, (req, res) => {
  const row = db.prepare('SELECT * FROM submissions WHERE id = ?').get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Data tidak ditemukan.' });
  deleteSubmission(row);
  res.json({ ok: true });
});

app.put('/api/admin/settings/:kategori', requireAdmin, loadKategori, (req, res) => {
  const b = req.body || {};
  const iso = (v) => {
    if (!v) return null;
    const t = Date.parse(v);
    if (Number.isNaN(t)) throw new Error('Format tanggal tidak valid.');
    return new Date(t).toISOString();
  };
  try {
    const mulai = iso(b.mulai);
    const selesai = iso(b.selesai);
    if (mulai && selesai && Date.parse(selesai) <= Date.parse(mulai)) throw new Error('Tanggal selesai harus setelah tanggal mulai.');
    db.prepare('UPDATE settings SET aktif = ?, periode = ?, mulai = ?, selesai = ?, pengumuman = ? WHERE kategori = ?').run(
      b.aktif ? 1 : 0, clean(b.periode, 64) || null, mulai, selesai, String(b.pengumuman ?? '').trim().slice(0, 2000), req.kat.key
    );
    res.json({ ok: true, kategori: kategoriPublic().find((k) => k.key === req.kat.key) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/admin/export.xlsx', requireAdmin, async (req, res) => {
  const onlyKat = KATEGORI[req.query.kategori] ? [req.query.kategori] : KAT_KEYS;
  const periode = clean(req.query.periode, 64);
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();

  for (const key of onlyKat) {
    const kat = KATEGORI[key];
    const ws = wb.addWorksheet(kat.short.replace(/[\\/*?:[\]]/g, '-').slice(0, 31));
    ws.columns = [
      { header: 'No', key: 'id', width: 6 },
      { header: 'Periode', key: 'periode', width: 16 },
      { header: 'Citizen ID', key: 'citizen_id', width: 14 },
      { header: 'Nama IC', key: 'nama_ic', width: 24 },
      ...kat.fields.map((f) => ({ header: f.label, key: 'f_' + f.key, width: Math.max(14, f.label.length + 4) })),
      ...kat.photos.map((p) => ({ header: p.label, key: 'p_' + p.key, width: 18 })),
      { header: 'Discord ID', key: 'discord_id', width: 21 },
      { header: 'Discord Username', key: 'discord_username', width: 20 },
      { header: 'Discord Name', key: 'discord_name', width: 20 },
      { header: 'Status', key: 'status', width: 11 },
      { header: 'Catatan Admin', key: 'catatan', width: 24 },
      { header: 'Waktu Input (WIB)', key: 'waktu', width: 22 },
    ];
    const params = [key];
    let sql = 'SELECT * FROM submissions WHERE kategori = ?';
    if (periode) { sql += ' AND periode = ?'; params.push(periode); }
    for (const raw of db.prepare(sql + ' ORDER BY id').all(...params)) {
      const r = hydrate(raw);
      const values = { ...r, discord_id: String(r.discord_id), waktu: wib(r.created_at) };
      for (const f of kat.fields) values['f_' + f.key] = r.data[f.key] ?? '';
      const row = ws.addRow(values);
      for (const p of kat.photos) {
        if (!r.fotos[p.key]) continue;
        const cell = row.getCell('p_' + p.key);
        cell.value = { text: 'Lihat Foto', hyperlink: `${BASE_URL}/foto/${r.fotos[p.key]}` };
        cell.font = { color: { argb: 'FF0563C1' }, underline: true };
      }
    }
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF5865F2' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const nameKat = onlyKat.length === 1 ? '-' + onlyKat[0] : '';
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="pendataan${nameKat}-${stamp}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
});

// ───────────────────────── Halaman ─────────────────────────
app.get('/admin', (req, res) => {
  if (!req.session?.user) return res.redirect('/');
  if (!isAdmin(req)) return res.status(403).sendFile(path.join(__dirname, 'views', '403.html'));
  res.sendFile(path.join(__dirname, 'views', 'admin.html'));
});
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html' }));
app.use((req, res) => res.status(404).json({ error: 'Tidak ditemukan.' }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan di server.' });
});

app.listen(PORT, () => {
  console.log(`✔ ${APP_NAME} berjalan di ${BASE_URL} (port ${PORT})`);
  console.log(`  Redirect URI Discord: ${REDIRECT_URI}`);
  console.log(`  Data disimpan di: ${DATA_DIR}`);
});
