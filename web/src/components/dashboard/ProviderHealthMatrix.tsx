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
export const ProviderHealthMatrix: React.FC<ProviderHealthMatrixProps> = ({
  providers,
  onNavigate,
  providersTerukur = false,
  memuat = false,
}) => {
  const { t } = useBahasa();
  return (
    <div className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
      <div className="flex items-center justify-between gap-3 mb-1">
        <h3 className="text-sm font-medium text-text-primary tracking-tight truncate" title={t('dasbor.judulKesehatanPenyedia')}>
          {t('dasbor.judulKesehatanPenyedia')}
        </h3>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onNavigate('/upstreams/providers')}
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
              onClick={() => onNavigate('/upstreams/providers')}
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
        <div className="divide-y divide-border/60">
          {providers.map((p) => {
            // FE-14 (issue #49): penyedia nonaktif selalu
            // 'disabled' walau riwayat kesehatannya 'healthy', dan
            // penyedia aktif yang belum pernah diuji
            // (last_health_status kosong/belum-dikenal) bersifat netral
            // 'Belum Diuji' — bukan 'unhealthy'/'Terganggu'.
            const statusKey = !p.enabled
              ? 'disabled'
              : p.last_health_status === 'healthy'
              ? 'healthy'
              : p.last_health_status === 'degraded'
              ? 'degraded'
              : p.last_health_status === 'unhealthy'
              ? 'unhealthy'
              : 'neutral';

            const protocolLabel = getProtocolBadge(p.kind);

            return (
              <div key={p.id} className="py-3 flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-md bg-bg-surface-2/60 border border-border/60 flex items-center justify-center text-text-primary shrink-0">
                  <ProviderBrandIcon
                    providerIdOrKind={p.kind}
                    name={p.name}
                    className="w-4 h-4"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="text-sm font-medium text-text-primary truncate">
                    {p.display_name || p.name}
                  </h4>
                  {/* B-1673: tanpa `capitalize` — kelas itu merusak
                      satuan & merek ("openai · 135 ms" menjadi
                      "Openai · 135 Ms"); kind adalah pengenal mono
                      yang tampil apa adanya. */}
                  <p className="text-[11px] text-text-secondary font-mono truncate mt-0.5">
                    {p.kind}
                    {/* B-1841: gerbang Ronde 1 Neon PR #72 dicabut —
                        backend kini menulis LatencyMS: nil saat probe
                        gagal menyiapkan adapter (health.go), jadi 0
                        adalah latensi TERUKUR dan tampil "· 0 ms";
                        hanya null (belum terukur) yang tanpa akhiran. */}
                    {p.last_latency_ms != null ? ` · ${p.last_latency_ms} ms` : ''}
                  </p>
                </div>
                <span className="hidden md:inline text-[11px] font-mono text-text-muted truncate">
                  {protocolLabel} · P{p.priority} · W{p.weight} ·{' '}
                  {p.timeout_ms ? t('dasbor.timeoutDetik', { detik: formatDesimal(p.timeout_ms / 1000, p.timeout_ms % 1000 === 0 ? 0 : 1) }) : t('dasbor.timeoutBawaan')}
                </span>
                {/* B-955: label dari helper lokalisasi atas statusKey
                    yang sudah diturunkan di atas — nilai API mentah
                    (healthy/unknown/disabled) tidak lagi tampil. */}
                <StatusDot status={statusKey} label={statusKey === 'neutral' ? t('umum.statusBelumDiuji') : labelKesehatan(statusKey)} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
