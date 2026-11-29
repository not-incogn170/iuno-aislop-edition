# Iuno Scraper: Setup dengan Clone

🌐 **Bahasa:** [English](INSTALL.md) · Bahasa Indonesia

💻 **Bisa dipakai di:** Windows · Linux

Setiap langkah di bawah menampilkan perintah untuk kedua sistem. Pakai yang sesuai dengan komputermu dan lewati yang lain.

---

## Yang dibutuhkan

| | Windows | Linux |
|---|---|---|
| [Node.js](https://nodejs.org) **versi 20 atau lebih baru** | wajib | wajib |
| [Git](https://git-scm.com) | wajib | wajib |
| Python 3.9 atau lebih baru | tidak perlu | perlu untuk downloader (`/dl`, `/mp3`) |
| Akun WhatsApp untuk bot | wajib | wajib |

ffmpeg (stiker, audio, konversi video) sudah disertakan bersama bot. Kalau di komputermu sudah terpasang ffmpeg, bot memakai yang itu.

## 0. Pasang kebutuhannya

Lewati langkah ini kalau `node -v` sudah menunjukkan versi 20 ke atas dan `git --version` berfungsi.

### Windows

Buka **PowerShell** lalu jalankan:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
```

Tidak ada `winget`? Unduh installer dari [nodejs.org](https://nodejs.org) dan [git-scm.com](https://git-scm.com).

Setelah itu **tutup PowerShell lalu buka lagi**, supaya program yang baru dipasang terbaca.

### Linux

**Debian / Ubuntu**

```bash
sudo apt update
sudo apt install -y git python3 curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

Paket `nodejs` di repositori bawaan Debian dan Ubuntu sering lebih lama dari versi 20, makanya Node dipasang lewat NodeSource.

**Fedora**

```bash
sudo dnf install -y nodejs git python3
```

**Arch**

```bash
sudo pacman -S --needed nodejs npm git python
```

### Cek (kedua sistem)

```bash
node -v
git --version
```

Di Linux jalankan juga `python3 --version`.

## 1. Clone repository

Sama di kedua sistem:

```bash
git clone https://github.com/not-incogn170/iuno-aislop-edition.git
cd iuno-aislop-edition
```

## 2. Instal dependensi

```bash
npm install
```

## 3. Atur konfigurasi

Salin file pengaturan contoh.

**Windows (PowerShell)**

```powershell
copy .env.example .env
notepad .env
```

**Linux**

```bash
cp .env.example .env
nano .env
```

Isi minimal dua baris ini:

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

Sama di kedua sistem:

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

Kalau terminal ditutup, bot ikut berhenti. Supaya bot jalan di latar belakang, pakai pm2.

### Windows

```powershell
npm install -g pm2
pm2 start index.js --name iuno
pm2 save
```

pm2 tidak menyala sendiri saat Windows dihidupkan. Supaya bot jalan setiap kali login, buat tugas terjadwal (ganti folder sesuai tempat kamu meng-clone bot):

```powershell
schtasks /create /tn "Iuno" /sc onlogon /tr "cmd /c cd /d C:\path\to\iuno-aislop-edition && node index.js"
```

### Linux

```bash
sudo npm install -g pm2
pm2 start index.js --name iuno
pm2 save
pm2 startup
```

`pm2 startup` menampilkan satu perintah lagi. Salin dan jalankan, maka bot akan menyala otomatis setelah reboot.

Pakai panel hosting? Unggah proyeknya, jalankan `npm install` sekali di konsol panel, lalu isi perintah startup dengan `npm start`.

Perintah pm2 yang berguna di kedua sistem: `pm2 logs iuno`, `pm2 restart iuno`, `pm2 stop iuno`.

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
| `node` atau `git` "not recognized" (Windows) | Tutup PowerShell lalu buka lagi. Kalau masih gagal, pasang ulang dan centang opsi tambah ke PATH |
| `npm.ps1 cannot be loaded because running scripts is disabled` (Windows) | Jalankan `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` sekali, atau pakai Command Prompt (`cmd`) sebagai ganti PowerShell |
| `npm install` gagal | Pastikan Node 20+ dan Git sudah terpasang, lalu coba lagi |
| Node lebih lama dari 20 (Linux) | Pasang dari NodeSource seperti di langkah 0, lalu cek lagi dengan `node -v` |
| `EACCES: permission denied` saat `npm install -g` (Linux) | Jalankan dengan `sudo`, seperti di langkah pm2 di atas |
| `Python 3.9+ is required for the downloader` (Linux) | Pasang Python 3 (`sudo apt install python3`), lalu jalankan ulang bot |
| Pesan `Logged out` | Hapus folder `auth/`, jalankan `npm start`, tautkan lagi |
| `Connection replaced` | Bot sedang jalan di tempat lain. Hentikan salah satunya |
| Perintah bilang "not set up" | Isi kuncinya di `.env` lalu jalankan ulang bot |
