# Iuno Scraper: Setup dengan Clone

🌐 **Bahasa:** [English](SETUP.md) · Bahasa Indonesia

---

## Yang dibutuhkan

- [Node.js](https://nodejs.org) **versi 20 atau lebih baru**
- [Git](https://git-scm.com)
- Akun WhatsApp untuk bot

Cek dulu:

```bash
node -v
git --version
```

## 1. Clone repository

```bash
git clone https://github.com/not-incogn170/iuno-aislop-edition.git
cd iuno-aislop-edition
```

## 2. Instal dependensi

```bash
npm install
```

## 3. Atur konfigurasi

```bash
cp .env.example .env
```

Di Windows (PowerShell): `copy .env.example .env`

Buka `.env` lalu isi minimal dua baris ini:

```ini
OWNER_NUMBER=628123456789   # nomor kamu, pakai kode negara, tanpa "+"
BOT_NUMBER=628987654321     # nomor bot (untuk login pakai kode pairing)
```

Kunci opsional (kosongkan jika fiturnya tidak dipakai):

| Kunci | Fitur |
|---|---|
| `MAL_CLIENT_ID` | Perintah MyAnimeList ([daftar di sini](https://myanimelist.net/apiconfig), App Type: other) |
| `SAUCENAO_API_KEY` | `/sauce` untuk manga dan artwork ([daftar di sini](https://saucenao.com)) |
| `R34_API_KEY`, `R34_USER_ID` | `/r34` |

> [!WARNING]
> Jangan pernah membagikan atau meng-commit `.env` dan folder `auth/`.

## 4. Jalankan

```bash
npm start
```

## 5. Hubungkan WhatsApp

Di HP bot: **WhatsApp → Pengaturan → Perangkat tertaut → Tautkan perangkat → Tautkan dengan nomor telepon**, lalu masukkan kode pairing yang muncul di terminal.

Kalau `BOT_NUMBER` kosong, yang muncul adalah kode QR. Pindai dari layar yang sama.

Kalau muncul `Bot is ready.`, berarti berhasil. Kamu hanya perlu menautkan sekali.

## 6. Coba

Kirim `/menu` atau `/up` ke bot.

## Agar bot jalan terus

```bash
npm install -g pm2
pm2 start index.js --name iuno
pm2 save
```

## Update nanti

```bash
git pull
npm install
pm2 restart iuno   # atau hentikan bot lalu jalankan `npm start` lagi
```

`.env`, `auth/`, dan `data.json` tidak dilacak Git, jadi update tidak akan menimpanya.

## Masalah umum

| Masalah | Solusi |
|---|---|
| `git clone` gagal | Cek koneksi internet dan pastikan URL repository benar dan publik |
| `npm install` gagal | Pastikan Node 20+ dan Git sudah terpasang, lalu coba lagi |
| Pesan `Logged out` | Hapus folder `auth/`, jalankan `npm start`, tautkan lagi |
| `Connection replaced` | Bot sedang jalan di tempat lain. Hentikan salah satunya |
| Perintah bilang "not set up" | Isi kuncinya di `.env` lalu jalankan ulang bot |
