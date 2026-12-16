package cliconfig

// FASE 39 — MR-A: PENILAIAN ARGUMEN PEMUAT key.env
// (B-747…B-751, penulisan ulang model dari Putaran Bersih #26).
//
// Gerbang lama (B-743) menilai baris pemuat dengan substring
// ".routex/key.env" + awalan segmen: argumen perintah tidak
// pernah diikat, splitter buta kuotip, ejaan path tidak
// dinormalisasi. Oracle bash sungguhan atas 54 bentuk (W1
// PB#26) membuktikan model itu hanya sepakat 28/54 — 16
// positif-palsu (kelas sukses-tanpa-fungsi: .bak, key.env2,
// subdirektori, kuotip yang mematikan ekspansi, CRLF) dan 10
// negatif-palsu (duplikat idempoten pada bentuk sah). Menambah
// kasus ke daftar tidak menutup kelasnya; yang diganti adalah
// MODEL penilaiannya:
//
//   - Isi skrip DITOKENISASI seperti bash membaca kata:
//     kuotip tunggal/ganda dilepas menurut aturan ekspansi
//     (kuotip tunggal mematikan $, tilde hanya mengembang
//     tak-terkuotip di awal kata dan tidak bila diikuti
//     kuotip), kelanjutan backslash-newline dibuang, komentar
//     dan pemisah perintah hanya berlaku DI LUAR kuotip.
//   - Yang dinilai adalah TOKEN ARGUMEN perintah "." /
//     "source": nilai argumen pertama sesudah pelepasan
//     kuotip + ekspansi bentuk yang didukung produk ($HOME,
//     ${HOME}, ~ tak-terkuotip) dinormalisasi leksikal
//     ('.' di tengah dibuang, '//' dilipat) lalu dibandingkan
//     PERSIS dengan path key.env kanonis. Ekspansi lain
//     (variabel tak dikenal, $(...), backtick) membuat kata
//     "takDikenal" dan tak pernah menyamai path kanonis.
//   - Pembungkus yang meneruskan eksekusi dikenali: awalan
//     penetapan variabel, "builtin", "command", "!", kata
//     pembuka klausa (then/do/else/elif), cabang "case",
//     dan fungsi yang didefinisikan DAN dipanggil; kelanjutan
//     backslash tertangani di tokenisasi.
//   - Yang secara semantik TIDAK memuat ke shell kini dan
//     tetap dinilai bukan-pemuat (selaras oracle): perintah
//     di dalam subshell "( ... )" dan substitusi "$(...)"
//     (lingkungannya hilang), fungsi yang hanya didefinisikan
//     tanpa dipanggil, dan "exec" (pilihan aman).
//   - CRLF dinilai seperti bash: '\r' adalah huruf biasa
//     yang menempel pada kata terakhir, sehingga baris pemuat
//     ber-CRLF menyebut berkas bernama "key.env\r" yang tidak
//     ada — BUKAN pemuat; Configure memasang pemuat kanonis
//     di sampingnya (kasus jalur-nyata PB26-01).
//
// KEPUTUSAN SADAR (W1-T1 PB#26): bentuk relatif polos —
// ". .routex/key.env" dan ejaan ternormalisasinya — DIHITUNG
// pemuat, mengikuti vonis oracle (bash memuatnya dengan
// cwd=$HOME). Keberfungsian bentuk relatif memang bergantung
// cwd pemanggil cli-env.sh; untuk gerbang "pemuat sudah
// terpasang" bentuk ini adalah pemuat yang ditulis pengguna
// secara sadar dan kunci oracle fase ini menetapkannya
// sebagai pemuat.
//
// FASE 40 — MR-A: PENILAI EKSEKUSI-BERSYARAT MINIMAL
// (B-762, B-763, B-764, B-765; penajaman atas model Fase 39
// dari Putaran Bersih #27). Oracle bash atas 35 bentuk
// perluasan membuktikan model Fase 39 — yang menghitung
// perintah titik di SETIAP posisi seolah pasti dieksekusi —
// hanya sepakat 22/35 pada semantik eksekusi: rantai
// short-circuit dan badan klausa yang tak pernah berjalan
// melahirkan lagi positif-palsu kelas sukses-tanpa-fungsi.
// Model kini menjejaki KETERJANGKAUAN setiap perintah:
//
//   - Setiap perintah sederhana dinilai NILAI keluarnya:
//     SUKSES dikenal ("true", ":", penetapan murni, dan
//     perintah titik/source berargumen DIKENAL — berkas yang
//     dirujuk eksplisit dinilai sumber yang berhasil; nilai
//     perintah titik adalah vonis muatnya sendiri), GAGAL
//     dikenal ("false", titik tanpa argumen), atau
//     TAKDIKENAL (perintah lain, argumen tak dikenal).
//     Awalan "!" membalik nilai yang dikenal.
//   - Rantai "&&" / "||": cabang yang mati secara statis
//     dari nilai kiri yang dikenal TIDAK dihitung memuat
//     (B-762). Cabang yang bergantung pada perintah
//     TAKDIKENAL tetap dihitung (pilihan konservatif yang
//     dinyatakan: idiom penjaga "[[ -f … ]] && . key.env"
//     dan "test -f … && . key.env" adalah pemuat tulisan
//     tangan yang sah, dan negatif-palsu pada cabang tak
//     dikenal arahnya jinak — duplikat idempoten — sedangkan
//     kelas yang dibasmi B-762 justru cabang yang DAPAT
//     diputuskan statis). Konsekuensi yang diterima dan
//     dinyatakan: pada idiom fallback ". berkasLain ||
//     . key.env", berkasLain berargumen dikenal dinilai
//     SUKSES-dikenal sehingga fallback-nya tidak dihitung —
//     bila berkasLain ternyata hilang, bash memuat key.env
//     lewat fallback itu dan penilai berbeda vonis dari
//     bash pada SATU bentuk ini (divergensi terdokumentasi
//     E05 pada korpus perluasan; arahnya negatif-palsu
//     jinak yang sama).
//   - Klausa "if/elif/else", "while", "until", "for"
//     (B-763): kondisi yang dapat diputuskan statis (nilai
//     perintah kondisi terakhir dikenal) menentukan badan
//     terjangkau atau mati; daftar "for … in" kosong membuat
//     badannya mati. Kondisi NONLITERAL (uji "[ … ]",
//     "[[ … ]]", perintah biasa) adalah BATAS yang
//     dinyatakan: badannya tetap dihitung, karena arah
//     sebaliknya akan membutakan penilai pada idiom penjaga
//     yang sah.
//   - "eval" (B-764 — PUTUSAN FASE 40: dikenali, bukan
//     sekadar didokumentasikan): argumen string yang
//     seluruhnya dikenal digabung dan ditokenisasi ulang
//     sebagai skrip (kedalaman rekursi dibatasi 3) — bentuk
//     harfiah "eval \". key.env\"" adalah ejaan pemuat yang
//     sah dan selisihnya dari bash terbukti sungguhan.
//     "eval" berargumen dinamis ("$(…)", variabel) tetap
//     BATAS: tak terputuskan statis, tidak dihitung.
//   - Heredoc (penutup arah positif-palsu batas lama):
//     badan heredoc "<<" / "<<-" DILEWATI sungguhan sampai
//     baris delimiternya — baris pemuat di dalam badan
//     heredoc bukan kode dan tidak dihitung; heredoc
//     "<<<" (herestring) tidak mempunyai badan baris.
//   - Awalan pengalihan fd bernomor (B-765): kata serba-
//     digit tak-terkuotip yang LANGSUNG diikuti "<" / ">"
//     adalah nomor fd pengalihan ("2>/dev/null . …"), bukan
//     kata perintah.
//
// FASE 41 — MR-A: PENGHENTI ALUR + ELEMEN PIPELINE
// (B-775, B-776; penajaman atas model Fase 40 dari Putaran
// Bersih #28). Oracle bash atas 25 bentuk baru (14 penghenti
// + 8 pipeline + 3 tambahan) membuktikan dua anggota kelas
// yang belum menjadi anggota model Fase 40:
//
//   - Penghenti alur tingkat atas (B-775): "exit" / "return"
//     yang TIDAK berada di cabang mati menghentikan sisa
//     daftar pada tingkat daftar itu — pemuat sesudahnya
//     tidak dihitung, termasuk penghenti yang terjangkau
//     hanya secara tak-pasti (penjaga nonliteral
//     "[ -f … ] && return 0" adalah idiom berkas rc yang
//     lazim; arah sebaliknya akan menghitung pemuat yang
//     pada keadaan penjaganya terpenuhi tidak pernah
//     berjalan). Penghenti di cabang mati tidak
//     menghentikan apa pun. "return" hanya menghentikan
//     daftar yang sedang dinilai (badan fungsi menilai
//     daftarnya sendiri; pemanggil tidak ikut berhenti),
//     sedangkan "exit" menerus: penghenti di dalam badan
//     klausa menghentikan daftar penutup sesudah klausa
//     ditutup, dan fungsi yang badannya berisi "exit"
//     terjangkau menghentikan pemanggilnya sesudah
//     panggilan — persis semantik bash atas berkas yang
//     di-source.
//   - Elemen pipeline (B-776): perintah titik/source yang
//     menjadi elemen pipeline "|" (di sisi mana pun)
//     berjalan di subshell pipeline — lingkungannya hilang
//     sama seperti "( ... )" dan "$(...)" — sehingga TIDAK
//     dihitung memuat. Penandaan dilakukan leksikal per
//     segmen perintah (kata di antara dua pengakhir
//     perintah): segmen adalah elemen pipeline bila
//     pengakhir sebelum atau sesudahnya adalah "|".
//     Konteksnya adalah source non-interaktif (cli-env.sh)
//     TANPA lastpipe; bash ber-lastpipe aktif (shell
//     interaktif, atau "shopt -s lastpipe" yang ditulis di
//     dalam berkas yang di-source sendiri — terbukti
//     PB#31) menjalankan elemen terakhir pipeline di shell
//     kini. Keadaan itu berada di luar konteks yang
//     diklaim dan tidak dimodelkan (presisi bingkai
//     dicatat PB#29/PB#31; arah selisihnya negatif-palsu
//     jinak).
//
// FASE 42 — MR-A: "|&" + RESOLUSI FUNGSI SADAR URUTAN
// (B-780, B-781; penajaman atas model Fase 41 dari Putaran
// Bersih #29). Oracle bash membuktikan dua sisa anggota
// kelas pada model Fase 41:
//
//   - Operator "|&" (B-780): di bash "|&" adalah satu
//     operator pipeline (stderr elemen kiri ikut dipipa);
//     elemennya berjalan di subshell sama seperti "|".
//     Model lama menokenisasi "|&" sebagai "|" + "&"
//     sehingga segmen sesudahnya kehilangan tanda elemen
//     pipeline dan pemuat di dalamnya dihitung memuat.
//     Kini "|&" ditokenisasi sebagai satu operator "|"
//     pada lintasan leksikal.
//   - Urutan definisi fungsi (B-781): resolusi panggilan
//     model lama memakai peta definisi AKHIR berkas —
//     fungsi yang dipanggil SEBELUM definisinya dieksekusi
//     dihitung memuat, padahal bash menjalankan panggilan
//     itu ke nama yang belum terdefinisi. Model kini
//     mencatat setiap definisi sebagai VERSI (nama, posisi
//     token, daftar pemilik tempat definisi tertulis) dan
//     setiap badan sebagai daftar PERISTIWA berurutan
//     (pemuat harfiah, panggilan, "exit", "return") yang
//     sudah tersaring keterjangkauan statis parser.
//     Panggilan diselesaikan ke versi terakhir yang sudah
//     dieksekusi pada titik EKSEKUSI pemanggil: untuk
//     panggilan di dalam badan fungsi, yang dinilai adalah
//     keadaan definisi saat badan itu berjalan (titik
//     panggilan ke fungsi pemilik dari daftar
//     pengeksekusinya), BUKAN posisi leksikal panggilan di
//     dalam badan — definisi pembantu yang ditulis sesudah
//     badan pemanggil tetapi sebelum panggilan pemanggil
//     tetap berlaku, persis runtime bash. Definisi ulang
//     menimpa (versi terakhir yang berlaku yang dipakai).
//     Definisi yang tidak pernah dieksekusi tidak dicatat:
//     definisi pada perintah yang mati keterjangkauannya
//     (cabang short-circuit/klausa mati, sesudah penghenti)
//     dan definisi sebagai elemen pipeline (subshell).
//     Definisi bersarang berlaku di dalam badan pemiliknya
//     untuk panggilan sesudah titik definisinya di badan
//     itu. Panggilan sebelum definisi tidak memuat dan
//     tidak menghentikan apa pun (termasuk panggilan ke
//     fungsi berisi-"exit"). Batas yang dinyatakan:
//     definisi bersarang yang "bocor" ke daftar luar
//     sesudah fungsi pemiliknya berjalan (semantik global
//     bash) tidak dimodelkan, dalam KEDUA manifestasi
//     terbuktinya (Fase 43, B-791 — W1-S1 PB#30):
//     (1) manifestasi PANGGILAN — panggilan dari luar
//     badan pemilik ke fungsi bersarang dinilai tak
//     terdefinisi, walau bash menjalankannya karena
//     definisinya sudah bocor ke daftar global
//     (produk=false, bash=true);
//     (2) manifestasi TIMPA — definisi bersarang yang
//     bocor dan MENIMPA definisi tingkat-atas bernama
//     sama juga tidak dimodelkan: penilai tetap memakai
//     versi tingkat-atas, sehingga pemuat di dalam
//     badan tingkat-atas itu tetap terhitung memuat
//     walau bash menjalankan versi timpa yang tidak
//     memuat (produk=true, bash=false). Mekanisme yang
//     mendasari keduanya satu: penilai tidak mencatat
//     bocoran definisi bersarang ke daftar luar dalam
//     bentuk apa pun.
//
// FASE 44 — MR-A: PEKERJAAN LATAR "&" + KEKOKOHAN POLA
// "case" (B-792, B-793, B-794; penajaman atas model
// Fase 41/42 dari Putaran Bersih #31). Oracle bash atas
// bentuk-bentuk latar dan pola case membuktikan tiga
// sisa anggota keluarga semantik pelaksanaan yang belum
// menjadi anggota model:
//
//   - Pekerjaan latar "&" (B-792, B-793): perintah yang
//     diakhiri "&" — termasuk SELURUH satuan rantai
//     "&&" / "||" yang diakhirinya — berjalan sebagai
//     pekerjaan latar di subshell bash: pemuatnya tidak
//     sampai ke shell induk, "exit"/"return"-nya tidak
//     menghentikan shell induk, panggilannya tidak
//     membawa pulang akibat apa pun, dan definisi fungsi
//     yang satuannya diakhiri "&" tidak pernah tercatat
//     di shell induk. Model lama hanya memulihkan keadaan
//     parser sesudah "&" (Fase 41) tetapi MENINGGALKAN
//     peristiwa "exit"/"return" satuan itu di daftar
//     peristiwa (B-792: penghenti latar tetap membunuh
//     penilaian baris sesudahnya — regresi atas bentuk
//     yang sepakat di PB#29) dan tetap menghitung
//     pemuat latar sebagai memuat (B-793: sukses-tanpa-
//     fungsi, terbukti jalur nyata header=0 termasuk
//     bentuk "& wait"). Kini: saat pemisah "&" menutup
//     satu satuan daftar, seluruh peristiwa satuan itu
//     dibatalkan dari daftar peristiwa (daftar digulung
//     kembali ke tanda awal satuannya), keadaan
//     penghenti/dasar dipulihkan ke titik awal satuan,
//     dan definisi fungsi tertunda dari satuan itu
//     gugur. Batas yang dinyatakan: latar pada perintah
//     MAJEMUK utuh (klausa "if"/"for"/"case" yang
//     ditutup "&" sesudah "fi"/"done"/"esac") tidak
//     dimodelkan — peristiwa di dalam badannya yang
//     sudah tercatat sebelum pengakhir tidak dibatalkan.
//   - Pola "case" (B-794): kecocokan pola cabang kini
//     dinilai bila SUBJEK case adalah satu kata harfiah
//     yang dikenal dan pola cabang dapat diputuskan:
//     alternatif pola harfiah polos (tanpa ekspansi tak
//     dikenal, tanpa karakter glob) dibandingkan persis
//     dengan subjek, "*" polos tak-terkuotip menjodohi
//     semua nilai, dan alternatif dipisah "|" dinilai
//     satu per satu. Cabang yang SEMUA alternatifnya
//     dapat diputuskan dan tak satu pun cocok dinilai
//     MATI (badannya — termasuk definisi dan penghenti
//     di dalamnya — tidak dihitung), sejajar cabang
//     "if false". Batas yang dinyatakan: subjek tak
//     dikenal (ekspansi, lebih dari satu kata, tercemar
//     operator) atau pola yang tak dapat diputuskan
//     (glob selain "*" polos — termasuk "*" terkuotip
//     — ekspansi, atau lebih dari satu kata) membuat
//     cabang tetap dihitung hidup; pengakhir ";&"
//     (jatuh-tembus) tidak diparse sebagai pola oleh
//     parser (perilaku lama tidak berubah).
//
// Pengunci: bentuk T2/X/J2 W1 PB#31 apa adanya di
// fase44_b792_b793_b794_test.go (TestFase44PenghentiLatar,
// TestFase44PemuatLatar, TestFase44PolaCase + jalur
// nyata) — korpus terkunci 54 + 35 + 25 + 22 tidak
// memuat bentuk "&" tunggal maupun pola case tak-cocok
// dan tidak berubah status; selisih produk-vs-bash
// sesudah perbaikan tetap tepat himpunan bercatatan
// {E05, E09, E10, E14} + d1/d2.
//
// Pengunci: bentuk kontrol W1 PB#29 (M4a/M4b, XP1) +
// kontrol urutan dua arah di fase42_b780_b781_test.go
// (TestFase42PipeDanDanUrutanFungsi + jalur nyata) —
// korpus terkunci 54 + 35 + 25 tidak memuat bentuk "|&"
// maupun panggilan-sebelum-definisi dan tidak berubah
// status. Batas bocor dua manifestasi di atas dikunci
// di fase43_b791_test.go (TestFase43BatasBocorDuaManifestasi
// + jalur nyata): test menggagalkan bila perilaku salah
// satu manifestasi berubah tanpa pernyataan ini berubah.
//
// Pengunci: 25 bentuk W1 Putaran Bersih #28 apa adanya di
// fase41_b775_test.go (TestFase41PenghentiDanPipeline +
// jalur nyata) — korpus terkunci 54 + 35 tidak memuat satu
// pun bentuk exit/return/pipeline dan tidak berubah status.
//
// Pengunci: tabel oracle 54 bentuk W1 apa adanya di
// testdata/oracle_keyenv_fase39.json (TestFase39OraclePemuatKeyEnv)
// + kasus jalur-nyata di fase39_b747_test.go; korpus
// perluasan 35 bentuk W1 Putaran Bersih #27 di
// testdata/oracle_keyenv_perluasan_fase40.json
// (TestFase40OraclePerluasanPemuat) — vonis model atas
// korpus itu wajib sama dengan vonis bash KECUALI divergensi
// yang dinyatakan eksplisit di berkas korpusnya.
