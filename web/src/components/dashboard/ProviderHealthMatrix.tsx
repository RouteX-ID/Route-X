import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Button } from '../common/Button';
import { StatusDot } from '../common/StatusDot';
import { Skeleton } from '../common/Skeleton';
import { ProviderBrandIcon } from '../providers/ProviderIcons';
import { labelKesehatan } from '../../lib/labelStatus';
import { formatDesimal } from '../../lib/formatToken';
import type { Provider } from '../../types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { t as terjemah } from '../../lib/bahasa/inti';
import { RUTE } from '../../lib/navigasi';
import {
  statusKesehatanEfektif,
  usePenandaKesehatanBelumTerverifikasi,
  usePengukuranKesehatan,
  latensiKesehatanEfektif,
} from '../../lib/kesehatanPenyedia';

export interface ProviderHealthMatrixProps {
  providers: Provider[];
  onNavigate: (path: string) => void;
  // B-375: gerbang kejujuran yang sama dengan DashboardHero
  // (B-346). providersTerukur menandai daftar provider PERNAH tiba
  // dari sumbernya; selama belum terukur, keadaan kosong TIDAK
  // boleh diklaim definitif ("belum ada provider") karena ia juga
  // adalah keadaan muatan pertama yang gagal total. memuat
  // membedakan "sedang dimuat" dari "gagal dimuat".
  providersTerukur?: boolean;
  memuat?: boolean;
  // Butir 10: refetch latar berpenanda sibuk ringan.
  menyegarkan?: boolean;
}

const getProtocolBadge = (kind: string): string => {
  const k = kind.toLowerCase();
  switch (k) {
    case 'openai':
      return 'OpenAI REST';
    case 'anthropic':
      return 'Anthropic Messages';
    case 'gemini':
    case 'google':
      return 'Google Gemini';
    case 'ollama':
      return 'Ollama Local RPC';
    case 'groq':
      return 'Groq LPU Engine';
    case 'deepseek':
      return 'DeepSeek V3 / R1';
    case 'azure':
      return 'Azure OpenAI';
    case 'mistral':
      return 'Mistral AI';
    case 'cohere':
      return 'Cohere Command';
    default:
      return terjemah('dasbor.protokolLain', { jenis: k.toUpperCase() });
  }
};

// Fase 4 (Calm Console): matriks kartu provider menjadi daftar baris
// polos berpemisah garis tipis — satu titik status per baris (StatusDot),
// meta protokol/prioritas sebagai teks senyap di kanan.
// Refaktor UI/UX Des 2026: baris dipadatkan (satu baris di desktop,
// ubin ikon berbingkai dibuang), singkatan samar "P50 · W50" diganti
// label terbaca "Prioritas 50 · Bobot 50 · Batas waktu 15 dtk"; tautan
// ke Kesehatan Sistem (pemutus sirkuit per penyedia) ada di baris
// status Dasbor, bukan diulang di sini.
export const ProviderHealthMatrix: React.FC<ProviderHealthMatrixProps> = ({
  providers,
  onNavigate,
  providersTerukur = false,
  memuat = false,
  menyegarkan = false,
}) => {
  const { t } = useBahasa();
  const penandaKesehatan = usePenandaKesehatanBelumTerverifikasi();
  const pengukuranKesehatan = usePengukuranKesehatan();
  return (
    // Tinjauan CodeRabbit PR #281: tanpa redaman opacity-60 saat
    // menyegarkan (kontras text-text-muted jatuh ke ±2,93:1); keadaan
    // sibuk = aria-busy + spinner tombol Segarkan hero (pola B-1064).
    <div aria-busy={menyegarkan && providers.length > 0} className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
      <div className="flex items-center justify-between gap-3 mb-1">
        {/* Refaktor UI/UX Des 2026: judul membungkus di bawah 480px
            (dulu "Status Kesehatan Penyedia…" terpotong di 320px). */}
        <h3 className="min-w-0 text-sm font-medium text-text-primary tracking-tight min-[480px]:truncate" title={t('dasbor.judulKesehatanPenyedia')}>
          {t('dasbor.judulKesehatanPenyedia')}
        </h3>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onNavigate(RUTE.penyedia)}
          aria-label={t('dasbor.bukaKelolaPenyedia')}
          className="text-xs text-text-secondary hover:text-white"
        >
          {t('dasbor.kelola')}
        </Button>
      </div>

      {providers.length === 0 ? (
        providersTerukur ? (
          <div className="py-8 text-center text-xs text-text-muted space-y-2">
            <p>{t('dasbor.belumAdaPenyedia')}</p>
            <button
              type="button"
              onClick={() => onNavigate(RUTE.penyedia)}
              className="text-text-secondary hover:text-white hover:underline font-medium cursor-pointer inline-flex items-center gap-1 min-h-[44px] px-1"
            >
              <span>{t('dasbor.tambahPenyedia')}</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          // B-375: belum terukur — teks netral tanpa klaim definitif
          // dan tanpa CTA, sejajar gerbang hero (B-346).
          // R-06 (Polesan #3): saat memuat, teks didampingi kerangka
          // pulse baris provider — bahasa memuat yang sama dengan
          // panel Dasbor lain dan Observabilitas/Permintaan.
          <div className="py-8 text-center text-xs text-text-muted">
            {memuat && (
              <div className="space-y-3 animate-pulse mb-5" aria-hidden="true">
                {[0, 1].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Skeleton className="w-8 h-8 rounded-md shrink-0" />
                    <Skeleton className="h-3 flex-1" />
                    <Skeleton className="h-3 w-14 shrink-0" />
                  </div>
                ))}
              </div>
            )}
            <p>{memuat ? t('dasbor.memuatStatusPenyedia') : t('dasbor.statusPenyediaTidakDiketahui')}</p>
          </div>
        )
      ) : (
        <ul className="divide-y divide-border/60">
          {providers.map((p) => {
            // FE-14 (issue #49): penyedia nonaktif selalu
            // 'disabled' walau riwayat kesehatannya 'healthy', dan
            // penyedia aktif yang belum pernah diuji
            // (last_health_status kosong/belum-dikenal) bersifat netral
            // 'Belum Diuji' — bukan 'unhealthy'/'Terganggu'.
            // Ronde 13 temuan 5 (sapuan): status efektif
            // sama dengan kartu Penyedia.
            const statusEfektif = statusKesehatanEfektif(p, penandaKesehatan, pengukuranKesehatan);
            const statusKey =
              statusEfektif === 'healthy' ||
              statusEfektif === 'degraded' ||
              statusEfektif === 'unhealthy' ||
              statusEfektif === 'disabled'
                ? statusEfektif
                : 'neutral';

            const protocolLabel = getProtocolBadge(p.kind);

            return (
              <li key={p.id} className="py-2 sm:py-1.5 min-h-[44px] sm:pointer-fine:min-h-[34px] flex items-center gap-3 min-w-0">
                <span className="w-5 h-5 flex items-center justify-center text-text-secondary shrink-0" aria-hidden="true">
                  <ProviderBrandIcon
                    providerIdOrKind={p.kind}
                    name={p.name}
                    className="w-4 h-4"
                  />
                </span>
                <div className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3">
                  <h4 className="text-sm font-medium text-text-primary truncate">
                    {p.display_name || p.name}
                  </h4>
                  {/* B-1673: tanpa `capitalize` — kelas itu merusak
                      satuan & merek ("openai · 135 ms" menjadi
                      "Openai · 135 Ms"); kind adalah pengenal mono
                      yang tampil apa adanya. */}
                  {/* Refaktor UI/UX Des 2026 (kejujuran angka): di ponsel
                      baris ini membungkus — truncate dulu memotong angka
                      latensinya ("openai_compatible · 124…"). */}
                  <p className="text-label text-text-secondary font-mono break-words sm:truncate mt-0.5 sm:mt-0">
                    {p.kind}
                    {/* B-1841: gerbang Ronde 1 Neon PR #72 dicabut —
                        backend kini menulis LatencyMS: nil saat probe
                        gagal menyiapkan adapter (health.go), jadi 0
                        adalah latensi TERUKUR dan tampil "· 0 ms";
                        hanya null (belum terukur) yang tanpa akhiran. */}
                    {/* Audit UI/UX Des 2026 (kejujuran angka): durasi probe
                        yang GAGAL adalah waktu-sampai-gagal, bukan latensi
                        layanan — "Terganggu · 0 ms" terbaca sebagai penyedia
                        super cepat. Latensi hanya tampil bila probe terakhir
                        mendapat jawaban (sehat/terdegradasi). */}
                    {latensiKesehatanEfektif(p, pengukuranKesehatan) != null && (statusKey === 'healthy' || statusKey === 'degraded')
                      ? ` · ${latensiKesehatanEfektif(p, pengukuranKesehatan)} ms`
                      : ''}
                  </p>
                </div>
                <span className="hidden lg:inline text-label text-text-muted truncate">
                  {protocolLabel} · {t('dasbor.prioritasBobot', { prioritas: p.priority, bobot: p.weight })} ·{' '}
                  {p.timeout_ms ? t('dasbor.timeoutDetik', { detik: formatDesimal(p.timeout_ms / 1000, p.timeout_ms % 1000 === 0 ? 0 : 1) }) : t('dasbor.timeoutBawaan')}
                </span>
                {/* B-955: label dari helper lokalisasi atas statusKey
                    yang sudah diturunkan di atas — nilai API mentah
                    (healthy/unknown/disabled) tidak lagi tampil. */}
                <StatusDot status={statusKey} ping={false} label={statusKey === 'neutral' ? t('umum.statusBelumDiuji') : labelKesehatan(statusKey)} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
