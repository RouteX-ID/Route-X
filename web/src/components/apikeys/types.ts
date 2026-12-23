import type { APIKey } from '../../types';

export interface ScopeOption {
  id: string; // unique key: `${providerId || 'none'}::${modelId}`
  modelId: string;
  modelSlug: string;
  modelDisplayName: string;
  providerId: string;
  providerName: string;
  providerDisplayName: string;
  family?: string;
  contextWindow?: number;
  capabilities?: string[];
}

export type ExpirationPreset = 'never' | '30d' | '60d' | '90d' | '1y' | 'custom';

export interface APIKeyCardProps {
  apiKey: APIKey;
  onOpenAllowed: (key: APIKey) => void;
  onRotate: (id: string) => void;
  onToggleEnabled: (key: APIKey) => void;
  onDelete: (key: APIKey) => void;
  // B-984: kunci ini sedang ditoggle (PUT berjalan) — tombol
  // Aktifkan/Nonaktifkan nonaktif selama pending, mengikuti pola
  // isToggling ProviderCard.
  isToggling?: boolean;
  // B-1050: kunci ini sedang dirotasi (konfirmasi/rotasi berjalan)
  // — tombol Rotasi nonaktif selama pending, mengikuti pola
  // isToggling di kartu yang sama.
  isRotating?: boolean;
  // B-1072 (Putaran #20 K-02): kunci ini sedang dihapus
  // (konfirmasi/DELETE berjalan) — tombol Hapus nonaktif selama
  // pending, mengikuti pola isRotating di kartu yang sama.
  isDeleting?: boolean;
  // Daftar yang tampil adalah data terakhir (muat ulang gagal): aksi
  // tulis dikunci, pola Egress/Anggaran.
  aksiTerkunci?: boolean;
  // Anggaran nyata per kunci dari entitas Budget (scope 'api_key'); absen = kunci
  // tidak punya anggaran terdaftar, batang anggaran tidak ditampilkan.
  budget?: {
    spentUsd: number;
    limitUsd: number;
    periodLabel: string;
    thresholdPct: number;
  };
  // B-558: query ['budgets'] terakhir gagal — meter yang tampil
  // berasal dari data basi dan wajib berpenanda, bukan definitif.
  budgetGagal?: boolean;
  // Konsolidasi Client (6 Des 2026): aksi Ubah lengkap (modal Ubah
  // halaman Client) — opsional agar kartu tetap dapat dipakai tanpa
  // formulir ubah; halaman gabungan selalu memasangnya.
  onUbah?: (key: APIKey) => void;
  // Konsolidasi Client (6 Des 2026): aksi Paket Penyiapan (wizard
  // halaman Client) — hanya dirender untuk kunci Aktif (B-1746).
  onPaketPenyiapan?: (key: APIKey) => void;
  // Pemakaian 24 jam terakhir kunci ini (breakdown api_key) dari
  // halaman; null = belum ada pemakaian pada jendela itu.
  pemakaian?: { requests: number; total_tokens: number } | null;
  // Sumber pemakaian berhasil termuat — false berarti baris
  // pemakaian disembunyikan (tampil kosong karena tidak termuat
  // bukan hal yang sama dengan belum ada pemakaian).
  pemakaianTermuat?: boolean;
}
