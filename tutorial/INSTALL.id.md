# Iuno Scraper: Panduan Instalasi

🌐 **Bahasa:** [English](INSTALL.md) · Bahasa Indonesia

---

## Yang dibutuhkan

- [Node.js](https://nodejs.org) **versi 20 atau lebih baru**
- [Git](https://git-scm.com)
- Akun WhatsApp untuk bot

## 1. Ambil kodenya

```bash
unzip Iuno.zip -d Iuno
cd Iuno
```

## 2. Instal

```bash
npm install
```

## 3. Atur konfigurasi

```bash
cp .env.example .env
```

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

## Masalah umum

| Masalah | Solusi |
|---|---|
| Pesan `Logged out` | Hapus folder `auth/`, jalankan `npm start`, tautkan lagi |
| `Connection replaced` | Bot sedang jalan di tempat lain. Hentikan salah satunya |
| `npm install` gagal | Pastikan Node 20+ dan Git sudah terpasang, lalu coba lagi |
| Perintah bilang "not set up" | Isi kuncinya di `.env` lalu jalankan ulang bot |
