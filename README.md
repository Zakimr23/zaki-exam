# EduCore CBT — Aplikasi Ujian Sekolah Full-Stack (Database SQLite)

Aplikasi Computer Based Test (CBT) lengkap yang siap dijalankan di server lokal sekolah (LAN/Wi-Fi) maupun VPS/Cloud dengan penyimpanan database persisten **SQLite** (`data/educore_cbt.db`).

## Fitur Utama
1. **Database Persisten (`SQLite`) & Autentikasi `JWT` + `bcrypt`:**
   - Seluruh akun, soal, jawaban siswa per klik (*auto-save*), nilai akhir, dan log pelanggaran tersimpan permanen di file `data/educore_cbt.db`.
   - Kunci jawaban soal **tidak pernah dikirim ke browser siswa** saat ujian berlangsung; penilaian dihitung sepenuhnya di sisi server (*server-side grading*).
2. **Keamanan & Anti-Cheating:**
   - Deteksi perpindahan tab (`visibilitychange`), keluar fokus jendela (`blur`), keluar dari layar penuh (`Fullscreen`), klik kanan, dan tombol pintasan terlarang (`Ctrl+C`, `Ctrl+V`, `F12`, `PrintScreen`).
   - Alarm suara peringatan (*Web Audio API*) setiap pelanggaran terjadi.
   - Pemblokiran akun otomatis di database saat batas pelanggaran habis.
3. **Role Admin, Guru, dan Siswa:**
   - **Admin:** Mengatur jadwal ujian aktif hari ini, mengubah role pengguna, membuka blokir akun siswa sekaligus mereset seluruh jawaban ujiannya ke awal, mengaktifkan mode *Maintenance*, dan mengunduh *backup* database JSON.
   - **Guru:** Membuat paket ujian dengan rentang kelas target (misal `XI.F4` sampai `XI.F7`), membuat soal manual maupun impor dari file **CSV / JSON**, dan melihat rekap nilai.
   - **Siswa:** Mengikuti ujian sesuai kelas dan token, pengaturan ukuran huruf soal (`A-` / `A+`), serta tema terang/gelap.

## Cara Menjalankan
1. Pastikan **Node.js** (versi 18+) sudah terpasang di komputer/server.
2. Ekstrak folder ini, buka terminal di dalam folder `educore-cbt`, lalu jalankan:
   ```bash
   npm install
   npm start
   ```
3. Buka browser dan akses `http://localhost:3000` (atau gunakan IP lokal komputer server, misalnya `http://192.168.1.10:3000`, agar bisa diakses oleh seluruh siswa dalam satu jaringan Wi-Fi sekolah).

## Akun Bawaan Database
- **Admin:** `admin` / `admin123`
- **Guru:** `guru` / `guru123`
- **Siswa:** `siswa` / `siswa123` (Token ujian bawaan: `CBT2026`)
