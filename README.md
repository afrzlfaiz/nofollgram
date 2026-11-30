# Instagram Unfollower Extension (Manifest V3)

Ekstensi browser (Chrome, Edge, dan Firefox) berbasis Vanilla JavaScript (Manifest V3) untuk menganalisis followers dan following Instagram secara lokal langsung dari sesi browser pengguna, tanpa server eksternal dan tanpa meminta Session ID.

## Fitur

- **Same-origin fetch dengan `credentials: "include"`**: Request keluar dari IP dan sesi login aktif di tab `https://www.instagram.com/`.
- **Kontrol popup**: Input username target, batas maksimal request per sesi (default konservatif: 40), Start, Stop, Resume, dan progress bar live.
- **Tahan henti & resume**: Loop berjalan di content script dan progres tiap halaman disimpan ke `chrome.storage.local`.
- **Rate limit & keamanan**: Jeda acak 1–3 detik antar request, backoff eksponensial untuk HTTP 429, serta berhenti otomatis saat terdeteksi checkpoint/challenge, sesi habis (401/403), akun private tak terjangkau, atau format respons berubah.
- **Halaman hasil lengkap**: Kategori **Unfollowers**, **Fans**, **Mutuals**, **Followers**, **Following**, pencarian real-time per kategori, kartu profil target, dan export CSV / JSON.

## Cara Memuat Ekstensi (Load Unpacked)

### Google Chrome / Microsoft Edge
1. Buka `chrome://extensions` (atau `edge://extensions`).
2. Aktifkan **Developer mode**.
3. Klik **Load unpacked** dan pilih folder proyek ini.
4. Buka tab `https://www.instagram.com/` dan pastikan sudah login.

### Mozilla Firefox
1. Buka `about:debugging#/runtime/this-firefox`.
2. Klik **Load Temporary Add-on...** dan pilih `manifest.json`.
3. Buka `https://www.instagram.com/` (jika diminta izin host pada menu Add-ons, pilih **Always Allow on www.instagram.com**).
