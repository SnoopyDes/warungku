# WarungKu · panduan dan status uji

## Membuka aplikasi di Windows
1. Gunakan Node.js 24 dan klik dua kali Mulai-WarungKu.cmd. Jika menggunakan ZIP, ekstrak dahulu. Pemasangan pertama perlu internet untuk npm ci dan build.
2. Buka http://127.0.0.1:3410. Salin kunci penyiapan dari file .local/penyiapan.txt di folder aplikasi langsung ke formulir Super Admin. Jangan kirim kunci atau kata sandi di chat.
3. Buat admin, masuk, lalu buat pemilik melalui Tambah pemilik. Keluar dan login dengan akun pemilik. Mode awal Private menutup pendaftaran bebas.
4. Tambah barang di Katalog. Pilih Stok untuk penerimaan, stok keluar, opname atau transfer. Laporan memakai tanggal WIB. Coba demo tanpa akun untuk simulasi dengan data contoh terpisah.
5. Biarkan terminal terbuka. Tekan Ctrl+C untuk berhenti. Data lokal ada di .local/state.json. Jangan membagikan file ini. Salin seluruh folder .local ke tempat aman setelah menghentikan server untuk membuat cadangan independen. Jalankan hanya satu proses lokal pada folder data yang sama. Mode ini hanya tersedia di komputer tersebut dan tidak menyinkron ke cloud.

## Server online
- Build memakai npm ci lalu npm run build. Jalankan npm start atau gunakan hosting Next.js. Mode tanpa konfigurasi hanya membuka demo di memori browser. Akses akun nyata memerlukan konfigurasi berikut.
- Pada proyek Supabase yang dikhususkan untuk aplikasi ini jalankan server/schema.sql. Tabel dikunci dari peran anon dan authenticated. Variabel server SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY dan SUPABASE_ANON_KEY wajib diisi di hosting. WARUNG_SETUP_KEY harus acak, minimal 32 karakter, untuk penyiapan admin pertama. Hapus variabel penyiapan setelah admin tersedia. Jangan menambahkan prefix NEXT_PUBLIC ke kunci rahasia.
- Sesi aplikasi memakai cookie HTTP-only selama 12 jam. Kata sandi di-hash dengan scrypt. Supabase Auth mengirim OTP saat login pertama dan setiap login bila admin menyalakan opsi itu. Atur template email OTP Supabase agar menampilkan {{ .Token }}. Uji SMTP dan pengiriman kode dengan akun uji sebelum penggunaan. Pendaftaran ke Supabase saja tidak memberikan akses ke data WarungKu.
- Push opsional memerlukan VAPID_CONTACT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY dan CRON_SECRET pada server. Konfigurasi vercel.json menjadwalkan satu pemanggilan /api per hari sekitar tengah malam WIB. Untuk pengiriman sesuai jam pilihan perangkat, gunakan penjadwal lebih sering dengan header Authorization Bearer dari CRON_SECRET. Izin browser juga diperlukan. Push dikirim saat jadwal berjalan, bukan seketika. Backup jatuh tempo diperiksa saat permintaan API masuk atau cron berjalan.
- Uji login dua warung, isolasi file, aktivasi ulang akun, konkurensi, laporan, pemulihan di salinan, cron dan notifikasi sebelum memakai data penting. Jangan memasukkan data asli ke demo.

## Cakupan dan keterbatasan
- Versi ini ditujukan untuk uji coba. Satu objek JSON per instalasi mencakup akun, seluruh warung, lampiran dan versi backup. Supabase menyimpan objek itu dalam satu baris PostgreSQL dengan cek revisi saat menulis. Pemisahan warung dilakukan server. Kebijakan database menutup akses langsung untuk seluruh pengguna biasa. Belum ada tabel terpisah per warung, penyimpanan objek untuk foto, atau cadangan di luar database otomatis.
- Snapshot melindungi dari salah edit, tetapi tidak dari hilangnya database. Ukuran foto, jumlah barang dan jumlah backup memengaruhi biaya serta waktu respons. Impor atau respons besar bisa mencapai batas hosting. Gunakan sampel kecil. Pulihkan versi stok beserta katalog dan transaksi terkait. Restore penuh mempertahankan akun dan log.
- Pembaruan antartab diperiksa setiap 15 detik. Catatan lama yang sudah berubah ditolak oleh cek versi server. Periksa isi formulir sebelum mengirim ulang. Hasil uang menggunakan angka JavaScript, modal dihitung hingga enam desimal. Laba berdasarkan catatan manual. Angka non-IDR dan pembulatan akuntansi perlu validasi.
- Dasbor dan laporan bisa menampilkan semua cabang. Form yang mengubah stok memakai satu cabang. Transfer perlu akses kedua cabang. Cabang tanpa izin tidak ditampilkan. Pembalikan oleh pemilik berlaku untuk stok keluar. Koreksi lain dapat dicatat lewat opname.
- Pengguna akun bersama perlu keluar secara eksplisit. Karyawan tanpa izin modal dapat mengirim draf untuk pemilik. Hanya perangkat dengan BarcodeDetector yang mendukung pemindaian kamera. Ketik kode atau gunakan pemindai USB pada perangkat lain.
- Versi ini belum mencakup pemulihan kata sandi mandiri, atau pemberitahuan kegagalan backup lewat kanal independen.

## Uji ulang
npm test menjalankan tes modul, hak akses, pemulihan dan skema SQL dengan PGlite. npm run build lalu node e2e.mjs menjalankan Edge headless pada Windows dan proses sementara port 3473 dengan data uji terpisah. Lakukan pengujian tanpa konfigurasi cloud aktif di mesin uji.
