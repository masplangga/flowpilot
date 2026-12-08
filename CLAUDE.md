# Aturan Flowpilot

Balas dalam bahasa Indonesia yang sederhana.

## Aturan utama setiap update

1. Semua yang dibutuhkan rilis harus beres sebelum tag dibuat. Kalau ada satu pemeriksaan gagal atau belum dijalankan, jangan rilis; laporkan dulu.
2. Pengguna tidak boleh kehilangan data di PC mereka (akun, sesi login, prompt, profil).
3. Pengguna tidak boleh diminta memasukkan lisensi lagi karena update.

## Jangan diubah tanpa migrasi data dan persetujuan pemilik

| Hal | Nilai sekarang |
|---|---|
| `identifier` di `tauri.conf.json` | `com.flowpilot.desktop` (menentukan folder data) |
| `productName` | `Flowpilot` |
| Folder data | `%LOCALAPPDATA%\com.flowpilot.desktop` |
| Nama file data | `accounts.json`, `prompts.json`, `license-state.json`, `webview-profiles\` |
| Penyimpanan kunci lisensi | Windows Credential Manager: `Flowpilot` / `license-key` |
| Fitur `keyring` | `windows-native` (tanpa ini kunci tidak tersimpan permanen) |
| `device_id` di `license-state.json` | harus dipertahankan; kalau berubah, server menolak (`DEVICE_ALREADY_BOUND`) |
| `pubkey` dan `endpoints` updater | kunci privat ada di `~\.tauri` dan GitHub Secrets |
| Alamat API lisensi | `https://flowpilot-license-api.pages.dev` |
| Repo `masplangga/flowpilot` | harus tetap publik |

- Format data hanya boleh ditambah. Field lama tidak dihapus atau diganti nama, field baru harus punya nilai default.
- Provider baru harus ditambahkan di `src/services/account-store-core.js` **dan** `src-tauri/src/account_store.rs`.
- Perubahan server lisensi (`license\server`) harus tetap melayani aplikasi versi lama.
- `installer-hooks.nsh`: penghapusan data tidak boleh berjalan saat update (`$UpdateMode`).

## Urutan rilis

1. Kerja di branch `release/v1.2.4`. `main` masih isi lama.
2. Samakan nomor versi: `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`.
3. Jalankan, semuanya harus lolos (CI tidak menjalankan tes):
   - `npm ci`
   - `npm run build`
   - `node --test tests/account-store.test.mjs`
   - `cargo test --manifest-path src-tauri/Cargo.toml --locked`
4. Periksa semua gambar/aset yang dipakai kode sudah masuk git, dan `license/` tidak ikut.
5. Tinjau perubahan sejak tag terakhir terhadap tabel di atas.
6. Commit, tag `vX.Y.Z`, push branch dan tag. Rilis langsung terbit ke semua pengguna, jadi minta persetujuan pemilik tepat sebelum push.
7. Setelah CI sukses, cek `latest.json` menunjuk ke versi baru.
8. Uji update nyata dari versi sebelumnya: akun, sesi login, prompt, dan lisensi harus tetap ada tanpa memasukkan apa pun.
