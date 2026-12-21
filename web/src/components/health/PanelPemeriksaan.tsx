import React, { useId } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  HelpCircle,
  XCircle,
  Zap,
} from 'lucide-react';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { formatWaktu } from '../../lib/formatWaktu';
import { labelKesehatan } from '../../lib/labelStatus';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { RUTE } from '../../lib/navigasi';
import type { ItemPemeriksaan, RingkasanPemeriksaan, StatusPemeriksaan } from './pemeriksaan';
import { kelasPanelKesehatan } from './kelas';

// Panel "Pemeriksaan" Kesehatan Sistem (Refaktor UI/UX Des 2026).
// Dulu: kartu "Daftar Periksa Kesehatan Gateway & Komponen Inti" di
// dasar halaman Observabilitas — baris 56px berubin ikon 32px dan chip
// kategori berbingkai, plus dua tombol tautan selebar baris di bawah
// kartu. Kini baris padat (titik status · nama · kategori · rincian ·
// lencana), satu tombol primer panel (Uji Langsung), dan tautan cache
// menempel di baris cache-nya sendiri. Tautan "pemutus sirkuit ada di
// Perutean" dibuang: panel pemutus kini tinggal di halaman yang sama.

const TITIK: Record<StatusPemeriksaan, string> = {
  healthy: 'bg-emerald-400',
  degraded: 'bg-amber-400',
  offline: 'bg-rose-400',
  unknown: 'bg-text-muted',
};

const VARIAN: Record<StatusPemeriksaan, 'success' | 'warn' | 'error' | 'neutral'> = {
  healthy: 'success',
  degraded: 'warn',
  offline: 'error',
  unknown: 'neutral',
};

export interface PanelPemeriksaanProps {
  checks: ItemPemeriksaan[];
  ringkasan: RingkasanPemeriksaan;
  sedangMenguji: boolean;
  terakhirPada: number | null;
  durasiMs: number | null;
  gagal: string | null;
  onJalankan: () => void;
  onNavigate: (path: string) => void;
}

export const PanelPemeriksaan: React.FC<PanelPemeriksaanProps> = ({
  checks,
  ringkasan,
  sedangMenguji,
  terakhirPada,
  durasiMs,
  gagal,
  onJalankan,
  onNavigate,
}) => {
  const { t, tJamak } = useBahasa();
  const idJudul = useId();

  // B-1630: ikon lencana ringkasan mengikuti statusnya — centang
  // hanya untuk keadaan lulus.
  const lencana = {
    ujiGagal: { variant: 'warn' as const, label: t('observabilitas.lencanaUjiGagal'), Ikon: XCircle },
    luring: { variant: 'error' as const, label: t('observabilitas.lencanaLuring'), Ikon: XCircle },
    terdegradasi: { variant: 'warn' as const, label: t('observabilitas.lencanaDegradasi'), Ikon: AlertTriangle },
    sehat: { variant: 'success' as const, label: t('observabilitas.lencanaSemuaOk'), Ikon: Check },
    sebagian: { variant: 'neutral' as const, label: t('kesehatan.lencanaSebagian'), Ikon: HelpCircle },
    belumDiuji: { variant: 'neutral' as const, label: t('observabilitas.lencanaBelumDiuji'), Ikon: HelpCircle },
  }[ringkasan];
  const IkonLencana = lencana.Ikon;

  return (
    <section aria-labelledby={idJudul} className={kelasPanelKesehatan}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id={idJudul} className="text-sm font-medium text-text-primary tracking-tight">
            {t('kesehatan.pemeriksaanJudul')}
          </h2>
          {/* B-637: stempel jam lama TIDAK disajikan sebagai keadaan
              kini sesudah uji ulang gagal — diganti penanda gagal. */}
          <p className="mt-0.5 text-label text-text-muted font-mono tabular-nums">
            {gagal
              ? t('observabilitas.ujiTerakhirGagal')
              : terakhirPada !== null
                ? t('observabilitas.ujiTerakhir', { waktu: formatWaktu(new Date(terakhirPada)), durasi: durasiMs ?? 0 })
                : t('kesehatan.pemeriksaanDeskripsi')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Badge variant={lencana.variant}>
            <span className="flex items-center gap-1">
              <IkonLencana className="w-3 h-3" aria-hidden="true" />
              <span>{lencana.label}</span>
            </span>
          </Badge>
          {/* Satu-satunya tombol primer halaman: uji penuh lima
              komponen. "Uji Latensi" di kepala halaman sengaja
              sekunder (B-1662/B-1817). */}
          <Button
            variant="primary"
            size="sm"
            onClick={onJalankan}
            isLoading={sedangMenguji}
            icon={<Zap className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            {sedangMenguji ? t('observabilitas.mengujiGateway') : t('observabilitas.ujiLangsungGateway')}
          </Button>
        </div>
      </div>

      {/* B-637: penanda basi PERSISTEN sampai uji berikutnya berhasil
          — kegagalan uji ulang tidak boleh hanya tampil sebagai toast
          sesaat. Satu baris status berwarna, bukan kotak di dalam
          panel. */}
      {gagal && (
        <p role="status" className="mt-3 flex items-start gap-2 text-xs text-amber-300">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden="true" />
          <span>{t('observabilitas.penandaUjiGagal', { pesan: gagal })}</span>
        </p>
      )}

      <ul className="mt-3 divide-y divide-border/60 border-t border-border/60">
        {checks.map((check) => {
          const detail = check.detailsJamak
            ? tJamak(check.detailsJamak.satu, check.detailsJamak.lain, check.detailsJamak.jumlah)
            : t(check.detailsKunci, check.detailsNilai);
          return (
            <li
              key={check.id}
              data-testid={`pemeriksaan-${check.id}`}
              className="flex items-start sm:items-center gap-3 py-2.5 sm:py-1.5 min-h-[44px] sm:min-h-[34px]"
            >
              <span
                className={`mt-1.5 sm:mt-0 w-1.5 h-1.5 rounded-full shrink-0 ${TITIK[check.status]}`}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center gap-x-4 gap-y-0.5">
                <div className="min-w-0 sm:w-72 sm:shrink-0 flex items-baseline gap-2">
                  {/* Ponsel: nama membungkus (dulu terpotong di 320px). */}
                  <span className="text-xs font-medium text-text-primary break-words sm:truncate">{t(check.nameKunci)}</span>
                  {/* Kategori hanya sm+: di ponsel nama pemeriksaan butuh
                      seluruh lebar baris (dulu keduanya terpotong). */}
                  <span className="hidden sm:inline text-label text-text-muted truncate">{t(check.categoryKunci)}</span>
                </div>
                <p className="min-w-0 text-label text-text-secondary sm:truncate" title={detail}>
                  {detail}
                </p>
              </div>
              {/* Ponsel: lencana di atas, tautan cache di bawahnya —
                  kolom teks tidak lagi terjepit oleh tiga kontrol
                  sebaris (Refaktor UI/UX Des 2026). */}
              <div className="flex flex-col-reverse items-end sm:flex-row sm:items-center gap-1 sm:gap-2 shrink-0">
                {/* Kontrol cache respons tinggal di Pengaturan; tautan
                    menempel di baris cache dan membuka tab Cache
                    langsung (Pengaturan menghormati ?tab=). Lewat
                    App.navigate agar penjaga navigasi berlaku
                    (B-1208/L-06). */}
                {check.id === 'response-cache' && (
                  <button
                    type="button"
                    onClick={() => onNavigate(`${RUTE.pengaturan}?tab=cache`)}
                    className="inline-flex items-center gap-1 min-h-[44px] sm:pointer-fine:min-h-[26px] px-1.5 rounded text-label text-text-secondary hover:text-text-primary hover:underline cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                  >
                    {t('kesehatan.aturCache')}
                    <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                  </button>
                )}
                {check.latencyMs !== undefined && (
                  <span className="font-mono text-label text-text-muted tabular-nums">
                    ~{check.latencyMs} ms
                  </span>
                )}
                <Badge variant={VARIAN[check.status]}>{labelKesehatan(check.status).toUpperCase()}</Badge>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
