# Konfigurasi Deploy Vercel (zaki-exam)

## Cara Penggunaan
1. Salin `vercel.json` dari arsip ini ke folder utama proyek `zaki-exam/` (sejajar dengan `server.js` dan `package.json`).
2. Sesuaikan `server.js` menggunakan template `server.js` di arsip ini:
   - Ubah path `DATA_DIR` agar mengarah ke `/tmp/data` saat di Vercel (`process.env.VERCEL === '1'`).
   - Pastikan `express.static` memakai `path.join(__dirname, 'public')`.
   - Tambahkan `module.exports = app;` di bagian paling bawah file.
3. Pastikan semua package tambahan yang dipakai di `server.js` (seperti `multer`, `jsonwebtoken`, `bcryptjs`, dll.) tetap tercantum di `dependencies` pada `package.json`.
