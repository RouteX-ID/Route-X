import type { DomainConfig, BackupStatusResponse, ResetDataScope } from '../../types';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

export type SettingsTab = 'domain' | 'cache' | 'backup' | 'advanced' | 'bahasa';

export type SSLProviderMode = 'letsencrypt' | 'cloudflare';

// B-1630: DTO status domain dapat membawa mode "installer" — itu
// penanda SUMBER status (domain berasal dari PUBLIC_URL/DOMAIN
// installer, B-116 butir 8), BUKAN metode SSL yang pernah disimpan.
// Veld "Metode Penyedia SSL" hanya mengenal dua nilai sah; nilai
// sumber apa pun dipetakan ke bawaan veld di lapisan muat dan di
// pembanding kotor, agar penanda sumber tidak bocor menjadi nilai
// veld (dan memicu peringatan nilai-di-luar-opsi pada Select).
// Kontrak API tidak berubah: DTO tetap membawa penanda sumbernya.
export const modeSSLFormDariDTO = (mode: string | undefined | null): SSLProviderMode =>
  mode === 'cloudflare' ? 'cloudflare' : 'letsencrypt';

export interface RuntimeSettingItem {
  key: string;
  value: unknown;
  description?: string;
}

// Umpan balik menetap tab Pengaturan (Blacksmith ronde 1 PR #170
// temuan 4): teks hasil terjemahan frontend disimpan sebagai
// kunci+nilai agar ikut saklar bahasa walau tab ditinggalkan dan
// kembali; hanya pesan mentah backend yang disimpan apa adanya
// ({ message }). Nilai interpolasi boleh bersarang berkunci
// (mis. label reset + kalimat cadangan pra-reset) agar komposisi
// dua kalimat terjemahan tidak membekukan bahasa salah satunya.
export interface TeksBerkunci {
  kunci: KunciBahasa;
  nilai?: NilaiUmpanBalik;
  // Pesan sukses backend yang hanya berbahasa Indonesia (domain
  // aktif): tampil apa adanya saat bahasa Indonesia, dan diganti
  // terjemahan kunci saat bahasa Inggris — diputuskan saat render,
  // bukan saat respons tiba (temuan 2).
  mentahBahasaId?: string;
}

type NilaiUmpanBalik = Record<string, string | number | TeksBerkunci>;

export type IsiUmpanBalik = TeksBerkunci | { message: string };

export type DomainFeedback = ({ type: 'success' | 'error' | 'info' } & IsiUmpanBalik) | null;

export type BackupFeedback =
  // 'warning' (B-1444): restore berhasil dengan peringatan pendamping —
  // bukan sukses murni, bukan pula kegagalan.
  ({ type: 'success' | 'error' | 'warning' } & IsiUmpanBalik) | null;

export interface NewSettingForm {
  key: string;
  value: string;
  description: string;
}

export interface DomainTabProps {
  domainConfig: DomainConfig | null;
  inputDomain: string;
  inputMode: SSLProviderMode;
  isDomainLoading: boolean;
  isDomainSaving: boolean;
  isDomainDeleting: boolean;
  domainFeedback: DomainFeedback;
  // B-451: galat muat konfigurasi domain dari halaman induk — tab
  // menampilkan penanda persisten, bukan formulir kosong senyap.
  domainError?: string | null;
  serverIP: string | null;
  setInputDomain: (domain: string) => void;
  setInputMode: (mode: SSLProviderMode) => void;
  onRefresh: () => void;
  onSaveDomain: (e: React.FormEvent) => void;
  onDeleteDomain: () => void;
}

export interface BackupTabProps {
  backupStatus: BackupStatusResponse | null;
  isBackupLoading: boolean;
  // B-412: galat muat status backup dari halaman induk — tab
  // menampilkannya dan berhenti mengklaim "belum ada / siap"
  // untuk status yang tidak pernah terukur.
  backupError?: string | null;
  exportFormat: 'sql.gz' | 'sql';
  selectedBackupFile: File | null;
  isRestoring: boolean;
  backupFeedback: BackupFeedback;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  setExportFormat: (format: 'sql.gz' | 'sql') => void;
  onRefresh: () => void;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onOpenRestoreModal: () => void;
  onExport: () => void;
  isExporting: boolean;
  // B-1676: zona bahaya Reset Data — tombol per lingkup hanya membuka
  // modal konfirmasi di halaman induk; eksekusi tinggal di induk.
  onOpenResetModal: (scope: ResetDataScope) => void;
}

export interface ResetDataModalProps {
  isOpen: boolean;
  scope: ResetDataScope;
  isResetting: boolean;
  onClose: () => void;
  onConfirmReset: () => void;
}

export interface AdvancedSettingsTabProps {
  settings: RuntimeSettingItem[];
  editValues: Record<string, string>;
  isLoading: boolean;
  // B-411: muatan setelan GAGAL — daftar kosong berarti belum
  // terukur, bukan "belum ada parameter". Halaman induk sudah
  // menampilkan QueryError-nya; tab berhenti mengklaim kosong.
  gagalMuat?: boolean;
  // Sisa W4-B04 (Tahap Redesain): waktu (epoch ms) muat PENUH
  // daftar parameter terakhir yang BERHASIL di halaman induk —
  // penanda data terakhir di tab mencantumkan cap waktu ini
  // (pola Dashboard W2-11) agar operator dapat menilai seberapa
  // basi baris yang tampil. null = belum pernah berhasil dimuat.
  dimuatPada?: number | null;
  savingKey: string | null;
  // B-1072 (Putaran #20 K-02): parameter yang sedang dihapus
  // (konfirmasi/DELETE berjalan) — tombol Hapus baris itu
  // nonaktif selama pending, mengikuti pola savingKey.
  deletingKey?: string | null;
  // B-1052 (Putaran #19): galat nilai kosong jalur edit dari induk —
  // ditampilkan inline terasosiasi ke textarea baris pemiliknya.
  galatNilaiSetting?: { key: string; pesan: string } | null;
  onRefresh: () => void;
  onOpenCreateModal: () => void;
  onEditChange: (key: string, value: string) => void;
  onSaveSetting: (key: string) => void;
  onDeleteSetting: (key: string) => void;
  // B-1893: navigasi ke tab pemilik setelan terkelola (Domain /
  // Performa & Cache) — menggantikan gulir-ke-atas no-op lama.
  onNavigateTab?: (tab: SettingsTab) => void;
}

export interface CreateSettingModalProps {
  isOpen: boolean;
  isCreating: boolean;
  newSetting: NewSettingForm;
  // B-947: galat validasi induk per field, ditampilkan modal sebagai
  // galat inline GalatField terasosiasi (pola B-812).
  galatKunci?: string;
  galatNilai?: string;
  onClose: () => void;
  onChange: (field: keyof NewSettingForm, value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
}

export interface RestoreConfirmModalProps {
  isOpen: boolean;
  isRestoring: boolean;
  selectedBackupFile: File | null;
  databaseName?: string;
  onClose: () => void;
  onConfirmRestore: () => void;
}
