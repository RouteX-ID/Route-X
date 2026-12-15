import type { Budget, RateLimit, APIKey, Model } from '../../types';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

export type BudgetTab = 'budgets' | 'limits';

export interface ScopeDisplayInfo {
  label: string;
  isRaw: boolean;
}

export interface BudgetFormData {
  name: string;
  scope: string;
  scope_id: string;
  period: string;
  max_spend_usd: string;
  alert_threshold: number;
  action: string;
}

export interface RateLimitFormData {
  scope: string;
  scope_id: string;
  requests_per_minute: number;
  tokens_per_minute: number;
  requests_per_second: number;
}

export interface BudgetCardProps {
  budget: Budget;
  scopeDisplay: ScopeDisplayInfo;
  onToggle: (budget: Budget) => void | Promise<void>;
  onReset: (id: string) => void | Promise<void>;
  onDelete: (id: string) => void | Promise<void>;
  // B-691 (Fase 35): sumber utama halaman (daftar anggaran)
  // sedang basi — kartu ini data terakhir, jadi toggle-nya
  // dinonaktifkan.
  toggleTerkunci?: boolean;
  // B-984: anggaran ini sedang ditoggle (PUT berjalan) — tombol
  // toggle nonaktif selama pending, mengikuti pola isToggling
  // ProviderCard.
  isToggling?: boolean;
  // B-713 (Fase 36): aksi destruktif kartu (Reset + Hapus)
  // ikut terkunci saat anggaran basi — Fase 35 hanya
  // membekukan toggle, jadi reset/hapus tetap menembak dari
  // kartu yang penandanya sendiri menyatakan data terakhir.
  aksiTerkunci?: boolean;
  // B-1072 (Putaran #20 K-02): anggaran ini sedang dihapus
  // (konfirmasi/DELETE berjalan) — tombol Hapus nonaktif selama
  // pending, mengikuti pola isToggling di kartu yang sama.
  isDeleting?: boolean;
  // B-1090 (Putaran #21 K-01): anggaran ini sedang direset
  // (konfirmasi/reset berjalan) — tombol Reset nonaktif selama
  // pending, mengikuti pola isDeleting di kartu yang sama.
  isResetting?: boolean;
}

export interface RateLimitCardProps {
  limit: RateLimit;
  scopeDisplay: ScopeDisplayInfo;
  onDelete: (id: string) => void | Promise<void>;
  // B-713 (Fase 36): Hapus terkunci saat daftar limits basi
  // (keadaan basi per sumber untuk limits — sebelumnya tidak
  // ada sama sekali di halaman ini).
  hapusTerkunci?: boolean;
  // B-1072 (Putaran #20 K-02): aturan ini sedang dihapus
  // (konfirmasi/DELETE berjalan) — tombol Hapus nonaktif selama
  // pending.
  isDeleting?: boolean;
}

// B-948: deskriptor galat validasi induk — onSubmit mengembalikannya
// (atau null bila lolos) agar drawer menampilkan pesan yang sama
// sebagai galat inline terasosiasi ke field pemiliknya (pola B-812).
// Toast induk tetap terpicu persis seperti sebelumnya. Deskriptor
// membawa KUNCI kamus, bukan teks terjemahan, agar galat inline
// ikut saklar bahasa (Blacksmith ronde 2 PR #170 temuan 2).
interface GalatBudgetForm {
  field: 'nama' | 'batas' | 'ambang' | 'target';
  kunci: KunciBahasa;
}

interface GalatRateLimitForm {
  field: 'batas' | 'target';
  kunci: KunciBahasa;
}

export interface CreateBudgetDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (
    formData: BudgetFormData
  ) => void | GalatBudgetForm | null | Promise<void | GalatBudgetForm | null>;
  apiKeys: APIKey[];
  models: Model[];
  initialValues?: Partial<BudgetFormData>;
  // B-683 (Fase 34): sumber sekunder gagal dimuat pada muatan
  // terakhir halaman (daftar yang diteruskan adalah data
  // terakhir atau kosong belum terukur). Drawer menampilkan
  // banner sadar-keadaan dan menggerbang Simpan PER CAKUPAN:
  // api_key ← apiKeysGagal, model ← modelsGagal; global bebas.
  apiKeysGagal?: boolean;
  modelsGagal?: boolean;
}

export interface CreateRateLimitDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (
    formData: RateLimitFormData
  ) => void | GalatRateLimitForm | null | Promise<void | GalatRateLimitForm | null>;
  apiKeys: APIKey[];
  initialValues?: Partial<RateLimitFormData>;
  // B-683 (Fase 34): sama seperti drawer anggaran — Simpan
  // tergerbang hanya untuk cakupan api_key; ip/global bebas.
  apiKeysGagal?: boolean;
}
