import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { DomainConfig, BackupStatusResponse, ResetDataScope } from '../types';
import { PageHeader } from '../components/common/PageHeader';
import { QueryError } from '../components/common/QueryError';
import { Globe, Sliders, Database, Zap, Languages } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { useQueryClient } from '@tanstack/react-query';
import { usePenjagaPerubahan } from '../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../lib/useDaftarkanPemeriksaKotor';
import {
  EVENT_TAB_PENGATURAN,
  ambilTabPengaturanTertunda,
} from '../lib/tujuanTabPengaturan';
import { validasiDomainKunci } from '../utils/domain';
import {
  DomainTab,
  CacheTab,
  BackupTab,
  AdvancedSettingsTab,
  BahasaTab,
  CreateSettingModal,
  RestoreConfirmModal,
  ResetDataModal,
  type SettingsTab,
  type SSLProviderMode,
  type RuntimeSettingItem,
  type DomainFeedback,
  type BackupFeedback,
  type NewSettingForm,
  formatSettingValue,
  isReservedSetting,
  getErrorMessage,
  nilaiPesanGalat,
  modeSSLFormDariDTO,
} from '../components/settings';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';

export const Settings: React.FC = () => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();

  // Tab Navigasi: 'domain' | 'backup' | 'advanced'
  // UI05 (audit e175746): identitas subtab tujuan dari palet
  // perintah (mis. Domain) dikonsumsi tepat sekali — saat halaman
  // baru terpasang lewat nilai tertunda di inisialisasi ini, dan
  // saat halaman sudah terpasang lewat event di bawah. Identitas
  // hanya dikirim App sesudah persetujuan penjaga navigasi (dari
  // halaman lain) atau langsung saat Pengaturan sudah terbuka —
  // konsumsi saat sudah terpasang lewat pindahTabBerpenjaga di
  // bawah (UI05 zip kedua), inisialisasi ini hanya untuk
  // kedatangan yang penjaganya sudah disetujui App.
  const [activeTab, setActiveTab] = useState<SettingsTab>(
    () => ambilTabPengaturanTertunda() ?? 'domain',
  );
  // UI06 (audit Astra): pola fokus komposit tablist — indeks fokus
  // terpisah dari activeTab. Satu tab ber-tabIndex 0 (titik masuk
  // Tab), sisanya -1; ArrowUp/Down (dan Left/Right untuk grid
  // ponsel), Home, End memindahkan FOKUS saja. Aktivasi tetap
  // klik/Enter/Space native tombol lewat pindahTabBerpenjaga,
  // sehingga draf kotor tetap meminta konfirmasi sebelum pindah.
  const [tabFokus, setTabFokus] = useState<SettingsTab>(() => activeTab);
  const tabRefs = useRef<Partial<Record<SettingsTab, HTMLButtonElement | null>>>({});
  const URUTAN_TAB: SettingsTab[] = ['domain', 'cache', 'backup', 'advanced', 'bahasa'];
  const tanganiTombolTab = (tab: SettingsTab) => (e: React.KeyboardEvent) => {
    const i = URUTAN_TAB.indexOf(tab);
    let tujuan: SettingsTab | null = null;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') tujuan = URUTAN_TAB[(i + 1) % URUTAN_TAB.length];
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') tujuan = URUTAN_TAB[(i - 1 + URUTAN_TAB.length) % URUTAN_TAB.length];
    else if (e.key === 'Home') tujuan = URUTAN_TAB[0];
    else if (e.key === 'End') tujuan = URUTAN_TAB[URUTAN_TAB.length - 1];
    if (tujuan) {
      e.preventDefault();
      setTabFokus(tujuan);
      tabRefs.current[tujuan]?.focus();
    }
  };
  const propsTab = (tab: SettingsTab) => ({
    ref: (el: HTMLButtonElement | null) => { tabRefs.current[tab] = el; },
    tabIndex: tabFokus === tab ? 0 : -1,
    onFocus: () => setTabFokus(tab),
    onKeyDown: tanganiTombolTab(tab),
  });

  // B-1188 (Putaran #23): kekotoran draf TTL CacheTab — dilaporkan
  // CacheTab lewat onKotorChange; dipakai penjaga pindah tab di bawah.
  const [cacheKotor, setCacheKotor] = useState(false);

  // B-1188: pindah tab saat draf TTL CacheTab kotor meminta
  // konfirmasi — KEPUTUSAN DESAIN (a), mengikuti pola
  // usePenjagaPerubahan B-1069 di drawer Providers: konfirmasi, bukan
  // mengangkat state TTL ke induk. Alasan: logika muat/reset TTL
  // terikat pada statistik server di dalam CacheTab (muat() menulis
  // ttlTeks dari ttl_seconds tiap muat ulang); mengangkatnya berarti
  // memindah separuh CacheTab ke induk dan mengubah semantik menjadi
  // "draf bertahan senyap lintas tab", berbeda dari penjaga tutup yang
  // sudah disepakati dan dikunci spec di permukaan lain.
  const mintaPindahTab = usePenjagaPerubahan(
    confirmModal,
    activeTab === 'cache' && cacheKotor,
    {
      title: t('umum.penjagaJudul'),
      message: t('pengaturan.pindahTabPesan'),
      confirmText: t('umum.penjagaKonfirmasi'),
      cancelText: t('umum.penjagaBatal'),
      danger: true,
    },
  );
  const pindahTabBerpenjaga = (tab: SettingsTab) => {
    // Klik tab yang sudah aktif adalah no-op — tanpa konfirmasi.
    if (tab === activeTab) return;
    void mintaPindahTab(() => { setActiveTab(tab); setTabFokus(tab); });
  };

  // UI05 zip kedua: niat tab dari palet pada halaman yang SUDAH
  // terpasang dikonsumsi lewat pindahTabBerpenjaga yang sama
  // dengan klik tab — sudah di Domain berarti no-op (tanpa
  // dialog buang-perubahan tak perlu, draf utuh), draf CacheTab
  // kotor tetap meminta satu konfirmasi, batal mempertahankan
  // tab semula. Ref menjaga handler event selalu memakai
  // activeTab/cacheKotor terbaru tanpa mendaftar ulang listener.
  const pindahTabRef = useRef(pindahTabBerpenjaga);
  pindahTabRef.current = pindahTabBerpenjaga;
  useEffect(() => {
    const konsumsiTujuanTab = () => {
      const tujuan = ambilTabPengaturanTertunda();
      if (tujuan) pindahTabRef.current(tujuan);
    };
    window.addEventListener(EVENT_TAB_PENGATURAN, konsumsiTujuanTab);
    return () => window.removeEventListener(EVENT_TAB_PENGATURAN, konsumsiTujuanTab);
  }, []);

  // Pengaturan Runtime state
  const [settings, setSettings] = useState<RuntimeSettingItem[]>([]);
  const [editValues, setEditValues] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(true);
  // Blacksmith ronde 3 PR #170 (P3): galat muat disimpan MENTAH
  // ({ galat }) dan dirender getErrorMessage saat tampil — string
  // beku saat gagal membuat banner tertinggal bahasa lama sesudah
  // saklar bahasa (pindah tab tidak memuat ulang). Pola sama untuk
  // domainError/backupError di bawah dan gagalMuat CacheTab.
  const [loadError, setLoadError] = useState<{ galat: unknown } | null>(null);
  // Sisa W4-B04 (Tahap Redesain): waktu muat PENUH daftar
  // parameter terakhir yang BERHASIL — dicantumkan pada penanda
  // data terakhir di tab Lanjutan saat muat ulang gagal dan
  // daftar lama tetap tampil (kondisi loadError != null &&
  // settings.length > 0). Penyegaran satu baris di handleSave
  // SENGAJA tidak memperbarui cap ini: cap adalah waktu muatan
  // penuh terakhir, bukan keberhasilan parsial satu baris.
  const [settingsDimuatPada, setSettingsDimuatPada] = useState<number | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  // B-1072 (Putaran #20 K-02): parameter yang sedang dihapus —
  // pola B-1050: ref sinkron menahan klik kedua bahkan sebelum
  // render ulang; state-nya menonaktifkan tombol Hapus baris.
  const [deletingSettingKey, setDeletingSettingKey] = useState<string | null>(null);
  const deletingSettingKeyRef = useRef<string | null>(null);
  const [isCreateSettingOpen, setIsCreateSettingOpen] = useState(false);
  const [newSetting, setNewSetting] = useState<NewSettingForm>({ key: '', value: '', description: '' });
  // B-947: galat validasi CreateSettingModal terhubung ke field
  // pemiliknya di dalam modal (GalatField pola B-812) — validasi tetap
  // di handler induk ini; toast dipertahankan (pola B-926).
  const [galatSetting, setGalatSetting] = useState<{ field: 'key' | 'value'; kunci: KunciBahasa } | null>(null);
  // B-1052 (Putaran #19): galat validasi nilai kosong pada jalur EDIT
  // parameter runtime — tampil inline terasosiasi ke textarea baris
  // pemiliknya di AdvancedSettingsTab (pola GalatField B-812).
  const [galatNilaiSetting, setGalatNilaiSetting] = useState<{ key: string; kunci: KunciBahasa } | null>(null);
  const [isCreatingSetting, setIsCreatingSetting] = useState(false);

  // Domain & HTTPS state
  const [domainConfig, setDomainConfig] = useState<DomainConfig | null>(null);
  const [inputDomain, setInputDomain] = useState('');
  const [inputMode, setInputMode] = useState<SSLProviderMode>('letsencrypt');
  const [isDomainLoading, setIsDomainLoading] = useState(true);
  const [isDomainSaving, setIsDomainSaving] = useState(false);
  // Flag lepas-domain terpisah (audit3 V-FF-19): tombol Simpan dan Lepas
  // dulu berbagi satu flag, jadi keduanya berputar bersama dan yang tidak
  // diklik pun tampak sibuk/disabled.
  const [isDomainDeleting, setIsDomainDeleting] = useState(false);
  // PR-8 ronde 4 (sensus PR8-R4-1): ref sinkron menahan klik
  // Lepas Domain kedua selagi konfirmasi/DELETE pertama
  // berjalan, pola B-1050 seperti hapus parameter di atas.
  // UI14 (audit Astra): ref yang sama kini SATU status mutasi
  // domain — simpan dan lepas saling mengunci di handler (ref,
  // bukan state yang bisa basi dalam closure) dan di kedua
  // tombol, sehingga hanya satu mutasi berjalan pada satu waktu
  // dan tampilan akhir tidak ditentukan urutan respons.
  const mutasiDomainRef = useRef<'simpan' | 'lepas' | null>(null);
  // PR-8 ronde 5 (Blacksmith P2): generasi muat konfigurasi
  // domain — hanya muatan TERBARU yang boleh diterapkan.
  // GET Segarkan yang mulai sebelum DELETE dan selesai
  // sesudah refresh pasca-hapus tidak boleh memunculkan lagi
  // domain terlepas (dengan Lepas Domain aktif).
  const generasiMuatDomainRef = useRef(0);
  const [domainFeedback, setDomainFeedback] = useState<DomainFeedback>(null);
  // B-451: galat muat konfigurasi domain sebagai keadaan persisten
  // untuk tab — dulu hanya toast, sehingga domain terpasang tampak
  // "belum ada domain" sesudah toast hilang.
  const [domainError, setDomainError] = useState<{ galat: unknown } | null>(null);

  // Backup & Disaster Recovery state
  const [backupStatus, setBackupStatus] = useState<BackupStatusResponse | null>(null);
  const [isBackupLoading, setIsBackupLoading] = useState(true);
  // B-412: galat muat status backup — dulu kegagalannya hanya
  // console.error, jadi tab menampilkan status tak-terukur sebagai
  // klaim definitif.
  const [backupError, setBackupError] = useState<{ galat: unknown } | null>(null);
  const [exportFormat, setExportFormat] = useState<'sql.gz' | 'sql'>('sql.gz');
  const [selectedBackupFile, setSelectedBackupFile] = useState<File | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [isRestoreModalOpen, setIsRestoreModalOpen] = useState(false);
  // Reset Data (B-1676): modal konfirmasi ketik-ulang per lingkup.
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [resetScope, setResetScope] = useState<ResetDataScope>('operasional');
  const [isResetting, setIsResetting] = useState(false);
  const isResettingRef = useRef(false);
  const [backupFeedback, setBackupFeedback] = useState<BackupFeedback>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadSettings = async () => {
    setIsLoading(true);
    try {
      const res = await api.system.settings();
      setSettings(res.items || []);
      const map: Record<string, string> = {};
      (res.items || []).forEach((s) => {
        map[s.key] = formatSettingValue(s.value);
      });
      setEditValues(map);
      setLoadError(null);
      setSettingsDimuatPada(Date.now());
    } catch (err: unknown) {
      setLoadError({ galat: err });
    } finally {
      setIsLoading(false);
    }
  };

  const loadDomainConfig = async () => {
    const generasi = ++generasiMuatDomainRef.current;
    setIsDomainLoading(true);
    try {
      const res = await api.system.domain.get();
      if (generasi !== generasiMuatDomainRef.current) return;
      setDomainConfig(res);
      setDomainError(null);
      // FE-32 (PR-F6): kedua setter SELALU dipanggil — membungkusnya
      // dalam `if (res.domain)` membuat inputMode tertinggal
      // 'cloudflare' sesudah domain dihapus (backend mengembalikan
      // domain kosong + mode letsencrypt), sehingga domainKotor
      // langsung true dan penjaga navigasi macet.
      setInputDomain(res.domain || '');
      setInputMode(modeSSLFormDariDTO(res.mode));
    } catch (err: unknown) {
      if (generasi !== generasiMuatDomainRef.current) return;
      setDomainError({ galat: err });
      toast.error(t('pengaturan.gagalMuatDomain', { pesan: getErrorMessage(err) }));
    } finally {
      if (generasi === generasiMuatDomainRef.current) {
        setIsDomainLoading(false);
      }
    }
  };

  const loadBackupStatus = async () => {
    setIsBackupLoading(true);
    try {
      const res = await api.system.backup.status();
      setBackupStatus(res);
      setBackupError(null);
    } catch (err: unknown) {
      // B-412: kegagalan TIDAK lagi ditelan ke console saja —
      // tanpa keadaan galat, BackupTab menampilkan status null
      // sebagai "Belum ada / Sistem siap di-backup" yang definitif
      // padahal statusnya tidak pernah terukur.
      console.error(t('pengaturan.gagalMuatStatusBackupLog'), err);
      setBackupError({ galat: err });
    } finally {
      setIsBackupLoading(false);
    }
  };

  const handleExportBackup = async () => {
    setIsExporting(true);
    try {
      await api.system.backup.download(exportFormat);
    } catch (err: unknown) {
      toast.error(t('pengaturan.gagalUnduhCadangan', { pesan: getErrorMessage(err) }));
    } finally {
      setIsExporting(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const name = file.name.toLowerCase();
      // B-1023: penolakan berkas kini MENGISI slot umpan balik menetap
      // backupFeedback (dulu hanya toast, dan slot itu tak pernah
      // diisi non-null) — pada operasi destruktif, kegagalan pilihan
      // berkas harus meninggalkan jejak menetap di tab. Berkas
      // tertolak juga membatalkan pilihan lama dan mengosongkan
      // input, agar berkas lama tidak tampil sebagai terpilih tanpa
      // penanda dan berkas yang sama dapat dipilih ulang.
      if (!name.endsWith('.sql') && !name.endsWith('.sql.gz')) {
        toast.error(t('pengaturan.berkasCadanganFormat'), t('pengaturan.berkasCadanganTidakValid'));
        setBackupFeedback({ type: 'error', kunci: 'pengaturan.berkasCadanganFormat' });
        setSelectedBackupFile(null);
        e.target.value = '';
        return;
      }
      if (file.size > 50 * 1024 * 1024) {
        toast.error(t('pengaturan.berkasTerlaluBesar'), t('pengaturan.berkasCadanganTidakValid'));
        setBackupFeedback({ type: 'error', kunci: 'pengaturan.berkasTerlaluBesar' });
        setSelectedBackupFile(null);
        e.target.value = '';
        return;
      }
      setSelectedBackupFile(file);
      setBackupFeedback(null);
    }
  };

  const queryClient = useQueryClient();
  const handleExecuteRestore = async () => {
    if (!selectedBackupFile) return;
    setIsRestoring(true);
    setBackupFeedback(null);
    try {
      const hasil = await api.system.backup.restore(selectedBackupFile);
      toast.success(t('pengaturan.basisDataDipulihkanPesan'), t('pengaturan.basisDataDipulihkan'));
      if (hasil.peringatan) {
        // B-1444: restore berhasil TETAPI langkah pendampingnya gagal
        // (peringatan backend, B-475). Operator wajib tahu di samping
        // kabar suksesnya: toast peringatan + umpan balik menetap di tab.
        toast.warn(hasil.peringatan, t('pengaturan.pemulihanDenganPeringatan'));
        setBackupFeedback({ type: 'warning', message: hasil.peringatan });
      } else {
        setBackupFeedback(null);
      }
      setIsRestoreModalOpen(false);
      setSelectedBackupFile(null);
      // FE-11 (issue #49): basis data baru saja ditukar — seluruh
      // cache TanStack Query (staleTime 5 menit) berisi data dari
      // basis data LAMA dan wajib dibuang, kalau tidak halaman lain
      // menyajikan data hantu dan mutasi atasnya gagal 404.
      queryClient.clear();
      void loadDomainConfig();
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      void loadBackupStatus();
      void loadSettings();
    } catch (err: unknown) {
      const msg = getErrorMessage(err, '');
      toast.error(t('pengaturan.gagalPulihkan', { pesan: msg || t('umum.kesalahanSistem') }));
      // B-1023: galat restore menetap di slot backupFeedback (tab
      // Backup), bukan hanya toast yang lenyap. Disimpan berkunci
      // (Blacksmith ronde 1 PR #170 temuan 4); pesan backend mentah
      // tetap apa adanya sebagai nilai.
      const pesan = nilaiPesanGalat(err);
      setBackupFeedback({
        type: 'error',
        kunci: 'pengaturan.gagalPulihkan',
        nilai: { pesan: pesan || { kunci: 'umum.kesalahanSistem' } },
      });
    } finally {
      setIsRestoring(false);
    }
  };

  const handleExecuteReset = async () => {
    // Penjaga lapis 1 sinkron (pola B-1044/B-1072): state isResetting
    // tidak menahan pemanggilan kedua yang tiba sebelum re-render —
    // penolakan 409 dari server pada panggilan kedua itu akan menimpa
    // umpan balik sukses (yang memuat nama berkas cadangan pra-reset)
    // dengan pesan galat.
    if (isResettingRef.current) return;
    isResettingRef.current = true;
    setIsResetting(true);
    setBackupFeedback(null);
    try {
      const hasil = await api.system.backup.resetData(resetScope, 'RESET');
      const label = t(resetScope === 'pabrik' ? 'pengaturan.resetPabrikLabel' : 'pengaturan.resetOperasionalLabel');
      // Nama berkas cadangan ikut di toast (temuan tinjauan PR #23
      // putaran 10): banner menetap ada di atas tab sedangkan Zona
      // Bahaya di bawah — sesudah reset, toast adalah satu-satunya
      // penampil nama berkas yang langsung terlihat operator.
      toast.success(t('pengaturan.resetSelesaiToast', { label, berkas: hasil.backup_file }), t('pengaturan.resetDataSelesai'));
      // Nama berkas cadangan pra-reset adalah informasi yang wajib
      // menetap di tab (bukan hanya toast): itulah satu-satunya jalan
      // kembali sesudah reset, jadi operator harus bisa menemukannya
      // lagi. Peringatan pendamping (B-475) menimpanya sebagai
      // 'warning' dengan berkas cadangan tetap disebut.
      // Umpan balik menetap disimpan berkunci bersarang agar ikut
      // saklar bahasa (Blacksmith ronde 1 PR #170 temuan 4);
      // peringatan backend tetap mentah apa adanya.
      const cadanganBerkunci = {
        kunci: 'pengaturan.cadanganPraReset' as const,
        nilai: { berkas: hasil.backup_file },
      };
      if (hasil.peringatan) {
        toast.warn(hasil.peringatan, t('pengaturan.resetDenganPeringatan'));
        setBackupFeedback({
          type: 'warning',
          kunci: 'pengaturan.peringatanDanCadangan',
          nilai: { peringatan: hasil.peringatan, cadangan: cadanganBerkunci },
        });
      } else {
        setBackupFeedback({
          type: 'success',
          kunci: 'pengaturan.resetSelesaiPesan',
          nilai: {
            label: {
              kunci: resetScope === 'pabrik'
                ? 'pengaturan.resetPabrikLabel' as const
                : 'pengaturan.resetOperasionalLabel' as const,
            },
            cadangan: cadanganBerkunci,
          },
        });
      }
      setIsResetModalOpen(false);
      // FE-11 (issue #49): sama seperti restore — reset menukar isi
      // basis data, jadi seluruh cache query klien dibersihkan.
      queryClient.clear();
      void loadBackupStatus();
      void loadSettings();
    } catch (err: unknown) {
      const msg = getErrorMessage(err, '');
      toast.error(t('pengaturan.gagalReset', { pesan: msg || t('umum.kesalahanSistem') }));
      const pesan = nilaiPesanGalat(err);
      setBackupFeedback({
        type: 'error',
        kunci: 'pengaturan.gagalReset',
        nilai: { pesan: pesan || { kunci: 'umum.kesalahanSistem' } },
      });
      // Modal ditutup saat gagal: pesan galat menetap dirender di tab
      // di belakang scrim modal — membiarkan modal terbuka akan
      // menyembunyikannya tepat saat operator paling membutuhkannya
      // (temuan tinjauan PR #23).
      setIsResetModalOpen(false);
    } finally {
      isResettingRef.current = false;
      setIsResetting(false);
    }
  };

  useEffect(() => {
    void loadSettings();
    void loadDomainConfig();
    void loadBackupStatus();
  }, []);

  // B-1208 (Putaran #25): draf parameter runtime kotor = ada nilai
  // edit yang berbeda dari nilai tersimpan terakhir (perbandingan per
  // kunci, sama seperti pembanding TTL di CacheTab).
  const editValuesKotor = settings.some(
    (s) => (editValues[s.key] ?? '') !== formatSettingValue(s.value),
  );

  // B-1226 (Putaran #26): draf Domain kotor = input domain/mode
  // berbeda dari konfigurasi domain yang termuat. Perbandingan
  // domain dinormalisasi persis seperti handleSaveDomain (trim +
  // huruf kecil) agar nilai yang setara sesudah normalisasi simpan
  // tidak dihitung perubahan. Gerbang `domainConfig != null`
  // sejajar pola `cache != null` di CacheTab: sebelum muatan domain
  // pertama BERHASIL, input masih bawaan dan keadaan gagal-muat
  // tidak boleh memblokir navigasi.
  const domainKotor =
    domainConfig != null &&
    (inputDomain.trim().toLowerCase() !== domainConfig.domain.trim().toLowerCase() ||
      inputMode !== modeSSLFormDariDTO(domainConfig.mode));

  // B-1232 (Putaran #27): draf Tambah Parameter kotor = ada field
  // newSetting yang terisi. TANPA gerbang isCreateSettingOpen:
  // newSetting hidup di state induk halaman ini dan BERTAHAN walau
  // modal ditutup, jadi navigasi sesudah modal tertutup pun tetap
  // membuang drafnya — penjaga tutup modal saja tidak cukup.
  const newSettingKotor =
    newSetting.key !== '' || newSetting.value !== '' || newSetting.description !== '';

  // B-1208: daftarkan pemeriksa-kotor ke penjaga navigasi global
  // selama halaman terpasang — `navigate` App berkonsultasi ke sini
  // sebelum keluar halaman. Kotor bila draf TTL CacheTab kotor (tab
  // cache aktif) ATAU ada edit parameter runtime yang belum disimpan
  // ATAU (B-1226) draf Domain kotor ATAU (B-1232) draf Tambah
  // Parameter kotor.
  // B-1232: pendaftaran bermigrasi dari useEffect manual ke hook
  // bersama useDaftarkanPemeriksaKotor (mekanisme yang sama dengan
  // permukaan lain di Putaran #27) — semantik pemeriksanya tidak
  // berubah; pendaftaran dilepas otomatis saat halaman ter-unmount,
  // jadi penjaga tidak pernah menahan navigasi dari halaman lain.
  useDaftarkanPemeriksaKotor(
    true,
    (activeTab === 'cache' && cacheKotor) || editValuesKotor || domainKotor || newSettingKotor,
  );

  const handleSave = async (key: string) => {
    // B-1052 (Putaran #19): penjaga lapis 1 — savingKey adalah state
    // bersama seluruh baris; simpan kedua (baris mana pun) saat satu
    // simpan masih berjalan ditolak di handler.
    if (savingKey) return;
    // B-716 (Fase 36): simpan parameter atas muatan basi
    // ditolak di handler — nilai/deskripsi yang dikirim
    // berasal dari daftar yang penandanya menyatakan data
    // terakhir, bukan keadaan terukur.
    if (loadError != null && settings.length > 0) return;
    if (isReservedSetting(key)) {
      toast.error(t('pengaturan.parameterDicadangkanPesan'), t('pengaturan.parameterDicadangkan'));
      return;
    }
    // B-1052: nilai kosong ditolak di jalur edit dengan alasan yang
    // sama seperti jalur buat (V-FF-15) — dulu jalur edit mengirim
    // '' ke API secara diam-diam.
    if (!(editValues[key] ?? '').trim()) {
      const pesan = t('pengaturan.nilaiKosongEdit');
      setGalatNilaiSetting({ key, kunci: 'pengaturan.nilaiKosongEdit' });
      toast.error(pesan, t('pengaturan.dataParameterTidakLengkap'));
      return;
    }
    setGalatNilaiSetting((prev) => (prev?.key === key ? null : prev));
    setSavingKey(key);
    try {
      const original = settings.find((s) => s.key === key);
      await api.system.updateSetting(key, editValues[key] || '', original?.description);
      toast.success(t('pengaturan.parameterDiperbaruiPesan', { kunci: key }), t('pengaturan.parameterDiperbarui'));
      // Segarkan HANYA baris yang disimpan (audit F7): loadSettings()
      // penuh membangun ulang seluruh editValues dari server dan
      // menghapus edit parameter LAIN yang belum disimpan operator.
      try {
        const res = await api.system.settings();
        const fresh = (res.items || []).find((s) => s.key === key);
        if (fresh) {
          setSettings((prev) => prev.map((s) => (s.key === key ? fresh : s)));
          setEditValues((prev) => ({ ...prev, [key]: formatSettingValue(fresh.value) }));
        }
      } catch {
        // Nilai sudah tersimpan; kegagalan menyegarkan satu baris tidak
        // perlu menggagalkan operasi yang berhasil.
      }
    } catch (err: unknown) {
      toast.error(t('pengaturan.gagalSimpanPengaturan', { pesan: getErrorMessage(err) }));
    } finally {
      setSavingKey(null);
    }
  };

  const handleDeleteSetting = async (key: string) => {
    // B-716: hapus parameter atas muatan basi — gerbang yang
    // sama dengan simpan.
    if (loadError != null && settings.length > 0) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — hapus kedua selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua.
    if (deletingSettingKeyRef.current !== null) return;
    deletingSettingKeyRef.current = key;
    setDeletingSettingKey(key);
    try {
      const ok = await confirmModal({
        title: t('pengaturan.hapusParameterJudul'),
        message: t('pengaturan.hapusParameterPesan', { kunci: key }),
        confirmText: t('pengaturan.yaHapus'),
        danger: true,
      });
      if (!ok) return;

      await api.system.deleteSetting(key);
      toast.success(t('pengaturan.parameterDihapusPesan', { kunci: key }), t('pengaturan.parameterDihapus'));
      // Bedah lokal seperti handleSave (audit F7): jangan muat ulang
      // seluruh daftar dan menghapus edit lain yang belum disimpan.
      setSettings((prev) => prev.filter((s) => s.key !== key));
      setEditValues((prev) => {
        const sisa = { ...prev };
        delete sisa[key];
        return sisa;
      });
    } catch (err: unknown) {
      toast.error(t('pengaturan.gagalHapusParameter', { pesan: getErrorMessage(err) }));
    } finally {
      deletingSettingKeyRef.current = null;
      setDeletingSettingKey(null);
    }
  };

  const handleCreateSetting = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (isCreatingSetting) return;
    const key = newSetting.key.trim();
    if (!key) {
      setGalatSetting({ field: 'key', kunci: 'pengaturan.kunciKosong' });
      toast.error(t('pengaturan.kunciKosong'), t('pengaturan.dataParameterTidakLengkap'));
      return;
    }
    if (isReservedSetting(key)) {
      setGalatSetting({
        field: 'key',
        kunci: 'pengaturan.kunciDicadangkan',
      });
      toast.error(t('pengaturan.kunciDicadangkan'), t('pengaturan.parameterDicadangkan'));
      return;
    }
    // Nilai kosong ditolak (audit3 V-FF-15): parameter baru bernilai kosong
    // hampir pasti kesalahan tempel, dan server menerimanya tanpa bunyi.
    if (!newSetting.value.trim()) {
      setGalatSetting({
        field: 'value',
        kunci: 'pengaturan.nilaiKosongBuat',
      });
      toast.error(t('pengaturan.nilaiKosongBuat'), t('pengaturan.dataParameterTidakLengkap'));
      return;
    }
    setGalatSetting(null);
    // Upsert senyap ditutup (V-FF-15): endpoint yang sama dipakai untuk
    // membuat dan memperbarui, jadi kunci yang SUDAH ada akan menimpa nilai
    // lama. Dulu toast tetap berkata "berhasil dibuat". Kini penimpaan
    // meminta konfirmasi eksplisit dan toast-nya berkata "diperbarui".
    const sudahAda = settings.some((s) => s.key === key);
    if (sudahAda) {
      const ok = await confirmModal({
        title: t('pengaturan.parameterSudahAdaJudul'),
        message: t('pengaturan.parameterSudahAdaPesan', { kunci: key }),
        confirmText: t('pengaturan.yaTimpaNilai'),
        cancelText: t('umum.batal'),
        danger: true,
      });
      if (!ok) return;
    }
    setIsCreatingSetting(true);
    try {
      await api.system.updateSetting(key, newSetting.value, newSetting.description.trim() || undefined);
      toast.success(
        sudahAda
          ? t('pengaturan.parameterDitimpaPesan', { kunci: key })
          : t('pengaturan.parameterDibuatPesan', { kunci: key }),
        sudahAda ? t('pengaturan.parameterDiperbarui') : t('pengaturan.parameterDibuat')
      );
      setIsCreateSettingOpen(false);
      setNewSetting({ key: '', value: '', description: '' });
      void loadSettings();
    } catch (err: unknown) {
      toast.error(t('pengaturan.gagalBuatParameter', { pesan: getErrorMessage(err) }));
    } finally {
      setIsCreatingSetting(false);
    }
  };

  const handleSaveDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    // UI14: penjaganya status mutasi bersama — simpan ditolak
    // selagi lepas (konfirmasi/DELETE) berjalan, termasuk submit
    // Enter yang melewati tombol nonaktif.
    if (mutasiDomainRef.current !== null) return;
    // UI14 zip kedua: cerminkan penjaga lepas — simpan atas
    // konfigurasi yang sedang dimuat / basi (segarkan terakhir
    // gagal atas data lama) ditolak di handler, termasuk submit
    // Enter yang melewati tombol nonaktif.
    if (isDomainLoading) return;
    if (domainError != null && domainConfig != null) return;
    const domain = inputDomain.trim().toLowerCase();
    // Validasi per label (V-FF-19): regex lama menolak semua label ber-"--"
    // termasuk punycode sah seperti xn--mnchen-3ya.de.
    // validasiDomainKunci memberi kunci spesifik per pelanggaran
    // agar umpan balik menetap ikut saklar bahasa (Blacksmith
    // ronde 1 PR #170 temuan 4).
    const galatDomain = validasiDomainKunci(domain);
    if (galatDomain) {
      setDomainFeedback({ type: 'error', ...galatDomain });
      return;
    }

    // UI14: klaim status mutasi sebelum await pertama; GET
    // konfigurasi yang mulai sebelum simpan dibatalkan
    // generasinya agar respons lamanya tidak menimpa keadaan
    // sesudah simpan (Segarkan terkunci selama mutasi, jadi tidak
    // ada GET yang lebih baru untuk ikut dibatalkan).
    mutasiDomainRef.current = 'simpan';
    generasiMuatDomainRef.current += 1;
    setIsDomainLoading(false);
    setIsDomainSaving(true);
    setDomainFeedback(null);
    try {
      const res = await api.system.domain.update({
        domain,
        mode: inputMode,
      });
      setDomainConfig(res);
      // UI14: respons simpan adalah keadaan server terkini —
      // galat muat lama tidak lagi menggambarkan konfigurasi ini.
      setDomainError(null);
      // Blacksmith ronde 1 PR #170 temuan 2: pesan sukses backend
      // selalu Indonesia — disimpan sebagai mentahBahasaId dan
      // diputuskan saat render (Indonesia: apa adanya; Inggris:
      // terjemahan kunci), termasuk sesudah saklar bahasa.
      setDomainFeedback({
        type: 'success',
        kunci: 'pengaturan.domainAktifPesan',
        mentahBahasaId: res.message || undefined,
      });
    } catch (err: unknown) {
      const pesan = nilaiPesanGalat(err);
      if (typeof pesan !== 'string') {
        setDomainFeedback({ type: 'error', ...pesan });
      } else if (pesan) {
        setDomainFeedback({ type: 'error', message: pesan });
      } else {
        setDomainFeedback({ type: 'error', kunci: 'pengaturan.gagalKonfigurasiDomain' });
      }
    } finally {
      // UI14: kunci mutasi selalu lepas, sukses maupun gagal.
      mutasiDomainRef.current = null;
      setIsDomainSaving(false);
    }
  };

  const handleDeleteDomain = async () => {
    // B-717 (Fase 36): lepas domain adalah keputusan
    // destruktif yang diambil dari status domain yang tampil
    // — saat segarkan konfigurasi gagal (data terakhir),
    // domain terpasang sebenarnya bisa sudah berbeda.
    if (domainError != null && domainConfig != null) return;
    // PR-8 ronde 4 (sensus PR8-R4-1): selama muat ulang
    // konfigurasi berjalan konfigurasi lama tetap tampil —
    // sesudah DELETE pertama selesai flag hapus lepas
    // sementara refresh tertunda, jadi klik kedua menerbitkan
    // DELETE kedua atas domain yang sudah terlepas.
    if (isDomainLoading) return;
    // UI14: lepas ditolak selagi simpan berjalan (status mutasi
    // bersama yang sama dengan handleSaveDomain); klaim dipasang
    // sebelum dialog konfirmasi agar simpan juga terkunci selama
    // konfirmasi menunggu, dan finally melepasnya saat dibatalkan.
    if (mutasiDomainRef.current !== null) return;
    mutasiDomainRef.current = 'lepas';
    setIsDomainDeleting(true);
    try {
      const confirmed = await confirmModal({
        title: t('pengaturan.lepasDomainJudul'),
        message: t('pengaturan.lepasDomainPesan'),
        danger: true,
        confirmText: t('pengaturan.yaLepasDomain'),
      });
      if (!confirmed) {
        return;
      }

      setDomainFeedback(null);
      await api.system.domain.delete();
      setInputDomain('');
      setDomainFeedback({ type: 'info', kunci: 'pengaturan.domainDilepasPesan' });
      // UI14 zip kedua: kunci mutasi dipertahankan hingga GET
      // sinkronisasi pasca-DELETE selesai (loadDomainConfig
      // menelan galatnya sendiri) — finally di bawah baru
      // melepas kunci sesudahnya, jadi simpan tidak bisa
      // menyela selagi sinkronisasi berjalan.
      await loadDomainConfig();
    } catch (err: unknown) {
      const pesan = nilaiPesanGalat(err);
      setDomainFeedback({
        type: 'error',
        kunci: 'pengaturan.gagalHapusDomain',
        nilai: { pesan: pesan || { kunci: 'umum.kesalahanSistem' } },
      });
    } finally {
      mutasiDomainRef.current = null;
      setIsDomainDeleting(false);
    }
  };

  const serverIP = domainConfig?.server_ip || null;

  return (
    <div className="space-y-6">
      <PageHeader description={t('pengaturan.deskripsi')} />

      {loadError && (
        <QueryError message={getErrorMessage(loadError.galat)} onRetry={() => void loadSettings()} />
      )}

      {/* Subnav Pengaturan — grid 2 kolom berpill di ponsel (B-1664),
          kolom kiri ala Linear di desktop */}
      <div className="lg:flex lg:gap-10 lg:items-start">
      {/* B-1879: tablist vertikal di lg: (kolom kiri), grid 2 kolom
          di bawahnya — aria-orientation statis "vertical" mengikuti
          bentuk utama desktop; roving tabindex UI06 di propsTab. */}
      <div role="tablist" aria-orientation="vertical" aria-label={t('pengaturan.subnavigasi')} className="grid grid-cols-2 lg:flex lg:flex-col border-b lg:border-b-0 border-border/80 gap-2 pb-3 lg:pb-0 mb-6 lg:mb-0 lg:w-52 lg:shrink-0">
        <button
          type="button"
          role="tab" id="settings-tab-domain" aria-controls="settings-tabpanel-domain" aria-selected={activeTab === 'domain'}
          onClick={() => pindahTabBerpenjaga('domain')}
          {...propsTab('domain')}
          className={`min-h-[44px] lg:min-h-0 px-4 py-2.5 lg:px-3 lg:py-2 text-xs font-semibold rounded-lg lg:w-full transition-colors flex items-center gap-2 cursor-pointer text-left ${
            activeTab === 'domain'
              ? 'text-text-primary bg-bg-surface-2 ring-1 ring-inset ring-accent/40'
              : 'text-text-muted hover:text-text-primary hover:bg-bg-surface-2/40'
          }`}
        >
          <Globe className="w-4 h-4 shrink-0 text-accent-text" />
          <span>{t('pengaturan.tabDomain')}</span>
        </button>
        <button
          type="button"
          role="tab" id="settings-tab-cache" aria-controls="settings-tabpanel-cache" aria-selected={activeTab === 'cache'}
          onClick={() => pindahTabBerpenjaga('cache')}
          {...propsTab('cache')}
          className={`min-h-[44px] lg:min-h-0 px-4 py-2.5 lg:px-3 lg:py-2 text-xs font-semibold rounded-lg lg:w-full transition-colors flex items-center gap-2 cursor-pointer text-left ${
            activeTab === 'cache'
              ? 'text-text-primary bg-bg-surface-2 ring-1 ring-inset ring-accent/40'
              : 'text-text-muted hover:text-text-primary hover:bg-bg-surface-2/40'
          }`}
        >
          <Zap className="w-4 h-4 shrink-0 text-accent-text" />
          <span>{t('pengaturan.tabCache')}</span>
        </button>
        <button
          type="button"
          role="tab" id="settings-tab-backup" aria-controls="settings-tabpanel-backup" aria-selected={activeTab === 'backup'}
          onClick={() => pindahTabBerpenjaga('backup')}
          {...propsTab('backup')}
          className={`min-h-[44px] lg:min-h-0 px-4 py-2.5 lg:px-3 lg:py-2 text-xs font-semibold rounded-lg lg:w-full transition-colors flex items-center gap-2 cursor-pointer text-left ${
            activeTab === 'backup'
              ? 'text-text-primary bg-bg-surface-2 ring-1 ring-inset ring-accent/40'
              : 'text-text-muted hover:text-text-primary hover:bg-bg-surface-2/40'
          }`}
        >
          <Database className="w-4 h-4 shrink-0 text-accent-text" />
          <span>{t('pengaturan.tabBackup')}</span>
        </button>
        <button
          type="button"
          role="tab" id="settings-tab-advanced" aria-controls="settings-tabpanel-advanced" aria-selected={activeTab === 'advanced'}
          onClick={() => pindahTabBerpenjaga('advanced')}
          {...propsTab('advanced')}
          className={`min-h-[44px] lg:min-h-0 px-4 py-2.5 lg:px-3 lg:py-2 text-xs font-semibold rounded-lg lg:w-full transition-colors flex items-center gap-2 cursor-pointer text-left ${
            activeTab === 'advanced'
              ? 'text-text-primary bg-bg-surface-2 ring-1 ring-inset ring-accent/40'
              : 'text-text-muted hover:text-text-primary hover:bg-bg-surface-2/40'
          }`}
        >
          <Sliders className="w-4 h-4 shrink-0 text-accent-text" />
          <span>{t('pengaturan.tabLanjutan')}</span>
        </button>
        <button
          type="button"
          role="tab" id="settings-tab-bahasa" aria-controls="settings-tabpanel-bahasa" aria-selected={activeTab === 'bahasa'}
          onClick={() => pindahTabBerpenjaga('bahasa')}
          {...propsTab('bahasa')}
          className={`col-span-2 min-h-[44px] lg:min-h-0 px-4 py-2.5 lg:px-3 lg:py-2 text-xs font-semibold rounded-lg lg:w-full transition-colors flex items-center gap-2 cursor-pointer text-left ${
            activeTab === 'bahasa'
              ? 'text-text-primary bg-bg-surface-2 ring-1 ring-inset ring-accent/40'
              : 'text-text-muted hover:text-text-primary hover:bg-bg-surface-2/40'
          }`}
        >
          <Languages className="w-4 h-4 shrink-0 text-accent-text" />
          <span>{t('pengaturan.tabBahasa')}</span>
        </button>
      </div>

      <div className="flex-1 min-w-0">
      {/* 1. Pengaturan Domain & HTTPS Otomatis */}
      <div role="tabpanel" id="settings-tabpanel-domain" aria-labelledby="settings-tab-domain" hidden={activeTab !== 'domain'}>
        {activeTab === 'domain' && (<>
        <DomainTab
          domainConfig={domainConfig}
          inputDomain={inputDomain}
          inputMode={inputMode}
          isDomainLoading={isDomainLoading}
          isDomainSaving={isDomainSaving}
          isDomainDeleting={isDomainDeleting}
          domainFeedback={domainFeedback}
          domainError={domainError ? getErrorMessage(domainError.galat) : null}
          serverIP={serverIP}
          setInputDomain={setInputDomain}
          setInputMode={setInputMode}
          onRefresh={() => { if (mutasiDomainRef.current === null) void loadDomainConfig(); }}
          onSaveDomain={handleSaveDomain}
          onDeleteDomain={() => void handleDeleteDomain()}
        />
        </>)}
      </div>

      {/* 2. Performa & Cache Respons (Fase 2 R3 — dipindah dari Diagnostics) */}
      <div role="tabpanel" id="settings-tabpanel-cache" aria-labelledby="settings-tab-cache" hidden={activeTab !== 'cache'}>
        {activeTab === 'cache' && (<>
          <CacheTab onKotorChange={setCacheKotor} />
        </>)}
      </div>

      {/* 3. Pencadangan & Pemulihan Basis Data (SQL Backup & Disaster Recovery) */}
      <div role="tabpanel" id="settings-tabpanel-backup" aria-labelledby="settings-tab-backup" hidden={activeTab !== 'backup'}>
        {activeTab === 'backup' && (<>
        <BackupTab
          backupStatus={backupStatus}
          isBackupLoading={isBackupLoading}
          backupError={backupError ? getErrorMessage(backupError.galat) : null}
          exportFormat={exportFormat}
          selectedBackupFile={selectedBackupFile}
          isRestoring={isRestoring}
          backupFeedback={backupFeedback}
          fileInputRef={fileInputRef}
          setExportFormat={setExportFormat}
          onRefresh={() => void loadBackupStatus()}
          onFileChange={handleFileChange}
          onOpenRestoreModal={() => setIsRestoreModalOpen(true)}
          onExport={() => void handleExportBackup()}
          isExporting={isExporting}
          onOpenResetModal={(scope) => {
            setResetScope(scope);
            setIsResetModalOpen(true);
          }}
        />
        </>)}
      </div>

      {/* 3. Runtime Parameters Section (Pengaturan Lanjutan) */}
      <div role="tabpanel" id="settings-tabpanel-advanced" aria-labelledby="settings-tab-advanced" hidden={activeTab !== 'advanced'}>
        {activeTab === 'advanced' && (<>
        <AdvancedSettingsTab
          settings={settings}
          editValues={editValues}
          isLoading={isLoading}
          gagalMuat={loadError != null}
          dimuatPada={settingsDimuatPada}
          savingKey={savingKey}
          deletingKey={deletingSettingKey}
          galatNilaiSetting={
            galatNilaiSetting && {
              key: galatNilaiSetting.key,
              pesan: t(galatNilaiSetting.kunci),
            }
          }
          onRefresh={() => void loadSettings()}
          onOpenCreateModal={() => setIsCreateSettingOpen(true)}
          onEditChange={(key, val) => {
            setEditValues((prev) => ({ ...prev, [key]: val }));
            setGalatNilaiSetting((prev) => (prev?.key === key ? null : prev));
          }}
          onSaveSetting={(key) => void handleSave(key)}
          onDeleteSetting={(key) => void handleDeleteSetting(key)}
          onNavigateTab={pindahTabBerpenjaga}
        />
        </>)}
      </div>

      {/* 4. Bahasa Antarmuka (PR-I1) */}
      <div role="tabpanel" id="settings-tabpanel-bahasa" aria-labelledby="settings-tab-bahasa" hidden={activeTab !== 'bahasa'}>
        {activeTab === 'bahasa' && (<>
          <BahasaTab />
        </>)}
      </div>

      </div>
      </div>

      {/* Modal Tambah Parameter Runtime */}
      <CreateSettingModal
        isOpen={isCreateSettingOpen}
        isCreating={isCreatingSetting}
        newSetting={newSetting}
        galatKunci={galatSetting?.field === 'key' ? t(galatSetting.kunci) : undefined}
        galatNilai={galatSetting?.field === 'value' ? t(galatSetting.kunci) : undefined}
        onClose={() => { setIsCreateSettingOpen(false); setGalatSetting(null); }}
        onChange={(field, value) => {
          setNewSetting((prev) => ({ ...prev, [field]: value }));
          setGalatSetting((prev) => (prev && prev.field === field ? null : prev));
        }}
        onSubmit={handleCreateSetting}
      />

      {/* Modal Konfirmasi Pemulihan Basis Data */}
      <RestoreConfirmModal
        isOpen={isRestoreModalOpen}
        isRestoring={isRestoring}
        selectedBackupFile={selectedBackupFile}
        databaseName={backupStatus?.database_name}
        onClose={() => setIsRestoreModalOpen(false)}
        onConfirmRestore={() => void handleExecuteRestore()}
      />

      {/* Modal Konfirmasi Reset Data (B-1676) */}
      <ResetDataModal
        isOpen={isResetModalOpen}
        scope={resetScope}
        isResetting={isResetting}
        onClose={() => setIsResetModalOpen(false)}
        onConfirmReset={() => void handleExecuteReset()}
      />
    </div>
  );
};
