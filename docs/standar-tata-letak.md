# Standar Tata Letak Route-X

Dokumen ini adalah **hukum tata letak** antarmuka Route-X, disetujui
pemilik proyek pada 22 Nov 2026 (B-1636). Ia lahir dari riset referensi
resmi terverifikasi — Material Design 3 (m3.material.io), Apple Human
Interface Guidelines (developer.apple.com), dan IBM Carbon Design
System (carbondesignsystem.com) — agar nilai mobile dan desktop
diturunkan dari **satu sistem yang sama**, bukan diimprovisasi per
komponen. Setiap perubahan UI wajib mematuhi tabel di bawah; deviasi
yang ditemukan sensus adalah temuan yang harus diperbaiki atau dicatat
sebagai penyimpangan sadar di dokumen ini.

Kelas lebar (acuan ukur sensus):

- **Kompak** — < 768px (acuan 390px)
- **Sedang** — 768–1199px (acuan 768px)
- **Lebar** — ≥ 1200px (acuan 1440px)

**Jenis baris:** KEWAJIBAN = semua referensi sepakat; menyimpang adalah
cacat konsistensi. PUTUSAN = referensi memberi lebih dari satu pola
sah dan pemilik proyek sudah memutuskan sekali; putusan berlaku
sebagai kewajiban internal.

| # | Aspek | Kompak | Sedang | Lebar | Acuan |
|---|---|---|---|---|---|
| 1 | Token spasi tata letak — satu-satunya nilai untuk margin/gap/padding antar-blok: skala 2/4/8/12/16/24/32/40/48/64 (grid basis 4px). Padding INTERNAL komponen (di dalam tombol/chip/input) boleh memakai half-step Tailwind (6/10/14) — bukan spasi tata letak | sama | sama | sama | KEWAJIBAN untuk spasi tata letak — M3 grid 4dp; Carbon $spacing-01…13. Cakupan diperjelas oleh Sensus Simetri #1 (DS-01, 23 Nov 2026) |
| 2 | Margin halaman | 16px | 24px | 24px | KEWAJIBAN (pola berundak) — M3 16 compact, 24 medium+ |
| 3 | Padding panel/kartu samar | **12px** | 20px | 20px | PUTUSAN pemilik (22 Nov 2026): 12px di ponsel menyimpang sadar dari Carbon (16px di semua breakpoint) karena 16px terbukti terlalu besar di layar ponsel pemilik; desktop mengikuti praktik proyek 20px |
| 4 | Gap antar-panel — tiga kelas: (a) antar-seksi halaman 24px; (b) grid komposisi panel utama 16px (Kompak) / 24px (Sedang, Lebar); (c) gutter grid kartu di dalam seksi + daftar kartu entitas 16px. Celah internal di dalam satu panel (mis. antar-sel pita KPI) adalah spasi internal komponen (baris 1), bukan gap antar-panel | sama | sama | sama | PUTUSAN pemilik 23 Nov 2026 (DS-13 opsi A, B-1638) menggantikan angka tunggal versi awal: bukti penutup B-1636 mengukur pola tiga lapis yang konsisten per struktur, dan tidak ada satu angka per lebar yang menggambarkan ketiganya dengan jujur |
| 5 | Bentuk dialog (konfirmasi, formulir pendek) | kartu tengah, margin sisi 16px | kartu tengah | kartu tengah | KEWAJIBAN — satu bentuk konsisten lintas breakpoint (M3 basic dialog; Apple sheet terpusat di iPad) |
| 6 | Lebar dialog biasa | min 280px, maks 576px | maks 576px | maks 576px (konten besar: varian lebar maks 768px). Kelas overlay terdokumentasi: Palet Perintah maks 640px; Inspector maks 672px | KEWAJIBAN untuk batas 576 — Carbon sm maks 576px; M3 280–560dp. Angka diselaraskan oleh Sensus Simetri #1 (DS-06/07/08, 23 Nov 2026): 576 mengikuti Carbon, dan Palet + Inspector adalah kelas lebar sendiri yang terdokumentasi, bukan penyimpangan |
| 7 | Padding dalam dialog/drawer | **16px** | **24px** | **24px** | PUTUSAN pemilik (22 Nov 2026): mengikuti rentang referensi (M3 dialog 24dp; Carbon header/isi 16px). Cangkang Modal dan Drawer memakai angka yang sama persis |
| 8 | Bentuk permukaan detail panjang (Inspector) | kartu bermargin berjangkar bawah (satu bentuk untuk semua permukaan sejenis) | kartu tengah maks 672px (kelas Inspector, baris 6) | kartu tengah maks 672px (kelas Inspector, baris 6) | KEWAJIBAN konsistensinya — M3 sheet; Apple detents; Carbon modal menempel di bawah pada breakpoint kecil. Bentuk Sedang/Lebar diselaraskan oleh Sensus Simetri #1 (DS-06, 23 Nov 2026): Inspector adalah kartu tengah di semua lebar besar, bukan panel sisi |
| 9 | Tinggi sheet di ponsel | maks **85dvh** (tidak pernah menutup 100% layar; selalu ada scrim terlihat) | maks 100dvh − 56px | n/a | KEWAJIBAN prinsipnya — M3 margin atas 56/72dp; Apple detent large < penuh. Angka 85dvh = PUTUSAN (B-1635) di dalam amplop referensi |
| 10 | Radius sudut | panel 12px; dialog/sheet 20px | sama | sama | PUTUSAN dalam rentang token bentuk referensi (M3 kartu 12, dialog 28, sheet 28) |
| 11 | Drag handle sheet | wajib bila sheet bisa diubah ukurannya; 32×4px | sama | n/a | KEWAJIBAN bila resizable — M3; Apple grabber |
| 12 | Target sentuh minimum — tiga kelas: (a) kontrol utama (tab tingkat halaman, tombol aksi halaman/dialog) ≥ 44px di semua lebar (kecuali varian `sm` Button — lihat (b) dan butir 6); (b) kontrol formulir & tombol `Button` pada desktop (≥640px) 30–38px (`sm` 30px, `md`/`lg` 38px), di ponsel tetap 44px (rincian butir 3, 5 & 6; `sm` desktop kini standar sejak B-1861); (c) kelas permukaan data padat (chip, sakelar, tombol aksi baris) ≥ 28px; input teks pencarian/filter (`input-ringkas`) adalah kontrol utama di ponsel ≥ 44px, desktop 34–36px (pengecualian: input Command Palette desktop 32px, overlay palet perintah; ponselnya tetap 44px) (amendemen B-1759, 15 Des 2026 — input yang diketuk lalu diketik bukan kontrol padat; biaya ±10px tinggi permukaan filter ponsel saja); jarak antar-target ≥ 8px | sama | sama | KEWAJIBAN lantainya — Apple 44×44pt; M3 48×48dp. **Tiga kelas = PUTUSAN pemilik 23 Nov 2026 (DS-10 opsi A) dilengkapi 6 Des 2026 (konsolidasi Client):** konsol data padat memakai lantai 28px untuk kontrol di dalam permukaan datanya; 44px tetap mengikat kontrol utama; kelas formulir desktop 38px adalah konvensi kepadatan yang konsisten (tombol "Hubungkan Perangkat Baru" diturunkan dari 44px ke kelas ini pada konsolidasi Client agar tidak ada outlier satu-satunya). **Penyimpangan diterima:** tombol Segarkan Log Audit 36px (di bawah lantai kontrol utama, PUTUSAN 22 Nov 2026) |
| 13 | Safe area | hormati `env(safe-area-inset-*)` untuk konten dan footer lengket | sama | sama | KEWAJIBAN — Apple HIG Layout |
| 14 | Skala teks | label 11–12px; isi 12px pada permukaan data padat (14px pada permukaan baca); judul seksi 14–16px; judul halaman di bilah atas 12–14px; nilai KPI 24px | sama | nilai KPI 28px | PUTUSAN mengikuti pola konsol data padat terukur (Sensus Simetri #1, DS-11, 23 Nov 2026) di dalam rentang referensi — Carbon label-01 12 / body-01 14; M3 body medium 14 / label medium 12. Permukaan padat Route-X berjalan satu stop di bawah body referensi demi kepadatan, konsisten di semua halaman |
| 15 | Lebar konten maksimum | penuh (margin baris 2) | penuh | grid maks 1584px, terpusat bila terlampaui | PUTUSAN — Carbon grid maks 1584px |

## Cara menguji simetri

Sebuah perubahan UI lolos uji simetri bila, untuk setiap baris tabel
yang disentuhnya, nilai di ketiga kelas lebar berasal dari baris yang
sama — hanya stop-nya yang boleh berbeda. Nilai spasi di luar baris 1
adalah temuan otomatis. Sensus simetri keseluruhan proyek (semua menu
+ semua overlay pada 390/768/1440) adalah gerbang sebelum deploy
untuk setiap batch perubahan UI.

## Penyimpangan sadar yang berlaku

1. Padding panel ponsel 12px (baris 3) — di bawah acuan Carbon 16px,
   atas putusan pemilik.
2. Tombol Segarkan Log Audit 36px (baris 12) — di bawah lantai 44px
   kontrol utama, diterima tercatat atas putusan pemilik. (Tombol
   label aksi audit 28px bukan lagi penyimpangan sejak 23 Nov 2026:
   ia tepat di lantai kelas permukaan data padat baris 12.)
3. Tinggi tombol bersama (komponen `Button`) pada desktop — DISERAP
   (B-1861, 9 Des 2026): cakupan varian `sm` kini aturan standar
   (butir 6); angka-angka di bawah tetap tercatat sebagai riwayat:
   varian `sm` 30px serta `md` dan `lg` 38px pada lebar ≥640px — di bawah
   lantai 44px baris 12, sebagai konvensi kepadatan desktop yang
   disengaja dan konsisten di seluruh halaman/dialog. Di ponsel,
   tombol aksi utama tetap berlantai 44px. (B-1645, dicatat 26 Nov
   2026; cakupan varian dilengkapi putaran tinjauan PR #25.)
4. Padding keadaan kosong (komponen `EmptyState`) — DITUTUP
   6 Des 2026 (B-1774, temuan Verifikasi Live PR #54) dan
   diselaraskan 9 Des 2026 (B-1838, triase VL PR #70-72): padding
   badan kini mengikuti standar panel baris 3 di semua sisi
   (12px ponsel / 20px desktop), sehingga penyimpangan lama
   `p-6`/`sm:p-8` (24/32px, B-1645, dicatat 26 Nov 2026) dan
   penimpaan vertikal `py-6`/`sm:py-6` (24px) tidak berlaku lagi.
5. Lantai tinggi kontrol desktop di luar komponen `Button` (baris
   12), atas putusan pemilik 29 Nov 2026 mengikuti vonis peninjau
   (issue #38; pengukuran live 390/768/1440px) — menutup B-1671
   butir 4 dan B-1719:
   - Kontrol formulir desktop (input teks/angka dan `Select` varian
     `form`): lantai 38px pada lebar ≥640px, pola
     `min-h-[44px] sm:min-h-[38px]`; di ponsel tetap 44px. Tinggi
     38px ini identik dengan `Button` `md`/`lg` (butir 3) sehingga
     tombol dan input yang berdampingan sejajar.
   - Tab pada permukaan padat desktop (tab segmented atau tab lokal
     di dalam toolbar/modal/drawer/panel/inspector, mis.
     `CLIFilterToolbar` ±31px, `RequestInspectorModal` 30px, subnav
     vertikal Pengaturan 32px pada ≥1024px, tab garis-bawah lokal di
     dalam modal/drawer 38px): lantai 30px pada lebar ≥640px (dan
     ≥1024px untuk subnav vertikal Pengaturan); di ponsel tetap 44px.
     Tab garis-bawah tingkat halaman bukan bagian butir ini — ia
     kontrol utama berlantai 44px di semua lebar.
6. Varian `size="sm"` komponen `Button` di desktop (30px bawaan;
   36px hanya bila ditimpa kelas eksplisit) adalah perilaku standar
   yang diterima, BUKAN penyimpangan — lantai 44px hanya berlaku di
   ponsel untuk kontrol utama (B-1861; konsisten dengan penolakan
   lantai 44px desktop B-1777, keputusan Arpay 6 Des 2026). Butir 3
   di atas mencatat angka yang sama sebagai penyimpangan sadar
   historis; sejak B-1861 statusnya standar (ditandai DISERAP di
   butir 3).
7. Kotak info/callout inline (baris 3), atas putusan pemilik
   10 Des 2026 (rekomendasi peninjau issue #87 titik 1; preseden
   penolakan B-1751 dipertahankan): callout berwarna/notifikasi
   inline bukan panel seksi, jadi tidak mengikuti ritme panel
   12px/20px. Padding-nya tetap 16px (`p-4`) di semua lebar —
   sama dengan cangkang dialog/drawer baris 7 di ponsel (16px) dan
   lebih sempit dari cangkang desktop (24px) tempat callout biasanya
   bersarang; kesamaan nilai hanya berlaku di ponsel, bukan klaim
   keselarasan di semua lebar. Strip aksi ringkas satu baris (teks +
   tombol, mis. kotak hapus penyedia) boleh 12px (`p-3`). Blok `<pre>`
   permukaan kode adalah kelas terpisah, bukan callout. Butir ini
   menutup sisa B-1729, B-1784, dan B-1785 sebagai sesuai
   pengecualian.

Di luar butir-butir ini, tidak ada penyimpangan yang disetujui.

## Penjelasan cakupan (dari Sensus Simetri #1, 23 Nov 2026)

- Wadah lipatan yang padding-nya hidup di elemen anak (mis. lipatan
  Runtime Telemetri, seksi Daftar Periksa Kesehatan) bukan "panel"
  dalam pengertian baris 3 — padding diukur pada permukaan visualnya.
- Gulir horizontal INTERNAL tabel data pada kelas Sedang (mis. tabel
  Permintaan pada 768px) adalah perilaku responsif yang benar, bukan
  luberan dokumen, selama lebar dokumen tidak melewati viewport.
- Lencana hitung di dalam tombol (mis. angka pada tab filter CLI)
  bukan target sentuh mandiri; yang dinilai baris 12 adalah tombol
  induknya.
