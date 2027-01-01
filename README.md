# NusukTrack Desktop

Aplikasi Desktop Installer Windows (`.exe`) untuk manajemen data **Pra-Robot**, **Pasca-Robot**, **Tim Perbaikan Paspor**, dan **Rekapitulasi 34 Provinsi Trial Nusuk** berbasis file Excel.

## Fitur Utama
1. **Pra-Robot:** Import Excel SISKOHAT, validasi *Pre-Check* (deteksi Nomor Porsi 9 digit / bukan 10 digit & duplikat), pemecah paket multi-PC (*Batch Splitter*), serta pemantauan batch keluar.
2. **Pasca-Robot & Rekonsiliasi 4 Lapis:**
   - Import massal multi-file hasil dari banyak PC robot.
   - Auto-parsing teks asli robot: `PASPOR VALID`, `PASPOR TIDAK VALID` (ekstrak Error Number seperti `01026036`), `GAGAL CEK`, dan `TOLAK VERIFIKASI`.
   - **Anti-Duplikasi** (kunci unik `Nomor Porsi` 10 digit & *hash* SHA-256 anti-import file ganda).
   - **Deteksi Data Hilang** (membandingkan jumlah baris keluar vs kembali pada Batch Manifest + export susulan hilang).
   - **Proteksi Status Final `TERIMA NUSUK`** (mencegah penimpaan mundur dari file lama).
   - **Brankas Arsip Otomatis (File Vault)** & **Audit Trail** per jamaah.
3. **Tim Perbaikan Paspor & Laporan Harian:** Antrean otomatis dari `TOLAK NUSUK`, pembagian tugas anti-dobel per `Petugas` (sudah dilengkapi **Provinsi + Kabupaten**), import hasil (`Edit Paspor`, `Tolak Paspor`, `Tolak Verifikasi`), export Laporan Harian & Daftar Upload Ulang Kanwil.
4. **Rekapitulasi 34 Provinsi Resmi:** Export Excel 1-klik sesuai template `REKAPITULASI DATA PASPOR SUDAH TRIAL NUSUK` lengkap dengan jam cut-off warna merah, 34 provinsi baku, rumus `=SUM(...)`, sheet Rincian Kabupaten, dan sheet Penambahan Harian.
5. **Mode 2 PC (Host–Client LAN) & Auto-Update Hybrid:**
   - PC Admin Laporan sebagai **Host LAN** (`port 8484`), PC Koordinator Tim Perbaikan sebagai **Client LAN**.
   - **Auto-Update via GitHub Releases** (`Ark41661/nusuktrack-desktop`) secara opsional + **Auto-Update via LAN Host**.

## Cara Menjalankan & Build Installer Windows (`.exe`)
```powershell
npm install
npm test                # Jalankan pengujian otomatis end-to-end
npm run dist:win        # Build installer Windows (.exe) di folder release/
```

## Cara Merilis Auto-Update via GitHub (`Ark41661/nusuktrack-desktop`)
1. Buat repository GitHub bernama `nusuktrack-desktop` di akun `Ark41661`.
2. Hubungkan dan push proyek ini:
   ```powershell
   git init
   git add .
   git commit -m "Initial release NusukTrack Desktop v1.0.0"
   git branch -M main
   git remote add origin https://github.com/Ark41661/nusuktrack-desktop.git
   git push -u origin main
   ```
3. Setiap kali ingin merilis versi baru agar semua PC otomatis mendapat notifikasi update:
   - Naikkan `"version"` di `package.json` (misal `"1.0.1"`), commit, lalu buat tag:
   ```powershell
   git tag v1.0.1
   git push origin main --tags
   ```
   GitHub Actions (`.github/workflows/release.yml`) akan otomatis mem-build `NusukTrack Desktop-Setup-1.0.1.exe` dan `latest.yml` ke halaman **GitHub Releases**.
