# Sistem Pendataan Warga (Login Discord)

Aplikasi web form pendataan dengan login Discord, dashboard admin untuk monitoring, database SQLite, dan export Excel.

## Fitur
- **Login wajib via Discord** (OAuth2). Opsional: hanya member server Discord tertentu.
- **4 kategori pendataan** (sesuai template pengumuman):
  | Kategori | Isian |
  |---|---|
  | 🏠 Pendataan Ulang Rumah | Citizen ID, Nama IC, Jenis Rumah (Bungalow / Perumas A–F / GVR A–B / SSV A–B / MSV / OBR), Nomor Rumah, Nama Rumah / Identifier, **Foto Keaktifan (/checkplaytime)** + **Foto Menu Housing** |
  | 🚗 Kendaraan One and Only | Citizen ID, Nama IC, Merk Mobil |
  | 🧍 Ped Custom | Citizen ID, Nama IC, Nama Ped |
  | 🎭 Custom Head / Half Ped (maintenance bulanan) | Citizen ID, Nama IC |
- Setelah login, user **memilih dulu pendataan apa** yang mau diisi (kartu per kategori: status dibuka/ditutup, periode, dan status data terakhirnya), lalu masuk ke form. Ada menu **Riwayat Saya** dengan tanda jika ada data yang ditolak.
- Tampilan gelap dengan aksen cyan, responsif untuk HP. Warna & ikon kategori diatur lewat `color` di objek `KATEGORI`.
- Form rumah menampilkan **contoh foto yang benar** (folder `public/contoh/`), upload bisa klik, drag & drop, atau Ctrl+V.
- **Preview laporan** live dengan format seperti template Discord.
- **Periode pendataan per kategori**: admin atur nama periode, tanggal mulai & berakhir (WIB), dan teks pengumuman. Di luar periode form otomatis tertutup.
- Setiap data menyimpan **Discord ID, username, display name**, dan nama periode.
- Cegah data dobel (data sama di periode yang sama), dan admin diberi tanda **⚠ dobel** jika satu nomor rumah diklaim lebih dari satu orang.
- User bisa cek **riwayat & status** (⏳ Menunggu / ✅ Terverifikasi / ❌ Ditolak + catatan admin), dan membatalkan data yang masih menunggu selama periode masih dibuka.
- **Dashboard Admin** (`/admin`): statistik per kategori, pencarian, filter status & periode, lihat foto, ubah status, catatan, salin format laporan, hapus, auto-refresh 30 detik.
- **Export Excel** semua kategori (1 sheet per kategori) atau per kategori/periode, lengkap dengan data Discord & link foto.
- Opsional: **notifikasi ke channel Discord** (webhook) setiap ada data baru beserta fotonya.
- Opsional: **DM Discord otomatis ke user saat datanya diverifikasi ✅ atau ditolak ❌** admin. DM penolakan berisi data + alasan penolakan (butuh Bot Discord, lihat langkah 1b). Admin bisa kirim ulang lewat tombol 🔔.

Data disimpan di folder `data/` → `database.sqlite` dan `uploads/` (foto).

**Menambah kategori baru** (mis. pendataan motor): cukup tambahkan entri di objek `KATEGORI` di `server.js` — form, dashboard, dan Excel ikut otomatis.

---

## 1. Setup Aplikasi Discord (sekali saja)
1. Buka https://discord.com/developers/applications → **New Application**.
2. Menu **OAuth2**:
   - Salin **Client ID** dan **Client Secret** (klik *Reset Secret* bila perlu).
   - Pada **Redirects**, tambahkan: `https://DOMAIN-KAMU/auth/discord/callback`
     (untuk lokal: `http://localhost:3000/auth/discord/callback`). Harus sama persis dengan `BASE_URL` + `/auth/discord/callback`.
3. Ambil **Discord User ID** admin: Discord → Settings → Advanced → aktifkan *Developer Mode*, lalu klik kanan profil → *Copy User ID*.

## 1b. Setup Bot untuk DM penolakan (opsional)
Login OAuth tidak bisa mengirim DM, jadi dipakai **bot** (boleh di aplikasi Discord yang sama).
1. Di aplikasi yang sama → menu **Bot** → *Reset Token* → salin ke `DISCORD_BOT_TOKEN`.
2. Invite bot ke server Discord kamu (ganti `CLIENT_ID`):
   `https://discord.com/oauth2/authorize?client_id=CLIENT_ID&scope=bot&permissions=3072`
3. Bot hanya bisa DM user yang **satu server** dengan bot dan tidak menutup DM dari member server.
   Untuk user yang DM-nya tertutup, isi `DISCORD_REJECT_CHANNEL_ID` (ID channel) — bot akan mention user di channel itu
   (hanya alasan penolakan, tanpa Citizen ID/data lain).

Cara pakai: di dashboard admin pilih **✅ Verified** atau **❌ Ditolak** di kolom status (atau klik 📝), lalu muncul **form review**:
- Ringkasan data user, pilihan keputusan (Menunggu / Diterima / Ditolak).
- **Alasan penolakan wajib diisi** (ada tombol alasan cepat). Catatan untuk data diterima opsional dan ikut dikirim di DM.
- Centang/hapus centang **Kirim notifikasi DM Discord ke user**.

Status baru tersimpan setelah form disimpan. Admin melihat apakah DM berhasil.
DM hanya dikirim saat status *berubah* menjadi Verified / Ditolak. Untuk mengirim ulang, klik tombol 🔔 di baris data tersebut.
Channel cadangan (`DISCORD_REJECT_CHANNEL_ID`) hanya dipakai untuk penolakan.

## 2. Konfigurasi
Salin `.env.example` menjadi `.env`, lalu isi:

| Variabel | Keterangan |
|---|---|
| `BASE_URL` | URL publik aplikasi, mis. `https://pendataan.domainkamu.com` |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | Dari langkah 1 |
| `SESSION_SECRET` | String acak panjang (min 32 karakter) |
| `APP_NAME` | Judul aplikasi, mis. `Pendataan Nusa V` |
| `ADMIN_DISCORD_IDS` | ID Discord admin, pisahkan dengan koma |
| `REQUIRED_GUILD_ID` | *(opsional)* ID server Discord; hanya member server ini yang boleh login |
| `DISCORD_WEBHOOK_URL` | *(opsional)* webhook channel untuk notifikasi data baru |
| `DISCORD_BOT_TOKEN` | *(opsional)* token bot untuk DM user saat datanya diverifikasi / ditolak (langkah 1b) |
| `DISCORD_REJECT_CHANNEL_ID` | *(opsional)* channel cadangan jika DM user tertutup |

Buat `SESSION_SECRET` acak cepat:
```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 3. Menjalankan

### Opsi A — Langsung dengan Node.js (VPS / lokal)
Butuh **Node.js 22.13+** (disarankan Node 24).
```
npm install
npm start
```
Buka `http://localhost:3000`. Untuk VPS, pakai `pm2` agar tetap jalan:
```
npm i -g pm2
pm2 start npm --name pendataan -- start
pm2 save
```
Lalu pasang reverse proxy (Nginx/Caddy) + HTTPS ke port 3000.

### Opsi B — Docker
```
docker compose up -d --build
```
Data tersimpan di folder `./data` di host.

### Opsi C — Railway / Render / Fly.io dll
1. Upload project ke GitHub, lalu deploy dari repo (Dockerfile sudah tersedia).
2. Isi Environment Variables sesuai tabel di atas (+ `NODE_ENV=production`).
3. **Penting:** pasang **Volume / Persistent Disk** ke `/app/data` — kalau tidak, database & foto akan hilang setiap redeploy.
4. Set `BASE_URL` ke domain yang diberikan platform, dan daftarkan redirect-nya di Discord Developer Portal.

## Testing lokal tanpa Discord
Isi `.env` dengan `DEV_LOGIN=1` (dan jangan set `NODE_ENV=production`), maka muncul tombol **Dev Login** di halaman login.
Untuk jadi admin saat testing: `http://localhost:3000/auth/dev?id=<ID yg ada di ADMIN_DISCORD_IDS>&name=Admin`.
Fitur ini **otomatis mati** saat `NODE_ENV=production`.

## Backup
Cukup salin folder `data/` (berisi `database.sqlite` dan `uploads/`). Atau unduh Excel dari dashboard admin.

## Struktur
```
server.js          # backend (Express, OAuth Discord, API, export Excel)
public/            # halaman form user (index.html, app.js, style.css, admin.js)
views/             # halaman admin (hanya bisa dibuka admin)
data/              # database & foto (dibuat otomatis)
```
