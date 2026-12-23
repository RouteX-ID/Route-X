import React from 'react';
import type { Provider, EgressPool, Credential, OAuthSession } from '../../types';
import { Button } from '../common/Button';
import { Toggle } from '../common/Toggle';
import { StatusDot } from '../common/StatusDot';
import { Tooltip } from '../common/Tooltip';
import { cn } from '../../utils/cn';
import {
  Sliders,
  Copy,
  FlaskConical,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';
import { ProviderBrandIcon } from './ProviderIcons';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import {
  statusKesehatanEfektif,
  usePenandaKesehatanBelumTerverifikasi,
  usePengukuranKesehatan,
  latensiKesehatanEfektif,
} from '../../lib/kesehatanPenyedia';

export interface ProviderCardProps {
  provider: Provider;
  egressPool?: EgressPool;
  poolSummary?: {
    credentials: Credential[];
    oauthSessions: OAuthSession[];
    // Penanda gagal-muat ringkasan (audit3 B-075): true bila daftar
    // kredensial/sesi OAuth provider ini gagal dibaca — kartu wajib
    // menampilkannya sebagai kegagalan, bukan keadaan kosong.
    gagalMuat?: boolean;
    // Penanda ringkasan masih dimuat (B-377): entri belum ada
    // selama query halaman induk berjalan — kartu menampilkan
    // keadaan memuat, bukan klaim "Belum ada kredensial".
    memuat?: boolean;
  };
  // Refaktor UI/UX Des 2026: jumlah pemetaan model aktif penyedia ini
  // (teks polos di baris hitungan). null/undefined = belum terukur
  // (daftar model memuat/gagal/terpotong) → "—", bukan 0 karangan.
  jumlahModel?: number | null;
  // Audit tahap 3: daftar pool egress sudah terukur (tiba &
  // tidak galat). Belum terukur → label jalur "—", bukan klaim
  // 'Langsung (tanpa proksi)'; egress_pool_id terisi tetapi pool
  // tak ditemukan (terhapus/terpotong) juga "—".
  egressTerukur?: boolean;
  // Audit tahap 3: jumlah model sedang disegarkan (refetch) —
  // aria-busy tanpa opacity (kontras PR #281).
  jumlahModelMenyegarkan?: boolean;
  isCustom: boolean;
  onOpenDrawer: (provider: Provider, tab?: 'models' | 'credentials' | 'settings') => void;
  onProbe: (provider: Provider) => Promise<void> | void;
  onQuickAddAccount: (provider: Provider) => void;
  onCopyBaseUrl: (url: string) => Promise<void> | void;
  // Aksi enable/disable provider (B-086): saklar memanggil toggle resmi
  // provider di halaman induk; pola saklar sama dengan RuleCard.
  onToggle: (provider: Provider) => Promise<void> | void;
  isProbing?: boolean;
  isToggling?: boolean;
  // Sapuan ronde 4 temuan 3: penyedia ini sedang dihapus
  // (konfirmasi/DELETE berjalan instance halaman ini) —
  // aksi tulis kartunya (toggle/probe/tambah kunci)
  // nonaktif selama pending; Kelola tetap boleh dibuka
  // dan drawer-nya ditutup penyelesaian DELETE.
  isDeleting?: boolean;
}

// Fase 4 (Calm Console): kartu provider menjadi baris daftar polos —
// tanpa kotak bersarang, bilah indikator, dan aksen ungu khusus custom.
// Refaktor UI/UX Des 2026: badan kartu ditenangkan menjadi tiga baris
// teks di kiri — (1) nama + status, (2) protokol · URL dasar redup,
// (3) hitungan polos (model · kredensial · jalur egress) — dan SEMUA
// aksi rata kanan dalam satu grup (sakelar, Uji Latensi, Kelola).
// "Kelola" kini sekunder: satu aksi primer per halaman adalah
// "Tambah Penyedia" di kepala halaman, bukan satu tombol biru per kartu.
// Ikon perisai AES-GCM per kartu dibuang — enkripsi kunci berlaku
// untuk semua penyedia dan sudah dinyatakan sekali di strip ringkasan.
export const ProviderCard: React.FC<ProviderCardProps> = ({
  provider: p,
  egressPool,
  poolSummary,
  jumlahModel,
  egressTerukur = false,
  jumlahModelMenyegarkan = false,
  isCustom,
  onOpenDrawer,
  onProbe,
  onQuickAddAccount,
  onCopyBaseUrl,
  onToggle,
  isProbing = false,
  isToggling = false,
  isDeleting = false,
}) => {
  const { t, tJamak } = useBahasa();
  const penandaKesehatan = usePenandaKesehatanBelumTerverifikasi();
  const pengukuranKesehatan = usePengukuranKesehatan();
  const pool = poolSummary || { credentials: [], oauthSessions: [] };
  const directCreds = (pool.credentials || []).filter(
    (c: Credential) =>
      !c.label.startsWith('oauth:') &&
      !(pool.oauthSessions || []).some((s: OAuthSession) => s.credential_id === c.id)
  );
  const activeOAuth = (pool.oauthSessions || []).filter((s: OAuthSession) => s.enabled).length;
  const activeDirect = directCreds.filter((c: Credential) => c.enabled).length;
  const totalAccounts = (pool.oauthSessions || []).length + directCreds.length;
  const activeAccounts = activeOAuth + activeDirect;

  // Ronde 13 temuan 5: status efektif — penanda belum
  // terverifikasi menurunkan hasil probe konfigurasi
  // lama jadi neutral (latensi ikut tertahan gerbang
  // healthy/degraded di bawah).
  const statusEfektif = statusKesehatanEfektif(p, penandaKesehatan, pengukuranKesehatan);
  const providerStatus: 'healthy' | 'degraded' | 'unhealthy' | 'disabled' | 'neutral' =
    statusEfektif === 'unknown' ? 'neutral' : statusEfektif;

  const cleanBaseUrl = p.base_url.replace(/^https?:\/\//, '');
  const nama = p.display_name || p.name;
  // Polesan P-09: subteks kind disembunyikan hanya saat ia
  // menduplikasi badge "Kustom" ('custom'/'manual'); kind sah lain
  // pada provider kustom tetap tampil.
  const tampilKind = !(isCustom && (p.kind === 'custom' || p.kind === 'manual'));

  return (
    // B-1631 (arahan Arpay): setiap kartu provider adalah box samar
    // sendiri (bg-surface-1/40 + border/60) — per provider, bukan
    // satu box bersama untuk daftar.
    // B-1673: flex-wrap + min-w blok identitas — di ponsel grup aksi
    // membungkus ke baris sendiri alih-alih menekan nama.
    <div className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 flex flex-wrap items-start gap-x-4 gap-y-3" data-testid={`provider-card-${p.name}`}>
      <div className="flex items-start gap-3 min-w-[140px] flex-1 basis-[280px]">
        <button
          type="button"
          onClick={() => onOpenDrawer(p, 'settings')}
          aria-label={t('penyedia.bukaPengaturanAria', { nama })}
          title={
            isCustom
              ? t('penyedia.ikonKustomTitle')
              : t('penyedia.ikonTitle')
          }
          className="relative w-11 h-11 sm:pointer-fine:w-10 sm:pointer-fine:h-10 rounded-lg flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer bg-bg-surface-2/70 border border-border text-text-primary hover:border-border-hover"
        >
          <ProviderBrandIcon
            providerIdOrKind={p.kind}
            name={p.name}
            className="w-5 h-5"
            isCustom={isCustom}
          />
          <span
            className="absolute bottom-0 right-0 w-4 h-4 rounded-full bg-bg-surface border border-border text-text-muted flex items-center justify-center"
            aria-hidden="true"
          >
            <Sliders className="w-2.5 h-2.5" aria-hidden="true" />
          </span>
        </button>

        <div className="min-w-0 flex-1">
          {/* Baris 1: nama + status. B-1673: latensi tampil SEKALI,
              hanya lewat StatusDot. */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
            <h3 className="font-semibold text-text-primary text-sm truncate" title={nama}>
              {nama}
            </h3>
            {isCustom && (
              <span className="px-1.5 py-0.5 text-label font-mono rounded bg-bg-surface-2 text-text-secondary border border-border flex-shrink-0">
                {t('penyedia.kustom')}
              </span>
            )}
            {/* B-1505/B-1841: gerbang kejujuran latensi — backend kini
                menulis LatencyMS: nil bila probe tidak pernah berjalan
                (adapter gagal disiapkan), jadi 0 adalah latensi TERUKUR
                dan diteruskan ke StatusDot sebagai "0 ms"; hanya null
                (belum terukur) yang ditahan. */}
            <StatusDot
              status={providerStatus}
              latencyMs={
                // Audit UI/UX Des 2026: latensi hanya untuk probe yang
                // dijawab (sehat/terdegradasi); durasi probe gagal bukan
                // latensi layanan ("Terganggu 0 ms" menyesatkan).
                latensiKesehatanEfektif(p, pengukuranKesehatan) != null && (providerStatus === 'healthy' || providerStatus === 'degraded')
                  ? latensiKesehatanEfektif(p, pengukuranKesehatan)
                  : undefined
              }
            />
          </div>

          {/* Baris 2: protokol · URL dasar — redup, mono. Refaktor UI/UX
              Des 2026: flex-wrap — di 390px URL dulu terpotong jadi
              "127.0.0.1:9…"; kini URL + salin turun ke baris sendiri
              bila tak muat (desktop tetap satu baris, truncate). */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-1.5 text-label font-mono text-text-muted min-w-0">
            {tampilKind && (
              <>
                <span className="shrink-0">{p.kind}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className="min-w-0 break-all sm:truncate" title={p.base_url}>
              {cleanBaseUrl}
            </span>
            <Tooltip content={t('penyedia.salinUrlDasar')} position="top">
              <button
                type="button"
                onClick={() => void onCopyBaseUrl(p.base_url)}
                aria-label={t('penyedia.salinUrlDasarAria', { nama: p.display_name || p.name })}
                className="p-1.5 rounded-nav text-text-muted hover:text-white hover:bg-bg-surface-2 transition-colors flex-shrink-0 cursor-pointer min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-[32px] sm:pointer-fine:min-w-[32px] flex items-center justify-center focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </Tooltip>
          </div>

          {/* Baris 3: hitungan polos — model · kredensial · jalur egress. */}
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-text-secondary">
            <span title={t('model.jumlahModelPenyediaTitle')} aria-busy={jumlahModelMenyegarkan || undefined}>
              {jumlahModel == null
                ? t('model.jumlahModelPenyediaBelum')
                : tJamak('model.jumlahModelPenyediaSatu', 'model.jumlahModelPenyediaLain', jumlahModel)}
            </span>
            <span className="text-text-muted" aria-hidden="true">·</span>
            {pool.memuat ? (
              // B-377: ringkasan belum tiba — keadaan memuat yang
              // netral, sebelum cabang gagal-muat maupun kosong.
              <span className="text-text-muted" role="status">
                {t('penyedia.memuatRingkasan')}
              </span>
            ) : pool.gagalMuat ? (
              // Ringkasan gagal dibaca: tampilkan kegagalannya secara jujur.
              // Mengklaim "Belum ada kredensial" di sini menyesatkan operator
              // (audit3 B-075) — kredensial bisa saja ada, hanya tak terbaca.
              <span className="inline-flex items-center gap-1.5 text-amber-300/90" role="status">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('penyedia.ringkasanGagal')}</span>
              </span>
            ) : totalAccounts === 0 ? (
              <span className="inline-flex items-center gap-2">
                <span>{t('penyedia.belumAdaKredensial')}</span>
                <button
                  type="button"
                  onClick={() => onQuickAddAccount(p)}
                  disabled={isDeleting}
                  aria-label={t('penyedia.tambahKunciAria', { nama: p.display_name || p.name })}
                  className="text-label text-accent-text hover:underline shrink-0 font-medium cursor-pointer min-h-[44px] sm:pointer-fine:min-h-[32px] flex items-center disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {t('penyedia.tambahKunci')}
                </button>
              </span>
            ) : (
              <span>
                {tJamak('penyedia.kredensialAktifSatu', 'penyedia.kredensialAktifLain', activeAccounts, {
                  // B-1084: satu label strategi priority — "Prioritas",
                  // sama dengan LABEL_STRATEGI.priority.label.
                  strategi:
                    p.credential_strategy === 'priority'
                      ? t('penyedia.strategiPrioritas')
                      : t('penyedia.strategiRoundRobin'),
                })}
              </span>
            )}
            <span className="text-text-muted" aria-hidden="true">·</span>
            <span className="text-text-muted">
              {egressPool
                ? egressPool.name
                : p.egress_pool_id || !egressTerukur
                  ? '—'
                  : t('penyedia.langsungTanpaProksi')}
            </span>
          </div>
        </div>
      </div>

      {/* Grup aksi rata kanan. Disposisi Neon ronde 1/2 PR #81: area
          sentuh 44px sakelar hidup di tombol Toggle bersama (::before),
          bukan pembungkus <span> pasif; cn() menjaga token statis
          kelas tetap utuh di sumber untuk pemindai Tailwind. */}
      {/* flex-wrap justify-end: di 320px (lebar isi kartu ±264px)
          ketiga kontrol nyaris pas — bila tidak, tombol membungkus
          rata kanan, bukan meluber keluar kartu. */}
      <div className="flex flex-wrap items-center justify-end gap-2 ml-auto max-w-full">
        <Toggle
          checked={p.enabled}
          disabled={isToggling || isDeleting}
          onToggle={() => void onToggle(p)}
          title={p.enabled ? t('penyedia.nonaktifkanPenyedia') : t('penyedia.aktifkanPenyedia')}
          ariaLabel={
            p.enabled
              ? t('penyedia.nonaktifkanPenyediaAria', { nama: p.display_name || p.name })
              : t('penyedia.aktifkanPenyediaAria', { nama: p.display_name || p.name })
          }
          className={cn(isToggling && 'cursor-wait')}
        />
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void onProbe(p)}
          disabled={isDeleting}
          isLoading={isProbing}
          icon={<FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />}
          className="min-h-[44px] sm:pointer-fine:min-h-[36px] text-xs"
          aria-label={t('penyedia.ujiLatensiAria', { nama: p.display_name || p.name })}
        >
          {t('penyedia.ujiLatensi')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onOpenDrawer(p, 'models')}
          icon={<ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />}
          className="min-h-[44px] sm:pointer-fine:min-h-[36px] text-xs"
          aria-label={t('penyedia.kelolaAkunAria', { nama: p.display_name || p.name })}
        >
          {t('penyedia.kelola')}
        </Button>
      </div>
    </div>
  );
};
