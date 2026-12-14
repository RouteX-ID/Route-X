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
  Users,
  FlaskConical,
  ArrowRight,
  Shield,
  AlertTriangle,
} from 'lucide-react';
import { ProviderBrandIcon } from './ProviderIcons';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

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
}

// Fase 4 (Calm Console): kartu provider menjadi baris daftar polos —
// tanpa kotak bersarang, bilah indikator, dan aksen ungu khusus custom.
// Seluruh teks, aria-label, dan aksi dipertahankan persis.
export const ProviderCard: React.FC<ProviderCardProps> = ({
  provider: p,
  egressPool,
  poolSummary,
  isCustom,
  onOpenDrawer,
  onProbe,
  onQuickAddAccount,
  onCopyBaseUrl,
  onToggle,
  isProbing = false,
  isToggling = false,
}) => {
  const { t, tJamak } = useBahasa();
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

  const providerStatus: 'healthy' | 'degraded' | 'unhealthy' | 'disabled' | 'neutral' =
    !p.enabled
      ? 'disabled'
      : p.last_health_status === 'healthy'
      ? 'healthy'
      : p.last_health_status === 'degraded'
      ? 'degraded'
      : p.last_health_status === 'unhealthy'
      ? 'unhealthy'
      : 'neutral';

  const cleanBaseUrl = p.base_url.replace(/^https?:\/\//, '');

  return (
    // B-1631 (arahan Arpay): setiap kartu provider adalah box samar
    // sendiri (bg-surface-1/40 + border/60) — per provider, bukan
    // satu box bersama untuk daftar.
    <div className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 flex flex-col gap-3" data-testid={`provider-card-${p.name}`}>
      {/* Baris identitas: ikon, nama, status.
          B-1673: flex-wrap + min-w nama — di ponsel grup status
          (sakelar + titik status berlatensi) membungkus ke baris
          sendiri alih-alih menekan nama hingga 68px ("penyedi..."). */}
      <div className="flex items-center gap-3 min-w-0 flex-wrap">
        <button
          type="button"
          onClick={() => onOpenDrawer(p, 'settings')}
          aria-label={t('penyedia.bukaPengaturanAria', { nama: p.display_name || p.name })}
          title={
            isCustom
              ? t('penyedia.ikonKustomTitle')
              : t('penyedia.ikonTitle')
          }
          className="relative w-11 h-11 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer bg-bg-surface-2/70 border border-border text-text-primary hover:border-border-hover"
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

        <div className="flex-1 min-w-[140px]">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-text-primary text-sm sm:text-base truncate" title={p.display_name || p.name}>
              {p.display_name || p.name}
            </h3>
            {isCustom && (
              <span className="px-1.5 py-0.5 text-[11px] font-mono rounded bg-bg-surface-2 text-text-secondary border border-border flex-shrink-0">
                {t('penyedia.kustom')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-text-muted font-mono">
            {/* Polesan P-09: subteks kind disembunyikan hanya saat ia
                menduplikasi badge "Kustom" ('custom'/'manual'); kind
                sah lain pada provider kustom tetap tampil. Peluru
                pemisah mengikuti tampilnya span kind. */}
            {!(isCustom && (p.kind === 'custom' || p.kind === 'manual')) && (
              <span className="truncate">{p.kind}</span>
            )}
            {/* B-1673: latensi TIDAK lagi tampil di sini — dulu
                tampil dua kali per kartu (di samping kind dan di
                StatusDot); satu-satunya pembawa latensi kini
                StatusDot di grup kanan. */}
          </div>
        </div>

        <div className="flex items-center gap-3 flex-shrink-0 ml-auto">
          {/* Disposisi Neon ronde 1 PR #81 (temuan 2 + UI 1): area
              sentuh sakelar 44px di ponsel HARUS hidup pada tombolnya
              sendiri — pembungkus <span> pasif sebelumnya hanya menambah
              ruang layout kosong (elementFromPoint jatuh ke <span>).
              Pseudo-element before: memperluas hit-area tombol 8px ke
              atas/bawah di ponsel (28px → 44px) dan mati di desktop
              (sm:before:hidden); visual sakelar 28px tidak berubah. */}
          {/* Disposisi Neon ronde 2 PR #81: token statis Tailwind
              HARUS utuh di sumber. Interpolasi template literal yang
              menempel pada sm:before:hidden membuat pemindai Tailwind
              membaca satu token panjang, sehingga aturan sm-before-hidden
              tidak pernah dibangkitkan ke bundle produksi dan ::before
              tetap hidup di desktop (terukur Neon 1440px: ::before
              46x44px aktif). cn() memisahkan token statis dari kelas
              kondisional. */}
          <Toggle
            checked={p.enabled}
            disabled={isToggling}
            onToggle={() => void onToggle(p)}
            title={p.enabled ? t('penyedia.nonaktifkanPenyedia') : t('penyedia.aktifkanPenyedia')}
            ariaLabel={
              p.enabled
                ? t('penyedia.nonaktifkanPenyediaAria', { nama: p.display_name || p.name })
                : t('penyedia.aktifkanPenyediaAria', { nama: p.display_name || p.name })
            }
            className={cn(
              "before:content-[''] before:absolute before:-inset-y-2 before:inset-x-0 sm:before:hidden",
              isToggling && 'cursor-wait'
            )}
          />
          {/* B-1505/B-1841: gerbang kejujuran latensi — backend kini
              menulis LatencyMS: nil bila probe tidak pernah berjalan
              (adapter gagal disiapkan), jadi 0 adalah latensi TERUKUR
              dan diteruskan ke StatusDot sebagai "0ms"; hanya null
              (belum terukur) yang ditahan. */}
          <StatusDot
            status={providerStatus}
            latencyMs={p.last_latency_ms != null ? p.last_latency_ms : undefined}
          />
        </div>
      </div>

      {/* Baris meta & aksi: base URL, egress, ringkasan kredensial, tombol */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-mono text-text-secondary min-w-0">
          <span className="truncate" title={p.base_url}>
            {cleanBaseUrl}
          </span>
          <Tooltip content={t('penyedia.salinUrlDasar')} position="top">
            <button
              type="button"
              onClick={() => void onCopyBaseUrl(p.base_url)}
              aria-label={t('penyedia.salinUrlDasarAria', { nama: p.display_name || p.name })}
              className="p-1.5 rounded-nav text-text-muted hover:text-white hover:bg-bg-surface-2 transition-colors flex-shrink-0 cursor-pointer min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
        </span>

        <span className="text-text-muted font-mono">
          {egressPool ? egressPool.name : t('penyedia.langsungTanpaProksi')}
        </span>

        {pool.memuat ? (
          // B-377: ringkasan belum tiba — keadaan memuat yang
          // netral, sebelum cabang gagal-muat maupun kosong.
          <span className="inline-flex items-center gap-2 text-text-muted" role="status">
            <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="font-medium">{t('penyedia.memuatRingkasan')}</span>
          </span>
        ) : pool.gagalMuat ? (
          // Ringkasan gagal dibaca: tampilkan kegagalannya secara jujur.
          // Mengklaim "Belum ada kredensial" di sini menyesatkan operator
          // (audit3 B-075) — kredensial bisa saja ada, hanya tak terbaca.
          <span className="inline-flex items-center gap-2 text-amber-300/90" role="status">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="font-medium">{t('penyedia.ringkasanGagal')}</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-2 text-text-secondary">
            <Users className="w-3.5 h-3.5 text-text-muted shrink-0" aria-hidden="true" />
            <span className="font-medium">
              {totalAccounts === 0
                ? t('penyedia.belumAdaKredensial')
                : tJamak('penyedia.kredensialAktifSatu', 'penyedia.kredensialAktifLain', activeAccounts, {
                    // B-1084: satu label strategi priority — "Prioritas",
                    // sama dengan LABEL_STRATEGI.priority.label.
                    strategi:
                      p.credential_strategy === 'priority'
                        ? t('penyedia.strategiPrioritas')
                        : t('penyedia.strategiRoundRobin'),
                  })}
            </span>
            {totalAccounts === 0 ? (
              <button
                type="button"
                onClick={() => onQuickAddAccount(p)}
                aria-label={t('penyedia.tambahKunciAria', { nama: p.display_name || p.name })}
                className="text-[11px] text-accent-text hover:underline shrink-0 font-medium cursor-pointer min-h-[44px] sm:min-h-[32px] flex items-center"
              >
                {t('penyedia.tambahKunci')}
              </button>
            ) : (
              <span className="text-[11px] text-text-muted font-mono flex items-center gap-1 shrink-0">
                <Shield className="w-3 h-3 text-emerald-400/80" aria-hidden="true" />
                AES-GCM
              </span>
            )}
          </span>
        )}

        <span className="flex items-center gap-2 ml-auto">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void onProbe(p)}
            isLoading={isProbing}
            icon={<FlaskConical className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />}
            className="min-h-[44px] sm:min-h-[36px] text-xs"
            aria-label={t('penyedia.ujiLatensiAria', { nama: p.display_name || p.name })}
          >
            {t('penyedia.ujiLatensi')}
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={() => onOpenDrawer(p, 'models')}
            icon={<ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />}
            className="min-h-[44px] sm:min-h-[36px] text-xs font-semibold"
            aria-label={t('penyedia.kelolaAkunAria', { nama: p.display_name || p.name })}
          >
            {t('penyedia.kelolaAkun')}
          </Button>
        </span>
      </div>
    </div>
  );
};
