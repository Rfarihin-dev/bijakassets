# Semak Aset (MVP)

Alat semakan catatan pemeriksaan aset yang berjalan sepenuhnya dalam pelayar — tiada akaun, backend, telemetri, atau penghantaran data melalui rangkaian. Dibina untuk pembantu IT / penjaga inventori untuk menyemak dan membetulkan catatan selepas pemeriksaan peralatan, kemudian mengeksport CSV.

## Cara buka

Buka `index.html` terus dalam pelayar (klik dua kali fail), atau jalankan pelayan statik ringkas:

```
python -m http.server 8000
# kemudian buka http://localhost:8000
```

## Format input

Satu rekod setiap baris:

```
ID Aset | Lokasi | Status
```

- Baris kosong diabaikan; nombor baris asal setiap rekod dipaparkan dan dikekalkan.
- Baris dengan pemisah yang salah ditandakan "Format salah" — anda boleh edit semula teks asal tanpa kehilangan catatan.
- Isu yang dikesan: ID kosong, ID bertindih (banding selepas trim & tanpa kira huruf besar/kecil), lokasi kosong, status kosong, format salah. Rekod tidak pernah digabung atau dibuang secara automatik.

## Eksport CSV

Butang **Eksport CSV** hanya aktif apabila ada rekod dan semua isu selesai. CSV menggunakan header `ID Aset,Lokasi,Status`, nilai dipetungi dengan betul, BOM UTF-8 untuk Excel, dan nilai yang menyerupai formula (`=`, `+`, `-`, `@`, tab) diberi awalan `'` supaya Excel tidak menafsirkannya sebagai formula. Urutan rekod dikekalkan.

## Data contoh

Butang **Guna data contoh** memuatkan:

```
LAB-014 | Makmal 2 | Berfungsi
lab-014 | Makmal 3 | Perlu diperiksa
LAB-016 | | Berfungsi
```

Contoh ini sengaja mengandungi dua rekod dengan ID yang sama (`lab-014`, tidak kira huruf besar/kecil) dan satu lokasi kosong (LAB-016). Selepas pembetulan, ketiga-tiga rekod boleh dieksport.

## Batas data

- Semua pemprosesan dalam pelayar; tidak ada simpanan kekal — tutup tab dan data hilang.
- Tiada had saiz dikuatkuasakan, tetapi alat ini direka untuk senarai catatan pemeriksaan biasa (ratusan baris), bukan beribu-ribu.
- Eksport CSV sahaja; tiada import fail.

## Ujian yang telah dijalankan (Node sandbox; semakan browser oleh Codex)

- Data contoh: ringkasan menunjukkan **2 rekod bertindih** (lab-014, tanpa kira huruf besar/kecil) dan 1 lokasi kosong; eksport disekat.
- Aliran P0: selepas pengguna ubah ID baris 2 ke `LAB-015` dan isi lokasi baris 3, semua isu sifar dan eksport dibuka — nilai edisi tidak lagi ditulis balik oleh `revalidate()` (pembetulan P0).
- Tanda ralat berkemas kini secara langsung pada kedua-dua rekod ID bertindih tanpa membina semula DOM (fokus menaip kekal).
- ID literal seperti `constructor` dikira dengan Map, bukan objek biasa.
- Baris format salah: ditandakan dengan teks asal + nombor baris; pembetulan melalui medan "Betulkan baris ini" mengemas kini ID/lokasi/status dan boleh diteruskan.
- CSV: koma, tanda petik, aksara Unicode (BOM UTF-8), dan nilai seperti `=SUM(A1:A2)` dilindungi daripada tafsiran formula Excel.

## Belum siap / belum diuji dalam pelayar sebenar

- Muat turun CSV end-to-end dan paparan bilangan eksport dalam UI — Codex akan mengulang ujian browser dan memuat turun CSV.
- Navigasi keyboard, lebar telefon vs desktop — disediakan dalam CSS/ARIA tetapi belum disahkan secara visual.
- Penyimpanan draf tempatan (localStorage), ujian automatik (unit/E2E).

## Fail yang diubah

- `index.html` (baru), `styles.css` (baru), `app.js` (baru), `README.md` (baru).
