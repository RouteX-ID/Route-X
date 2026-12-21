import type React from 'react';
import {
  LayoutDashboard,
  Terminal,
  Activity,
  Server,
  Boxes,
  GitFork,
  Network,
  KeyRound,
  Code2,
  Coins,
  HeartPulse,
  Webhook,
  ScrollText,
  Users,
  Sliders,
} from 'lucide-react';
import type { KunciBahasa } from './bahasa/kamus-id';

// Peta navigasi Route-X — SATU sumber kebenaran untuk arsitektur
// informasi (refaktor UI/UX Des 2026). Bilah sisi, navigasi bawah
// ponsel, palet perintah, judul <h1>/document.title, dan pengalihan
// rute lama semuanya diturunkan dari berkas ini; dulu empat tempat
// menyalin daftar rute masing-masing dan saling menyimpang.
//
// Tiap grup punya SATU tugas:
// - Pantau  : apa yang sedang terjadi (status, lalu lintas, tren).
// - Gateway : ke mana permintaan pergi (penyedia, model, aturan, proksi).
// - Akses   : siapa yang boleh memakai gateway dan seberapa banyak.
// - Sistem  : mengoperasikan gateway itu sendiri (kesehatan, notifikasi,
//             jejak audit, akun admin, konfigurasi).
// Awalan path mengikuti grup (/gateway/*, /access/*, /system/*) agar
// alamat dapat ditebak; halaman Pantau tetap di akar.
export const RUTE = {
  dasbor: '/',
  permintaan: '/requests',
  analitik: '/analytics',
  penyedia: '/gateway/providers',
  model: '/gateway/models',
  perutean: '/gateway/routing',
  egress: '/gateway/egress',
  kunciApi: '/access/keys',
  cli: '/access/cli',
  anggaran: '/access/budgets',
  kesehatan: '/system/health',
  webhook: '/system/webhooks',
  logAudit: '/system/audit-logs',
  pengguna: '/system/users',
  pengaturan: '/system/settings',
} as const;

export type IdRute = keyof typeof RUTE;

export interface ItemNavigasi {
  id: IdRute;
  path: string;
  label: KunciBahasa;
  ikon: React.ComponentType<{ className?: string }>;
  // Palet perintah: subjudul + sinonim dua bahasa (tak terlihat,
  // ikut dicocokkan filter — kueri bahasa lawan tetap menemukan item).
  sub: KunciBahasa;
  sinonim: string;
}

export interface GrupNavigasi {
  id: 'pantau' | 'gateway' | 'akses' | 'sistem';
  label: KunciBahasa;
  item: ItemNavigasi[];
}

export const GRUP_NAVIGASI: GrupNavigasi[] = [
  {
    id: 'pantau',
    label: 'navigasi.grupPantau',
    item: [
      { id: 'dasbor', path: RUTE.dasbor, label: 'navigasi.dasbor', ikon: LayoutDashboard, sub: 'palet.subDasbor', sinonim: 'dashboard dasbor beranda home ringkasan summary overview' },
      { id: 'permintaan', path: RUTE.permintaan, label: 'navigasi.permintaan', ikon: Terminal, sub: 'palet.subPermintaan', sinonim: 'requests permintaan galat errors error riwayat history log' },
      { id: 'analitik', path: RUTE.analitik, label: 'navigasi.analitik', ikon: Activity, sub: 'palet.subAnalitik', sinonim: 'analytics analitik observability observabilitas telemetri telemetry metrik metrics grafik chart latensi latency tren trend' },
    ],
  },
  {
    id: 'gateway',
    label: 'navigasi.grupGateway',
    item: [
      { id: 'penyedia', path: RUTE.penyedia, label: 'navigasi.penyedia', ikon: Server, sub: 'palet.subPenyedia', sinonim: 'providers penyedia provider upstream koneksi connection kredensial credential akun account' },
      { id: 'model', path: RUTE.model, label: 'navigasi.model', ikon: Boxes, sub: 'palet.subModel', sinonim: 'models model harga pricing price katalog catalog token' },
      { id: 'perutean', path: RUTE.perutean, label: 'navigasi.perutean', ikon: GitFork, sub: 'palet.subPerutean', sinonim: 'routing perutean failover combo alias prioritas priority aturan rule simulasi simulation' },
      { id: 'egress', path: RUTE.egress, label: 'navigasi.poolEgress', ikon: Network, sub: 'palet.subPoolEgress', sinonim: 'egress pool proksi proxy keluar outbound relay' },
    ],
  },
  {
    id: 'akses',
    label: 'navigasi.grupAkses',
    item: [
      { id: 'kunciApi', path: RUTE.kunciApi, label: 'navigasi.kunciApi', ikon: KeyRound, sub: 'palet.subKunciApi', sinonim: 'client klien kunci api key apikey keys perangkat device hubungkan connect' },
      { id: 'cli', path: RUTE.cli, label: 'navigasi.integrasiCli', ikon: Code2, sub: 'palet.subCli', sinonim: 'cli integrasi integrations terminal perkakas tools agen agent' },
      { id: 'anggaran', path: RUTE.anggaran, label: 'navigasi.anggaran', ikon: Coins, sub: 'palet.subAnggaran', sinonim: 'budgets budget anggaran batas laju rate limit limits biaya cost plafon' },
    ],
  },
  {
    id: 'sistem',
    label: 'navigasi.grupSistem',
    item: [
      { id: 'kesehatan', path: RUTE.kesehatan, label: 'navigasi.kesehatan', ikon: HeartPulse, sub: 'palet.subKesehatan', sinonim: 'health kesehatan diagnostics diagnostik sistem system uji test pemutus sirkuit circuit breaker pekerja worker jobs runtime' },
      { id: 'webhook', path: RUTE.webhook, label: 'navigasi.webhook', ikon: Webhook, sub: 'palet.subWebhook', sinonim: 'webhooks webhook notifikasi notification peristiwa event' },
      { id: 'logAudit', path: RUTE.logAudit, label: 'navigasi.logAudit', ikon: ScrollText, sub: 'palet.subLogAudit', sinonim: 'audit log jejak trail administratif administrative' },
      { id: 'pengguna', path: RUTE.pengguna, label: 'navigasi.pengguna', ikon: Users, sub: 'palet.subPengguna', sinonim: 'users pengguna user akun account admin administrator sesi session' },
      { id: 'pengaturan', path: RUTE.pengaturan, label: 'navigasi.pengaturan', ikon: Sliders, sub: 'palet.subPengaturan', sinonim: 'settings pengaturan konfigurasi configuration domain ssl cache cadangan backup bahasa language' },
    ],
  },
];

export const SEMUA_ITEM: ItemNavigasi[] = GRUP_NAVIGASI.flatMap((g) => g.item);

// Navigasi bawah ponsel: empat tujuan paling sering + "Lainnya"
// (membuka bilah sisi penuh).
export const ITEM_BAWAH_PONSEL: IdRute[] = ['dasbor', 'permintaan', 'penyedia', 'kunciApi'];

export function itemNavigasi(id: IdRute): ItemNavigasi {
  const item = SEMUA_ITEM.find((i) => i.id === id);
  if (!item) throw new Error(`item navigasi tidak dikenal: ${id}`);
  return item;
}

// Rute lama → rute kanonis. SEMUA alamat lama kini DIALIHKAN
// (replaceState, tanpa entri riwayat) — bukan alias yang merender
// halaman di bawah alamat lama — sehingga bilah alamat, penanda menu
// aktif, dan judul selalu sama untuk satu halaman. Bookmark lama tetap
// hidup. Tujuan yang membawa kueri sendiri (rate-limits) menimpa kueri
// asal; tujuan polos mempertahankan kueri asal.
const REDIREK_LAMA: Record<string, string> = {
  '/observability': RUTE.analitik,
  '/upstreams/providers': RUTE.penyedia,
  '/providers': RUTE.penyedia,
  '/upstreams/models': RUTE.model,
  '/models': RUTE.model,
  '/upstreams/routing': RUTE.perutean,
  '/routing': RUTE.perutean,
  // Pemutus sirkuit pindah dari Perutean ke Kesehatan Sistem.
  '/gateway/breakers': RUTE.kesehatan,
  '/breakers': RUTE.kesehatan,
  '/upstreams/egress': RUTE.egress,
  '/egress': RUTE.egress,
  '/client': RUTE.kunciApi,
  '/access/api-keys': RUTE.kunciApi,
  '/api-keys': RUTE.kunciApi,
  '/cli-integrations': RUTE.cli,
  '/integrations': RUTE.cli,
  '/gateway/budgets': RUTE.anggaran,
  '/budgets': RUTE.anggaran,
  '/gateway/rate-limits': `${RUTE.anggaran}?tab=limits`,
  '/rate-limits': `${RUTE.anggaran}?tab=limits`,
  '/system/jobs': RUTE.kesehatan,
  '/system/diagnostics': RUTE.kesehatan,
  '/diagnostics': RUTE.kesehatan,
  '/webhooks': RUTE.webhook,
  '/audit-logs': RUTE.logAudit,
  '/access/users': RUTE.pengguna,
  '/users': RUTE.pengguna,
  '/settings': RUTE.pengaturan,
};

// Tujuan pengalihan untuk path lengkap (dengan kueri), atau null bila
// path sudah kanonis/tidak dikenal.
export function tujuanRedirek(pathLengkap: string): string | null {
  const pisah = pathLengkap.indexOf('?');
  const pathname = pisah === -1 ? pathLengkap : pathLengkap.slice(0, pisah);
  const kueri = pisah === -1 ? '' : pathLengkap.slice(pisah + 1);
  const tujuan = Object.prototype.hasOwnProperty.call(REDIREK_LAMA, pathname) ? REDIREK_LAMA[pathname] : undefined;
  if (!tujuan) return null;
  if (tujuan.includes('?') || !kueri) return tujuan;
  return `${tujuan}?${kueri}`;
}

// Kunci judul kanonis untuk path (tanpa kueri). Rute lama berbagi judul
// tujuannya; rute asing → "Halaman tidak ditemukan".
export function kunciJudulUntukPath(pathname: string): KunciBahasa {
  const tujuan = Object.prototype.hasOwnProperty.call(REDIREK_LAMA, pathname) ? REDIREK_LAMA[pathname] : undefined;
  const kanonis = tujuan ? tujuan.split('?')[0] : pathname;
  const item = SEMUA_ITEM.find((i) => i.path === kanonis);
  return item ? item.label : 'navigasi.tidakDitemukanJudul';
}

// Kunci label grup untuk path (tanpa kueri) — remah Header menampilkan
// "Grup / Halaman" agar operator tahu letaknya di peta. Rute asing → null.
export function kunciGrupUntukPath(pathname: string): KunciBahasa | null {
  const tujuan = Object.prototype.hasOwnProperty.call(REDIREK_LAMA, pathname) ? REDIREK_LAMA[pathname] : undefined;
  const kanonis = tujuan ? tujuan.split('?')[0] : pathname;
  const grup = GRUP_NAVIGASI.find((g) => g.item.some((i) => i.path === kanonis));
  return grup ? grup.label : null;
}

// Item menu yang aktif untuk path (tanpa kueri) — dipakai bilah sisi
// dan navigasi bawah agar penanda aktif tidak gagal pada rute berkueri.
export function pathAktif(currentPath: string): string {
  return currentPath.split('?')[0];
}
