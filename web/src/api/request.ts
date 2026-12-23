// Route-X API Client — dedupe GET, invalidasi scope, request,
// fetchAllPages (B-1904 R6 tahap 2, pindah utuh dari client.ts).
// Lapis di atas inti.ts; berkas grup metode mengimpor dari sini,
// konsumen luar tetap lewat fasad './client'.
import { tJamak } from '../lib/bahasa/inti';
import { generasiSesiKini } from '../lib/identitasSesi';
import {
  galatFrontend,
  lakukanRequest,
  METODE_MUTASI,
  TIMEOUT_BAWAAN_MS,
  type OpsiRequest,
} from './inti';

// GET identik yang sedang dalam penerbangan berbagi satu promise (V-FF-32).
interface GetTerbang {
  janji: Promise<unknown>;
  generasiAwal: number;
  tenggatAkhir: number;
}
const getSedangTerbang = new Map<string, GetTerbang>();

// PR-8 ronde 5 (Blacksmith P2): dedup tidak boleh melintasi mutasi.
// GET yang mulai sebelum DELETE/PUT/POST berhasil bisa membawa data
// pra-mutasi; refresh pasca-mutasi yang memakai ulang promise itu
// (atau pemanggil lama yang menerapkan responsnya sesudah refresh
// segar) memunculkan lagi item terhapus dengan aksi tulis aktif.
//
// PR-8 ronde 6 (Blacksmith P2) membatasi mekanisme itu agar tidak
// mengunci daftar tanpa batas:
// - Invalidasi hanya untuk bacaan TERDAMPAK: scope per koleksi
//   (/api/admin/<domain>/<koleksi>/…, sketsa Blacksmith ronde 6)
//   ditambah bump lintas-koleksi eksplisit di bawah untuk mutasi
//   yang memang mengubah koleksi lain. Mutasi koleksi lain tidak
//   me-restart bacaan ini. Reset data dan restore cadangan
//   berdampak global. Rute uji dikenali persis (ronde 7): menekan
//   Uji webhook lain selama refresh daftar berjalan tidak boleh
//   me-restart bacaan; ping webhook hanya menulis audit, probe
//   penyedia/egress menulis health+latency+audit, dan uji model
//   menulis baris requests diagnostik (B-191) — bacaan yang
//   dibaca ulang persis yang terdampak tulisan itu.
// - Hanya respons SUKSES basi yang dibaca ulang. Galat/timeout
//   diteruskan apa adanya: mengulang kegagalan hanya memperpanjang
//   kunci daftar, dan galat tidak menerapkan data basi ke UI.
// - Bacaan ulang dibatasi tenggat ASLI permintaan pertama: sisa
//   waktu yang dipakai, bukan timeout segar, sehingga mutasi
//   berulang tidak dapat memperpanjang kunci melewati tenggat itu.
let generasiMutasi = 0;
// Review 6453683757: riwayat membedakan mutasi sukses dari
// mutasi gagal. Keduanya menginvalidasi bacaan koleksi biasa
// (review 6449798751: mutasi gagal bisa sudah terapan dan
// responsnya hilang), tetapi hanya mutasi sukses yang boleh
// memicu REPLAY bacaan berkerja upstream (lihat
// bacaanBerkerjaUpstream) — tulis provider lain yang ditolak
// tanpa mengubah state tidak boleh menghabiskan panggilan
// upstream kedua untuk kuota yang sedang terbang.
let riwayatMutasi: { generasi: number; pathname: string; gagal: boolean }[] =
  [];
let jumlahGetTerbang = 0;

function pathnameDari(path: string): string {
  return path.split('?')[0];
}

// Scope koleksi sebuah pathname: /api/admin/<domain>/<koleksi>
// (mis. /api/admin/automation/webhooks menaungi daftar, detail,
// dan riwayat pengirimannya). Grup cli tidak punya tingkat
// koleksi (detected/configure/env-export adalah aksi sejajar),
// jadi scope-nya grup itu sendiri. Di luar admin, scope adalah
// /api/<domain> (mis. /api/auth menaungi me/login/logout).
function scopeDari(pathname: string): string {
  const segmen = pathname.split('/').filter(Boolean);
  if (segmen[0] === 'api' && segmen[1] === 'admin' && segmen[2]) {
    // Scope dibangun dari segmen, bukan literal endpoint: penjaga
    // rute Go (TestClientRouteMatching) membaca literal path admin
    // di berkas ini sebagai endpoint yang dipanggil, dan scope
    // bukan endpoint (CI go ronde 6 merah karenanya).
    if (segmen[2] === 'cli' || !segmen[3]) return `/${segmen.slice(0, 3).join('/')}`;
    return `/${segmen.slice(0, 4).join('/')}`;
  }
  return `/${segmen.slice(0, 2).join('/')}`;
}

// Scope koleksi admin dari nama domain/koleksinya (alasan bentuk
// join sama seperti scopeDari di atas).
function scopeAdmin(domain: string, koleksi?: string): string {
  return `/${['api', 'admin', domain, ...(koleksi ? [koleksi] : [])].join('/')}`;
}

// Mutasi satu koleksi yang terbukti mengubah koleksi lain:
// menghapus pengguna mencabut kunci API-nya; menghapus/menonaktifkan
// penyedia mengubah daftar model, aturan routing yang merujuknya,
// pemutus sirkuit, dan ringkasan observabilitas; alias/harga model
// tampil di daftar penyedia dan aturan; pool egress tampil pada
// kredensial penyedia. Tanpa bump ini bacaan koleksi lain yang
// tumpang tindih menyerahkan data pra-mutasi.
const BUMP_LINTAS_KOLEKSI: Record<string, string[]> = {
  [scopeAdmin('access', 'users')]: [scopeAdmin('access', 'api-keys')],
  [scopeAdmin('upstreams', 'providers')]: [
    scopeAdmin('upstreams', 'models'),
    scopeAdmin('gateway', 'routing-rules'),
    scopeAdmin('gateway', 'circuit-breakers'),
    scopeAdmin('observability'),
  ],
  [scopeAdmin('upstreams', 'models')]: [
    scopeAdmin('upstreams', 'providers'),
    scopeAdmin('gateway', 'routing-rules'),
  ],
  [scopeAdmin('upstreams', 'egress-pools')]: [scopeAdmin('upstreams', 'providers')],
};

function diBawahScope(pathname: string, scope: string): boolean {
  return pathname === scope || pathname.startsWith(`${scope}/`);
}

function mutasiMempengaruhi(mutasiPathname: string, getPathname: string): boolean {
  // Reset data dan restore cadangan mengganti seluruh isi server.
  if (
    mutasiPathname === '/api/admin/system/reset-data' ||
    mutasiPathname === '/api/admin/system/backup/restore'
  ) {
    return true;
  }
  // PR-8 ronde 7 (Blacksmith P2): rute uji dikenali dari rute
  // persisnya, bukan akhiran segmen terakhir — akhiran membebaskan
  // tulisan asli berujung sama (mis. DELETE pengaturan bernama
  // "test") dan menyembunyikan dampak probe penyedia.
  // PR-8 ronde 8 (Blacksmith P2/P3): semua rute uji di bawah
  // menulis audit (writeAudit), jadi bacaan audit-logs pra-uji
  // wajib dibaca ulang; dampak tambahannya per rute terverifikasi
  // ke handler backend-nya.
  const audit = getPathname === scopeAdmin('system', 'audit-logs');
  // Probe penyedia MENULIS health+latency (RecordHealth) + audit:
  // daftar penyedia dan health observabilitas pra-probe dibaca ulang.
  if (/^\/api\/admin\/upstreams\/providers\/[^/]+\/probe$/.test(mutasiPathname)) {
    return (
      audit ||
      getPathname === scopeAdmin('upstreams', 'providers') ||
      getPathname === scopeAdmin('observability', 'health')
    );
  }
  // Probe pool egress MENULIS health pool (RecordHealth sehat maupun
  // tidak) + audit: daftar pool pra-probe dibaca ulang agar kartu
  // tidak bertentangan dengan hasil probe.
  if (/^\/api\/admin\/upstreams\/egress-pools\/[^/]+\/test$/.test(mutasiPathname)) {
    return audit || getPathname === scopeAdmin('upstreams', 'egress-pools');
  }
  // Ping webhook (tersimpan maupun draf) mengirim langsung dan
  // hanya menulis audit test_ping/test_draft — BUKAN antrean
  // deliveries, jadi riwayat deliveries tidak dibaca ulang.
  if (/^\/api\/admin\/automation\/webhooks\/(?:[^/]+\/test|test-draft)$/.test(mutasiPathname)) {
    return audit;
  }
  // Uji model menulis SATU baris requests diagnostik
  // (catatJejakUjiModel, B-191; tanpa audit): daftar requests
  // pra-uji wajib dibaca ulang, bacaan lain tidak terdampak.
  if (/^\/api\/admin\/upstreams\/providers\/[^/]+\/test-model$/.test(mutasiPathname)) {
    return getPathname === scopeAdmin('requests');
  }
  // Pasang harga satu pemetaan hanya mengubah riwayat pemetaan itu
  // (plus tampilan harga di penyedia/aturan) — bacaan riwayat
  // pemetaan lain tidak boleh dibuang.
  const hargaPemetaan = mutasiPathname.match(
    /^\/api\/admin\/upstreams\/models\/mappings\/([^/]+)\/pricing$/,
  );
  if (hargaPemetaan) {
    const daftarPemetaanPenyedia = new RegExp(
      `^${scopeAdmin('upstreams', 'providers')}/[^/]+/models$`,
    );
    return (
      getPathname ===
        `${scopeAdmin('upstreams', 'models')}/mappings/${hargaPemetaan[1]}/pricing/history` ||
      (diBawahScope(getPathname, scopeAdmin('upstreams', 'providers')) &&
        !daftarPemetaanPenyedia.test(getPathname)) ||
      diBawahScope(getPathname, scopeAdmin('gateway', 'routing-rules'))
    );
  }
  const scope = scopeDari(mutasiPathname);
  if (diBawahScope(getPathname, scope)) return true;
  return (BUMP_LINTAS_KOLEKSI[scope] ?? []).some((lain) => diBawahScope(getPathname, lain));
}

// Review 6453683757 + 6454452066: bacaan yang TIDAK aman
// di-replay otomatis karena replay-nya sendiri berkerja ke
// upstream, bukan sekadar membaca koleksi lokal server.
// Satu-satunya bentuk itu di klien ini: kuota sesi OAuth
// (penyedia.ts) pada KEDUA variannya — refresh=true memaksa
// pengambilan segar dari upstream, dan refresh=false pun
// bisa memanggil upstream saat cache backend kosong (hasil
// gagal tidak tersimpan di cache, jadi replay-nya
// menghabiskan panggilan upstream kedua juga). Sapuan tahap
// 3: GET lain (daftar/rincian/observabilitas/harga acuan
// katalog lokal) membaca state server sendiri, dan request
// berkerja upstream lain (probe/uji model/ping webhook)
// adalah POST mutasi yang tidak pernah di-replay mekanisme
// ini. Invalidasi dedup pra-mutasi dan replay bacaan
// koleksi biasa oleh mutasi gagal tetap berlaku.
function bacaanBerkerjaUpstream(path: string): boolean {
  const pathname = path.split('?')[0];
  return /^\/api\/admin\/upstreams\/providers\/[^/]+\/oauth\/sessions\/[^/]+\/quota$/.test(
    pathname,
  );
}

function adaMutasiTerdampakSejak(
  generasiAwal: number,
  getPath: string,
  untukReplay = false,
): boolean {
  const getPathname = pathnameDari(getPath);
  // Replay bacaan berkerja upstream hanya dipicu mutasi yang
  // terbukti sukses mengubah state; mutasi gagal tetap
  // menginvalidasi bacaan biasa dan tetap memblokir pemakaian
  // ulang promise dedup pra-mutasi oleh pemanggil berikutnya
  // (untukReplay=false, perlindungan review 6449798751) —
  // pemanggil eksplisit baru memang meminta bacaan baru,
  // sedangkan replay otomatis tidak diminta siapa pun.
  const hanyaSukses = untukReplay && bacaanBerkerjaUpstream(getPath);
  return riwayatMutasi.some(
    (m) =>
      m.generasi > generasiAwal &&
      !(hanyaSukses && m.gagal) &&
      mutasiMempengaruhi(m.pathname, getPathname),
  );
}

export async function request<T>(path: string, options: OpsiRequest = {}): Promise<T> {
  return requestInternal<T>(path, options, undefined, options.timeoutMs ?? TIMEOUT_BAWAAN_MS);
}

async function requestInternal<T>(
  path: string,
  options: OpsiRequest,
  tenggatAkhirWarisan: number | undefined,
  durasiTenggatMs: number,
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const bisaDedup = method === 'GET' && !options.body && !options.signal;
  if (!bisaDedup) {
    // GET ber-signal melewati dedup, tetapi perlindungan pascamutasi
    // tetap berlaku: bacaan yang dimulai sebelum mutasi terdampak
    // dibaca ulang sekali sesudahnya — kecuali replay bacaan
    // berkerja upstream oleh mutasi gagal (review 6453683757,
    // lihat adaMutasiTerdampakSejak).
    if (method === 'GET' && !options.body && options.signal) {
      const durasiMs = options.timeoutMs ?? TIMEOUT_BAWAAN_MS;
      const tenggatAkhir = Date.now() + durasiMs;
      let generasiAwal = generasiMutasi;
      // Ronde 12 temuan 3 (sapuan): replay sesudah sesi
      // berganti akan terbit di bawah kredensial sesi
      // penerus dan menyerahkan datanya ke pemanggil sesi
      // lama — hasil asal (milik sesi pemanggil) yang
      // dikembalikan, tanpa permintaan lanjutan.
      const generasiSesiAwal = generasiSesiKini();
      jumlahGetTerbang += 1;
      try {
        let hasil = await lakukanRequest<T>(path, options, false);
        while (
          generasiSesiKini() === generasiSesiAwal &&
          adaMutasiTerdampakSejak(generasiAwal, path, true)
        ) {
          const sisaMs = tenggatAkhir - Date.now();
          if (sisaMs <= 0) {
            throw galatFrontend(0, 'request_timeout', 'umum.permintaanMelewatiBatasWaktu', {
              detik: Math.round(durasiMs / 1000),
            });
          }
          generasiAwal = generasiMutasi;
          hasil = await lakukanRequest<T>(path, { ...options, timeoutMs: sisaMs }, false, durasiMs);
        }
        return hasil;
      } finally {
        jumlahGetTerbang -= 1;
        if (jumlahGetTerbang === 0) riwayatMutasi = [];
      }
    }
    // Review 6449798751: mutasi yang GAGAL ikut dicatat sebagai
    // mutasi terdampak — PUT/DELETE bisa sudah terapan di
    // server dan hanya responsnya yang hilang, jadi
    // generasiMutasi yang tidak naik membuat GET dedup
    // pra-mutasi yang masih terbang dipakai ulang bacaan
    // pasca-galat (daftar provider berstempel versi baru di
    // atas data pra-mutasi). Mencatatnya memaksa fetch segar
    // untuk pemanggil berikutnya dan bacaan ulang untuk
    // pemanggil GET lama; mutasi yang memang ditolak server
    // hanya berbiaya satu bacaan ulang itu. Review 6453683757:
    // biaya itu tidak boleh berupa panggilan upstream kedua —
    // entri gagal ditandai agar replay bacaan berkerja
    // upstream (kuota kedua varian refresh) tidak dipicu olehnya,
    // sementara bacaan koleksi biasa tetap dibaca ulang dan
    // dedup pra-mutasi tetap tidak dipakai ulang.
    const catatMutasi = (gagal: boolean) => {
      if (!METODE_MUTASI.includes(method)) return;
      generasiMutasi += 1;
      // Tanpa GET terbang tidak ada bacaan lama yang perlu dilindungi;
      // riwayat hanya hidup selama ada bacaan yang tumpang tindih.
      if (jumlahGetTerbang > 0) {
        riwayatMutasi.push({
          generasi: generasiMutasi,
          pathname: pathnameDari(path),
          gagal,
        });
      }
    };
    let hasil: T;
    try {
      hasil = await lakukanRequest<T>(path, options, false);
    } catch (err) {
      catatMutasi(true);
      throw err;
    }
    catatMutasi(false);
    return hasil;
  }
  const timeoutMs = options.timeoutMs ?? TIMEOUT_BAWAAN_MS;
  const tenggatAkhir = tenggatAkhirWarisan ?? Date.now() + timeoutMs;
  // Ronde 12 temuan 3: kunci dedup terpisah per generasi
  // sesi — GET path sama sesi B tidak meminjam promise
  // sesi A yang masih terbang; dalam sesi yang sama dedup
  // tetap berlaku.
  const generasiSesiAwal = generasiSesiKini();
  const kunci = `${generasiSesiAwal}:${method} ${path}`;
  const ada = getSedangTerbang.get(kunci);
  if (
    ada &&
    // Promise lama hanya boleh dipakai ulang bila tidak ada mutasi
    // terdampak sejak ia mulai, dan tenggatnya tidak melewati
    // tenggat pemanggil ini (bacaan ulang tidak boleh meminjam
    // tenggat yang lebih panjang dari tenggat aslinya).
    !adaMutasiTerdampakSejak(ada.generasiAwal, path) &&
    ada.tenggatAkhir <= tenggatAkhir
  ) {
    return ada.janji as Promise<T>;
  }
  const generasiAwal = generasiMutasi;
  jumlahGetTerbang += 1;
  const janji = (async (): Promise<T> => {
    // Galat (termasuk timeout) diteruskan tanpa bacaan ulang —
    // lihat catatan ronde 6 di atas.
    const hasil = await lakukanRequest<T>(path, options, false, durasiTenggatMs);
    if (
      generasiSesiKini() === generasiSesiAwal &&
      adaMutasiTerdampakSejak(generasiAwal, path, true)
    ) {
      const sisaMs = tenggatAkhir - Date.now();
      if (sisaMs <= 0) {
        throw galatFrontend(0, 'request_timeout', 'umum.permintaanMelewatiBatasWaktu', {
          detik: Math.round(durasiTenggatMs / 1000),
        });
      }
      return requestInternal<T>(path, { ...options, timeoutMs: sisaMs }, tenggatAkhir, durasiTenggatMs);
    }
    return hasil;
  })();
  const entri: GetTerbang = {
    janji: janji as Promise<unknown>,
    generasiAwal,
    tenggatAkhir,
  };
  // PR-8 ronde 9 (Neon PR8-R9-1): bacaan ulang internal
  // ber-tenggat sisa pendek TIDAK didaftarkan ke peta dedup —
  // ia tidak boleh menggusur entri segar pemanggil lain maupun
  // dipinjam pemanggil baru yang tenggatnya jauh lebih panjang.
  if (tenggatAkhirWarisan === undefined) {
    getSedangTerbang.set(kunci, entri);
  }
  const bersihkan = () => {
    if (getSedangTerbang.get(kunci) === entri) {
      getSedangTerbang.delete(kunci);
    }
    jumlahGetTerbang -= 1;
    if (jumlahGetTerbang === 0) {
      riwayatMutasi = [];
    }
  };
  void janji.then(bersihkan, bersihkan);
  return janji;
}

// fetchAllPages mengikuti rantai next_cursor sampai habis (audit F7):
// daftar admin di backend terpotong pada batas halaman bawaan (50), jadi
// halaman yang hanya membaca halaman pertama diam-diam menyembunyikan
// data ke-51 dan seterusnya. Batas 25 halaman x 200 baris (5.000 item)
// adalah pengaman, bukan perilaku normal untuk instalasi pribadi.
// Audit3 V-FF-28: mencapai pengaman itu tidak lagi senyap — hasil membawa
// penanda `terpotong: true` (dan peringatan konsol), termasuk bila kursor
// dari server berputar ke nilai yang sudah pernah dipakai.
export interface HasilSemuaHalaman<T> {
  items: T[];
  terpotong?: boolean;
}

export async function fetchAllPages<T>(
  fetchPage: (cursor?: string) => Promise<{ items: T[]; next_cursor?: string }>
): Promise<HasilSemuaHalaman<T>> {
  const items: T[] = [];
  // Ronde 12 temuan 3 (sapuan): rantai halaman milik sesi
  // saat dimulai — halaman berikutnya sesudah sesi
  // berganti akan terbaca di bawah kredensial penerus dan
  // tercampur ke daftar sesi lama. Berhenti dengan galat
  // sesi, bukan meneruskan rantai lintas sesi.
  const generasiSesiAwal = generasiSesiKini();
  const kursorPernah = new Set<string>();
  let cursor: string | undefined;
  let terpotong = false;
  for (let page = 0; page < 25; page++) {
    if (page > 0 && generasiSesiKini() !== generasiSesiAwal) {
      throw galatFrontend(0, 'session_changed', 'login.sesiBerakhir');
    }
    const res = await fetchPage(cursor);
    items.push(...(res.items || []));
    if (!res.next_cursor) break;
    if (kursorPernah.has(res.next_cursor)) {
      terpotong = true;
      break;
    }
    kursorPernah.add(res.next_cursor);
    cursor = res.next_cursor;
    if (page === 24) {
      terpotong = true;
    }
  }
  if (terpotong) {
    console.warn(
      tJamak('galatKlien.daftarTerpotongSatu', 'galatKlien.daftarTerpotongLain', items.length),
    );
  }
  return { items, terpotong: terpotong || undefined };
}
