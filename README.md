# Konfigurasi Deploy Vercel (zaki-exam)

## Cara Penggunaan
1. Salin `vercel.json` dari arsip ini ke folder utama proyek `zaki-exam/` (sejajar dengan `server.js` dan `package.json`).
2. Sesuaikan `server.js` menggunakan template `server.js` di arsip ini:
   - Ubah path `DATA_DIR` agar mengarah ke `/tmp/data` saat di Vercel (`process.env.VERCEL === '1'`).
   - Pastikan `express.static` memakai `path.join(__dirname, 'public')`.
   - Tambahkan `module.exports = app;` di bagian paling bawah file.
3. Pastikan semua package tambahan yang dipakai di `server.js` (seperti `multer`, `jsonwebtoken`, `bcryptjs`, dll.) tetap tercantum di `dependencies` pada `package.json`.

---

## Peningkatan (Desember 2026)

**Keamanan**
- Perbaikan XSS: semua data pengguna (nama, kelas, judul, soal) kini di-escape. Sebelumnya siswa bisa mendaftar dengan nama berisi skrip yang berjalan di browser admin/guru.
- Batas waktu ditegakkan di server (jawaban setelah waktu habis ditolak; sesi kedaluwarsa otomatis dikumpulkan).
- Validasi jawaban (opsi A–E, soal harus milik ujian tsb), simpan jawaban atomik, dan submit ganda dicegah.
- Rate limit login, validasi username/password saat registrasi.
- Urutan soal diacak per siswa.

**Pengalaman ujian**
- Header ujian responsif di HP (timer & pelanggaran tidak lagi terpotong).
- Timer berbasis tenggat (akurat), peringatan sisa 5 menit & 1 menit.
- Autosave dengan antrean ulang + banner saat offline; submit mencoba ulang jika gagal.
- Tandai ragu-ragu, bilah progres, pintasan keyboard (A–E, panah, F), konfirmasi menampilkan nomor yang belum dijawab.

**Guru**
- Rekap nilai dengan statistik (rata-rata, tertinggi/terendah, ketuntasan KKM) dan unduh CSV.

## PENTING sebelum dipakai ujian sungguhan
1. **Set `JWT_SECRET`** di Environment Variables Vercel.
2. **Database di Vercel (`/tmp`) tidak permanen** — data (siswa, soal, nilai) hilang saat instance direstart. Untuk ujian nyata pakai database eksternal (mis. Turso/libSQL, Neon Postgres, Supabase), atau jalankan di VPS/Render dengan disk persisten. Unduh backup dari panel admin secara berkala.
3. **Ganti password bawaan** (`admin123`, `guru123`, `siswa123`).
