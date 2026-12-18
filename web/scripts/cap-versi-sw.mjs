// Menanam sidik build ke nama cache service worker (dist/sw.js).
//
// sw.js di public/ disalin Vite apa adanya, jadi nama cache statis di
// sumber akan hidup lintas deploy: entri /assets/ dari semua generasi
// build menumpuk di cache yang sama tanpa pernah dibersihkan
// (audit3 V-FF-44). Skrip ini — dijalankan sebagai postbuild — mengganti
// token __ROUTEX_VERSI_SW__ dengan hash atas daftar berkas dist/assets/
// ditambah isi index.html, sehingga setiap build dengan aset berbeda
// memakai nama cache baru dan activate SW menghapus generasi lama
// miliknya sendiri (audit Astra PWA01).
//
// Skrip ini juga menanam daftar aset bootstrap ke penanda
// /*__ROUTEX_ASET_BOOTSTRAP__*/[] di sw.js (audit Astra PWA02): aset
// yang dirujuk dist/index.html (entry JS, modulepreload, CSS) ditambah
// impor statis transitif entry dan berkas yang dirujuk url() CSS
// (font). Tanpa daftar itu precache install hanya berisi dokumen
// shell, dan muat ulang luring pertama berhenti di kerangka "Memuat"
// karena aset awal terunduh sebelum SW mengendalikan halaman.
//
// Daftar itu juga memuat chunk rute awal (Dashboard, halaman pertama
// sesudah masuk) beserta penutup impor statisnya dan subchunk malas di
// dalam chunk itu sendiri (grafik): Dashboard adalah React.lazy,
// jadi tanpa ini kerangka layout termuat luring tetapi area halaman
// berhenti di fallback Suspense karena chunk-nya terunduh sebelum SW
// mengendalikan halaman pada kunjungan pertama. Chunk halaman malas
// LAIN sengaja tetap tidak masuk daftar (bukan kebijakan offline
// penuh); ia masuk cache lewat fetch cache-first saat pertama dibuka
// daring. Chunk rute awal dikenali dari nama berkas hasil build
// (assets/Dashboard-<hash>.js); bila tidak tepat satu, skrip gagal
// keras supaya perubahan penamaan chunk tidak diam-diam membuka lagi
// celah kerangka luring.
//
// Gagal keras (exit 1) bila sw.js, tokennya, penanda bootstrap, atau
// aset yang dirujuk index.html tidak ditemukan: lebih baik build
// berhenti daripada mengirim service worker tak berversi atau hanya
// berisi shell secara senyap.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, posix, relative } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
const swPath = join(dist, 'sw.js');
const TOKEN = '__ROUTEX_VERSI_SW__';
const PENANDA_BOOTSTRAP = '/*__ROUTEX_ASET_BOOTSTRAP__*/[]';

async function daftarBerkas(dir) {
  const hasil = [];
  for (const entri of await readdir(dir, { withFileTypes: true })) {
    const penuh = join(dir, entri.name);
    if (entri.isDirectory()) {
      hasil.push(...(await daftarBerkas(penuh)));
    } else {
      hasil.push(relative(dist, penuh));
    }
  }
  return hasil;
}

const sw = await readFile(swPath, 'utf8').catch(() => null);
if (sw === null) {
  console.error(`[cap-versi-sw] ${swPath} tidak ditemukan — build tidak lengkap`);
  process.exit(1);
}
if (!sw.includes(TOKEN)) {
  console.error('[cap-versi-sw] token versi tidak ditemukan di dist/sw.js — periksa web/public/sw.js');
  process.exit(1);
}
if (!sw.includes(PENANDA_BOOTSTRAP)) {
  console.error('[cap-versi-sw] penanda aset bootstrap tidak ditemukan di dist/sw.js — periksa web/public/sw.js');
  process.exit(1);
}

const semuaAset = (await daftarBerkas(join(dist, 'assets'))).sort();
const himpunanAset = new Set(semuaAset);
const indexHtml = await readFile(join(dist, 'index.html'), 'utf8');

// Aset bootstrap: mulai dari rujukan /assets/ di index.html, lalu ikuti
// impor statis JS dan rujukan url() CSS secara transitif. Rujukan
// index.html yang hilang dari dist adalah build rusak (gagal keras);
// rujukan turunan yang tidak ada diabaikan karena pola teks di JS/CSS
// ter-minify bisa memuat string yang menyerupai impor tanpa menjadi
// impor sungguhan — memasukkannya akan menggagalkan addAll install.
const bootstrap = new Set();
const antrean = [];
for (const cocok of indexHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
  const relatif = cocok[1].slice(1);
  if (!himpunanAset.has(relatif)) {
    console.error(`[cap-versi-sw] aset ${cocok[1]} dirujuk index.html tetapi tidak ada di dist/`);
    process.exit(1);
  }
  antrean.push(relatif);
}
// Chunk rute awal: tepat satu assets/Dashboard-<hash>.js di dist.
// Antrean yang sama menutup impor statis transitifnya; impor dinamis
// hanya diikuti dari chunk ini sendiri (subchunk grafik di dalamnya),
// tidak dari dep statisnya — entry yang diimpor Dashboard memuat
// impor dinamis SEMUA halaman, mengikutinya berarti mem-precache
// seluruh aplikasi.
const chunkRuteAwal = semuaAset.filter((nama) => /^assets\/Dashboard-[^/]+\.js$/.test(nama));
if (chunkRuteAwal.length !== 1) {
  console.error(
    `[cap-versi-sw] chunk rute awal Dashboard tidak tepat satu di dist/assets (ditemukan ${chunkRuteAwal.length}) — periksa penamaan chunk Dashboard`,
  );
  process.exit(1);
}
antrean.push(chunkRuteAwal[0]);
while (antrean.length > 0) {
  const relatif = antrean.pop();
  if (bootstrap.has(relatif)) continue;
  bootstrap.add(relatif);
  const isi = await readFile(join(dist, relatif), 'utf8').catch(() => '');
  const rujukan = [];
  if (relatif.endsWith('.js')) {
    // Impor statis saja: `from"./x.js"` dan `import"./x.js"`. Impor
    // dinamis `import("./x.js")` (chunk halaman malas) tidak cocok
    // pola ini karena ada tanda kurung di antara import dan string.
    for (const cocok of isi.matchAll(/\b(?:from|import)\s*["'](\.[^"']+)["']/g)) {
      rujukan.push(cocok[1]);
    }
    if (relatif === chunkRuteAwal[0]) {
      // Subchunk malas di dalam rute awal (grafik Dashboard) ikut
      // precache; hasil build Vite menulisnya import(`./x.js`).
      for (const cocok of isi.matchAll(/\bimport\s*\(\s*["'`](\.[^"'`]+)["'`]\s*\)/g)) {
        rujukan.push(cocok[1]);
      }
    }
  } else if (relatif.endsWith('.css')) {
    for (const cocok of isi.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
      // Font .woff adalah cadangan peramban lama; peramban yang
      // mendukung service worker mendukung woff2, jadi hanya woff2
      // yang di-precache (menghemat separuh unduhan font install).
      if (!cocok[1].endsWith('.woff')) rujukan.push(cocok[1]);
    }
  }
  for (const ruj of rujukan) {
    const tujuan = ruj.startsWith('/assets/')
      ? ruj.slice(1)
      : ruj.startsWith('.')
        ? posix.normalize(posix.join(dirname(relatif), ruj))
        : null;
    if (tujuan !== null && himpunanAset.has(tujuan) && !bootstrap.has(tujuan)) {
      antrean.push(tujuan);
    }
  }
}
const daftarBootstrap = [...bootstrap].sort().map((relatif) => `/${relatif}`);
if (!daftarBootstrap.some((nama) => nama.endsWith('.js'))) {
  console.error('[cap-versi-sw] tidak ada aset JS bootstrap dari index.html — build tidak lengkap');
  process.exit(1);
}

const hash = createHash('sha256');
for (const nama of semuaAset) {
  hash.update(nama);
  hash.update('\0');
}
hash.update(indexHtml);
hash.update(JSON.stringify(daftarBootstrap));
const versi = hash.digest('hex').slice(0, 16);

await writeFile(swPath, sw.replaceAll(TOKEN, versi).replace(PENANDA_BOOTSTRAP, JSON.stringify(daftarBootstrap)));
console.log(
  `[cap-versi-sw] nama cache service worker: routex-static-${versi}, ${daftarBootstrap.length} aset bootstrap di-precache`,
);
