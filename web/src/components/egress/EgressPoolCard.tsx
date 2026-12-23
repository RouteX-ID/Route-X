import React from 'react';
import { Network, Play, Edit2, Trash2 } from 'lucide-react';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { labelStatusEgress } from '../../lib/labelStatus';
import type { EgressPool } from '../../types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface EgressPoolCardProps {
  pool: EgressPool;
  isTesting: boolean;
  onTestProbe: (id: string) => void;
  onEdit: (pool: EgressPool) => void;
  onDelete: (id: string, name: string) => void;
  // B-691 (Fase 35): sumber utama halaman (daftar pool) sedang
  // basi — baris ini adalah data terakhir, jadi aksi tulisnya
  // (Edit yang membangun payload dari pool basi, dan Hapus)
  // dinonaktifkan. Uji Ping tidak termasuk: ia probe baca yang
  // memicu muat ulang penyegar.
  aksiTerkunci?: boolean;
  // B-1072 (Putaran #20 K-02): pool ini sedang dihapus
  // (konfirmasi/DELETE berjalan) — tombol Hapus nonaktif selama
  // pending, mengikuti pola isTesting di baris yang sama.
  isDeleting?: boolean;
  // Ronde 7 temuan 3: simpan edit pool ini berjalan —
  // tombol Ubah nonaktif (snapshot pra-mutasi).
  isSaving?: boolean;
  // Review Blacksmith PR h-black01#1 ronde 5 temuan 8:
  // DELETE pool ini sukses tetapi GET konfirmasi belum
  // berhasil — kartu lama masih tampil, Uji Ping-nya
  // terkunci sampai bacaan konfirmasi diterapkan.
  probeTerkunci?: boolean;
}

// W3-04: dulu kartu grid — kini BARIS polos dalam daftar divide-y
// halaman Egress (pola baris Providers): nama pool, kind/region
// mono, titik status + teks, latensi, aksi Uji/Edit/Hapus sebaris.
// Nama komponen dipertahankan agar pemanggil & spec tidak berubah.
export const EgressPoolCard: React.FC<EgressPoolCardProps> = ({
  pool,
  isTesting,
  onTestProbe,
  onEdit,
  onDelete,
  aksiTerkunci = false,
  isDeleting = false,
  isSaving = false,
  probeTerkunci = false,
}) => {
  const { t } = useBahasa();
  return (
    // Audit UI/UX Des 2026: satu panel samar per entitas (Calm Console)
    // — dulu baris polos berpemisah garis; padding panel 12/20px.
    <div className="bg-bg-surface-1/40 border border-border/60 rounded-xl flex flex-wrap items-center gap-x-4 gap-y-2 p-3 sm:p-5">
      {/* Q-06 (sisa P-12): blok nama TIDAK lagi flex-1 — ruang
          kosong baris kini jatuh ke grup status+URL (flex-1) agar
          URL memakai ruang sisa sebelum terpotong. Blok nama tetap
          basis-56 + min-w-0 dan bisa menyusut, jadi nama panjang
          tetap truncate di dalam bloknya. */}
      <div className="flex items-center gap-3 min-w-0 basis-56">
        <div className="w-9 h-9 rounded-md flex items-center justify-center border border-border bg-bg-surface-2 text-text-secondary shrink-0">
          <Network className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <h3
            className="text-sm font-bold text-text-primary truncate"
            title={pool.name || t('egress.tanpaNama')}
          >
            {pool.name || t('egress.tanpaNama')}
          </h3>
          <span className="text-label text-text-muted font-mono uppercase">
            {/* Audit tahap 3: region kosong belum terukur — bukan
                karangan 'Global'. */}
            {(pool.kind || t('egress.proksiJenis'))} • {pool.region || '—'}
          </span>
          {pool.description ? (
            // Audit UI/UX Des 2026: deskripsi boleh 2 baris — dulu
            // terpotong ("Squid kantor (lokal, ...") padahal ruang ada.
            <p className="text-label text-text-secondary line-clamp-2 break-words" title={pool.description}>
              {pool.description}
            </p>
          ) : null}
        </div>
        {/* Refaktor UI/UX Des 2026: sakelar konfigurasi (enabled) kini
            lencana NETRAL — dulu hijau "Aktif" bersanding merah "Tidak
            Terhubung" sehingga kartu terbaca bertentangan. Warna kini
            hanya milik kesehatan koneksi (grup status di kanan). */}
        <Badge variant="neutral">
          {labelStatusEgress(pool.enabled ? 'active' : 'disabled')}
        </Badge>
      </div>

      {/* U-01 (Polesan #6): di bawah sm grup ini melepas flex-1
          (max-sm:flex-none) dan selebar baris penuh
          (max-sm:w-full) sehingga membungkus ke barisnya sendiri
          di dalam baris kartu yang flex-wrap — status koneksi
          tidak lagi terdorong keluar kanvas oleh blok nama
          basis-56 (tepi kanan status 432 pada viewport 390).
          Di sm ke atas flex-1 utuh: geometri Q-06 tidak berubah. */}
      <div className="flex items-center gap-4 text-label font-mono flex-1 min-w-0 max-sm:flex-none max-sm:w-full">
        {pool.last_health_status === 'healthy' ? (
          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-400 select-none shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
            {/* B-651/B-1841: angka latensi hanya tampil bila sungguh
                terukur — backend egress sudah menulis nil bila tidak
                terukur, dan backend provider kini sama (health.go:
                LatencyMS nil saat adapter gagal disiapkan), jadi 0
                adalah latensi terukur dan tampil "(0 ms)". */}
            <span>
              {pool.last_latency_ms != null
                ? t('egress.terhubungLatensi', { latensi: pool.last_latency_ms })
                : t('egress.terhubung')}
            </span>
          </span>
        ) : pool.last_health_status === 'unhealthy' ? (
          <span className="inline-flex items-center gap-1.5 font-medium text-rose-400 select-none shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
            <span>{t('egress.tidakTerhubung')}</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-text-muted select-none shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-text-muted shrink-0" />
            <span>{t('egress.belumDiuji')}</span>
          </span>
        )}
        {/* Refaktor UI/UX Des 2026: URL proksi bertopeng adalah data,
            bukan aksi — teks redup, bukan aksen tautan. */}
        <span className="text-text-muted truncate flex-1 min-w-0" title={pool.masked_hint || undefined}>
          {/* Audit tahap 3: masked_hint kosong belum terukur —
              bukan klaim 'terenkripsi' karangan. */}
          {pool.masked_hint || '—'}
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0 ml-auto">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onTestProbe(pool.id)}
          disabled={isDeleting || probeTerkunci}
          isLoading={isTesting}
          icon={<Play className="w-3.5 h-3.5" />}
          className="text-xs"
        >
          {t('egress.ujiPing')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onEdit(pool)}
          disabled={aksiTerkunci || isDeleting || isSaving}
          icon={<Edit2 className="w-3.5 h-3.5" />}
          className="text-xs"
        >
          {t('egress.ubah')}
        </Button>
        <Button
          variant="danger"
          size="sm"
          onClick={() => onDelete(pool.id, pool.name)}
          disabled={aksiTerkunci || isDeleting || isSaving}
          isLoading={isDeleting}
          icon={<Trash2 className="w-3.5 h-3.5" />}
          className="text-xs"
        >
          {t('egress.hapus')}
        </Button>
      </div>
    </div>
  );
};
