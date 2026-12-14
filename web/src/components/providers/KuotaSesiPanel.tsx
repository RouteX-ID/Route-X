import React, { useEffect, useState } from 'react';
import type { KuotaBucket, KuotaGrup, KuotaSesi, StatusKuotaSesi } from '../../types';
import { localeAktif } from '../../lib/bahasa/inti';

// Panel kuota per sesi OAuth (fase fitur kuota provider, MR-B).
// Komponen MURNI render: pengambilan data dilakukan CredentialsTab supaya
// panel ini mudah diuji dan tidak memicu panggilan upstream sendiri.
//
// Kejujuran tampilan (kontrak terkunci):
// - remaining_fraction null = upstream tidak memberi angka → teks
//   "Sisa tidak diketahui" TANPA bar; bukan 0% dan bukan 100%.
// - Status selain 'ok' dirender sebagai pesan keadaan, TIDAK PERNAH
//   sebagai bar kuota.
// - Angka yang ditampilkan HANYA persen sisa + waktu reset; tidak ada
//   used/total/jumlah request yang dikarang.

export interface KuotaSesiPanelProps {
  data: KuotaSesi;
}

// Warna status hanya untuk TEKS persen (kelasTeksPersen di bawah);
// isi batang selalu aksen bawaan sampel Calm Console, meniru pola
// batang anggaran APIKeyCard (track surface-2 + isi aksen).
function kelasTeksPersen(persen: number): string {
  if (persen >= 70) return 'text-emerald-400';
  if (persen >= 30) return 'text-amber-400';
  return 'text-red-400';
}

// Hitung mundur relatif reset: "dalam 2j 15m", "dalam 3 hari",
// "sudah lewat" bila waktunya lampau.
function teksRelatifReset(tanggal: Date, sekarang: number): string {
  const diffMs = tanggal.getTime() - sekarang;
  if (diffMs <= 0) return 'sudah lewat';
  const totalMenit = Math.floor(diffMs / 60000);
  const hari = Math.floor(totalMenit / (60 * 24));
  if (hari >= 1) return `dalam ${hari} hari`;
  const jam = Math.floor(totalMenit / 60);
  const menit = totalMenit % 60;
  if (jam > 0) return `dalam ${jam}j ${menit}m`;
  return `dalam ${menit}m`;
}

// Teks reset lengkap: tanggal absolut lokal id-ID (gaya formatTanggal di
// PricingDrawer: toLocaleString(localeAktif())) + hitung mundur relatif.
// reset_time kosong → "Waktu setel ulang tidak diketahui"; tak terparse →
// teks mentah server ditampilkan apa adanya.
function formatResetKuota(resetTime: string, sekarang: number = Date.now()): string {
  if (!resetTime) return 'Waktu setel ulang tidak diketahui';
  const tanggal = new Date(resetTime);
  if (Number.isNaN(tanggal.getTime())) return resetTime;
  return `Setel ulang ${tanggal.toLocaleString(localeAktif())} (${teksRelatifReset(tanggal, sekarang)})`;
}

function formatDiambilPada(diambilPada: string): string {
  if (!diambilPada) return '';
  const tanggal = new Date(diambilPada);
  if (Number.isNaN(tanggal.getTime())) return diambilPada;
  return tanggal.toLocaleString(localeAktif());
}

const BarisBucket: React.FC<{ bucket: KuotaBucket; sekarang: number }> = ({ bucket, sekarang }) => {
  const label = bucket.display_name || bucket.bucket_id;
  // fraction null TIDAK dirender sebagai bar sama sekali (lihat kepala berkas).
  const persen =
    bucket.remaining_fraction === null
      ? null
      : Math.min(100, Math.max(0, Math.round(bucket.remaining_fraction * 100)));

  return (
    // B-1064: redaman opacity-60 utuh DIHAPUS — kompositnya menjatuhkan
    // teks redup ke 2,95:1 dan teks sekunder ke 4,01:1 di atas drawer
    // (di bawah AA 4,5:1). Keadaan nonaktif sudah dikodekan lencana
    // "Nonaktif" di bawah (penanda non-warna); teks kini token PENUH:
    // sekunder 8,78:1, redup 5,82:1, primer 14,58:1 di atas bg-drawer
    // (dikunci kontras-token.spec.ts B-1064).
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-[11px]">
        <span className="text-text-secondary truncate flex items-center gap-1.5 min-w-0">
          <span className="truncate">{label}</span>
          {bucket.window && (
            <span className="text-[11px] text-text-muted font-mono shrink-0">{bucket.window}</span>
          )}
          {bucket.disabled && (
            <span className="px-1.5 py-0.5 rounded text-[11px] font-bold uppercase bg-bg-surface-2 text-text-muted border border-border shrink-0">
              Nonaktif
            </span>
          )}
        </span>
        {persen === null ? (
          <span className="font-mono text-text-muted shrink-0">Sisa tidak diketahui</span>
        ) : (
          <span className={`font-mono shrink-0 ${kelasTeksPersen(persen)}`}>Sisa {persen}%</span>
        )}
      </div>
      {persen !== null && (
        <div
          className="w-full h-[5px] bg-bg-surface-2 rounded-full overflow-hidden"
          role="progressbar"
          aria-label={`Sisa kuota ${label}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={persen}
        >
          <div
            className="h-full rounded-full transition-all duration-500 bg-accent"
            style={{ width: `${persen}%` }}
          />
        </div>
      )}
      <p className="text-[11px] text-text-muted">{formatResetKuota(bucket.reset_time, sekarang)}</p>
    </div>
  );
};

// Satu grup kuota: nama persis dari upstream + baris bucketnya.
const GrupKuota: React.FC<{ grup: KuotaGrup; sekarang: number }> = ({ grup, sekarang }) => (
  <div className="space-y-2">
    {grup.display_name ? (
      <p className="text-[11px] font-semibold text-text-primary">{grup.display_name}</p>
    ) : (
      <p className="text-[11px] font-semibold text-text-muted">Grup tanpa nama</p>
    )}
    <div className="space-y-2.5">
      {grup.buckets.map((bucket) => (
        <BarisBucket key={bucket.bucket_id} bucket={bucket} sekarang={sekarang} />
      ))}
    </div>
  </div>
);

// Kotak pesan untuk status gagal: keadaan gagal tampil sebagai pesan,
// tidak pernah menyamar sebagai bar kuota.
const PesanStatusKuota: React.FC<{ status: StatusKuotaSesi; pesan?: string }> = ({
  status,
  pesan,
}) => {
  // egress_tidak_tersedia adalah gangguan jalur (boleh amber); sisanya
  // keadaan galat akun/upstream dengan gaya error berkas tetangga.
  const kelasKotak =
    status === 'egress_tidak_tersedia'
      ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
      : 'bg-red-500/10 text-red-400 border-red-500/30';
  return (
    <div className={`p-2 rounded-lg border text-[11px] leading-relaxed ${kelasKotak}`} role="alert">
      {pesan || 'Kuota tidak dapat diambil untuk sesi ini.'}
    </div>
  );
};

export const KuotaSesiPanel: React.FC<KuotaSesiPanelProps> = ({ data }) => {
  // B-924: detak waktu kini agar hitung mundur reset tidak membeku
  // sejak render (teks relatif bergranularitas menit; detak 30 dtk
  // membatasi kebasian < 30 dtk). Dibersihkan saat unmount.
  const [sekarang, setSekarang] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setSekarang(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const kaki = (
    <p className="text-[11px] text-text-muted pt-1">
      Diambil {formatDiambilPada(data.diambil_pada)}
      {data.dari_cache ? ' · dari cache' : ''}
    </p>
  );

  if (data.status === 'tidak_ada_data') {
    return (
      <div className="space-y-1.5">
        <p className="text-[11px] text-text-muted leading-relaxed">
          {data.pesan || 'Upstream belum menyediakan data kuota untuk sesi ini.'}
        </p>
        {kaki}
      </div>
    );
  }

  if (data.status !== 'ok') {
    return (
      <div className="space-y-1.5">
        <PesanStatusKuota status={data.status} pesan={data.pesan} />
        {kaki}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {data.groups.map((grup, idxGrup) => (
        <GrupKuota key={`${grup.display_name}-${idxGrup}`} grup={grup} sekarang={sekarang} />
      ))}
      {data.groups.length === 0 && (
        <p className="text-[11px] text-text-muted">Tidak ada grup kuota pada respons ini.</p>
      )}
      {kaki}
    </div>
  );
};
