import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/common/PageHeader';
import { KeyRound, Plus, RefreshCw, Search, AlertCircle } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { QueryError } from '../components/common/QueryError';
import { EmptyState } from '../components/common/EmptyState';
import { Skeleton } from '../components/common/Skeleton';
import { PeringatanDaftarTerpotong } from '../components/common/PeringatanDaftarTerpotong';
import { getErrorMessage } from '../utils/error';
import { keadaanMuat } from '../lib/keadaanMuat';
import { usePenjagaPerubahan } from '../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../lib/useDaftarkanPemeriksaKotor';
import { parseJumlahUsd } from '../utils/money';
import type { Model, APIKey } from '../types';
import {
  APIKeyCard,
  CreateAPIKeyDrawer,
  APIKeyRevealModal,
  APIKeyScopeDrawer,
  type ScopeOption,
} from '../components/apikeys';

export const APIKeys: React.FC = () => {
  const { toast, confirmModal } = useToast();
  const queryClient = useQueryClient();

  // B-984: kunci yang sedang ditoggle (PUT berjalan) — tombol
  // Aktifkan/Nonaktifkan kartu itu nonaktif selama pending,
  // mengikuti pola togglingProviderId di Providers.
  const [togglingKeyId, setTogglingKeyId] = useState<string | null>(null);
  // B-1050 (Putaran #19 K-09): kunci yang sedang dirotasi — sebelum
  // putaran ini handleRotate tanpa lapis 1 DAN tanpa lapis 2.
  // Ref sinkron menahan klik kedua bahkan sebelum render ulang;
  // state-nya menonaktifkan tombol Rotasi kartu (isRotating).
  const [rotatingKeyId, setRotatingKeyId] = useState<string | null>(null);
  const rotatingKeyIdRef = React.useRef<string | null>(null);
  // B-1072 (Putaran #20 K-02): kunci yang sedang dihapus —
  // pola yang sama dengan rotasi (B-1050): ref sinkron menahan
  // klik kedua bahkan sebelum render ulang; state-nya
  // menonaktifkan tombol Hapus kartu (isDeleting).
  const [deletingKeyId, setDeletingKeyId] = useState<string | null>(null);
  const deletingKeyIdRef = React.useRef<string | null>(null);

  const {
    data: keysData,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['apiKeys'],
    queryFn: () => api.apiKeys.listAll(),
  });
  const keys = keysData?.items || [];

  const {
    data: modelsData,
    isLoading: isModelsLoading,
    isError: isModelsError,
    error: modelsError,
    refetch: refetchModels,
  } = useQuery({
    queryKey: ['models'],
    queryFn: () => api.models.listAll(),
  });
  const models = (modelsData?.items || []) as Model[];

  // Anggaran per kunci dari entitas Budget (scope 'api_key') untuk batang
  // anggaran kartu kunci — hanya kunci dengan anggaran aktif & valid yang dipetakan.
  // B-558: query ini sumber sekunder halaman; isError-nya wajib
  // dijaga — saat refetch gagal sesudah sukses React Query menahan
  // data terakhir dan meter di kartu tidak boleh tetap definitif.
  const { data: budgetsData, isError: isBudgetsError } = useQuery({
    queryKey: ['budgets'],
    // FE-38 (PR-F2): listAll agar anggaran di luar halaman pertama
    // (bawaan server 50) tetap terpetakan ke kartunya.
    queryFn: () => api.budgets.listAll(),
  });
  const budgetByKeyId = useMemo(() => {
    const map = new Map<
      string,
      { spentUsd: number; limitUsd: number; periodLabel: string; thresholdPct: number }
    >();
    for (const b of budgetsData?.items || []) {
      if (b.scope !== 'api_key' || !b.scope_id || !b.enabled || map.has(b.scope_id)) continue;
      const limitUsd = parseFloat(b.max_spend_usd || b.limit_usd || '');
      const spentUsd = parseFloat(b.spent_usd || '');
      if (!Number.isFinite(limitUsd) || limitUsd <= 0 || !Number.isFinite(spentUsd)) continue;
      map.set(b.scope_id, {
        spentUsd,
        limitUsd,
        periodLabel:
          b.period === 'daily' ? 'Harian' : b.period === 'weekly' ? 'Mingguan' : 'Bulanan',
        thresholdPct: b.alert_threshold ?? b.alert_threshold_pct ?? 80,
      });
    }
    return map;
  }, [budgetsData]);

  // State untuk drawer & modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);

  // Filter pencarian
  const [searchQuery, setSearchQuery] = useState('');

  // R-08 (Polesan #3): muat bertahap sisi klien, sejajar pola
  // Permintaan — daftar kunci sudah termuat utuh dari API, yang
  // dibatasi adalah jumlah kartu yang dirender (25 per muat).
  // Dulu semua kartu (terukur 57) dirender sekaligus.
  const [jumlahTampil, setJumlahTampil] = useState(25);

  // Scope Drawer State
  const [isAllowedOpen, setIsAllowedOpen] = useState(false);
  const [selectedKey, setSelectedKey] = useState<APIKey | null>(null);
  const [selectedScopeIds, setSelectedScopeIds] = useState<string[]>([]);
  // B-1235 (Putaran Bersih UI/UX #27): potret cakupan TERSIMPAN
  // saat drawer cakupan dibuka — diisi handleOpenAllowed dari
  // nilai kunci dan diperbarui lagi dari jawaban getAllowed yang
  // benar-benar diterapkan (bukan edit operator), jadi muatan
  // asinkron tidak pernah terbaca sebagai perubahan operator.
  const [potretScopeIds, setPotretScopeIds] = useState<string[]>([]);
  const [scopeSearch, setScopeSearch] = useState('');

  // Format list item: Provider / Model
  const scopeOptions = useMemo<ScopeOption[]>(() => {
    const list: ScopeOption[] = [];
    for (const m of models) {
      if (m.providers && m.providers.length > 0) {
        for (const p of m.providers) {
          list.push({
            id: `${p.provider_id || p.provider_name}::${m.id}`,
            modelId: m.id,
            modelSlug: m.model_id,
            modelDisplayName: p.upstream_model_name || m.display_name || m.model_id,
            providerId: p.provider_id || '',
            providerName: p.provider_name || '',
            providerDisplayName: p.display_name || p.provider_name || 'Upstream',
            family: m.family,
            contextWindow: m.context_window,
            capabilities: m.capabilities,
          });
        }
      } else {
        list.push({
          id: `gateway::${m.id}`,
          modelId: m.id,
          modelSlug: m.model_id,
          modelDisplayName: m.display_name || m.model_id,
          providerId: '',
          providerName: 'gateway',
          providerDisplayName: 'Gateway',
          family: m.family,
          contextWindow: m.context_window,
          capabilities: m.capabilities,
        });
      }
    }

    return list.sort((a, b) => {
      const pCompare = a.providerDisplayName.localeCompare(b.providerDisplayName);
      if (pCompare !== 0) return pCompare;
      return a.modelDisplayName.localeCompare(b.modelDisplayName);
    });
  }, [models]);

  const filteredScopeOptions = useMemo(() => {
    if (!scopeSearch.trim()) return scopeOptions;
    const q = scopeSearch.toLowerCase().trim();
    return scopeOptions.filter((opt) => {
      return (
        opt.providerDisplayName.toLowerCase().includes(q) ||
        opt.providerName.toLowerCase().includes(q) ||
        opt.modelDisplayName.toLowerCase().includes(q) ||
        opt.modelSlug.toLowerCase().includes(q) ||
        (opt.family && opt.family.toLowerCase().includes(q))
      );
    });
  }, [scopeOptions, scopeSearch]);

  const filteredKeys = useMemo(() => {
    if (!searchQuery.trim()) return keys;
    const q = searchQuery.toLowerCase().trim();
    return keys.filter(
      (k) =>
        k.name.toLowerCase().includes(q) ||
        k.masked_key.toLowerCase().includes(q)
    );
  }, [keys, searchQuery]);

  // R-08: irisan yang benar-benar dirender (muat bertahap 25).
  const kunciTampil = filteredKeys.slice(0, jumlahTampil);

  const handleCreateSubmit = async (formData: {
    name: string;
    rpm_limit: number;
    tpm_limit: number;
    monthlyBudgetUsd: string;
    expiresAt?: string;
  }) => {
    // B-1044 (Putaran #19): penjaga lapis 1 — buat kunci tidak
    // idempoten; panggilan kedua saat pembuatan pertama berjalan ditolak.
    if (isSubmittingCreate) return;
    if (!formData.name) {
      toast.error('Nama kunci wajib diisi.', 'Data Kunci API Tidak Lengkap');
      return;
    }
    if (formData.rpm_limit < 0 || formData.tpm_limit < 0) {
      toast.error('Batas RPM/TPM tidak boleh negatif (0 = tanpa batas).', 'Batas Laju Tidak Valid');
      return;
    }

    // Anggaran diurai dan divalidasi SEBELUM kunci dibuat (audit3 V-FF-07):
    // Number("10,5") = NaN versi lama membuat anggaran terlewat diam-diam
    // di balik toast sukses polos. Kini format tak sah menghentikan seluruh
    // proses — kunci tidak jadi dibuat dengan janji anggaran yang hilang.
    const anggaranTeks = formData.monthlyBudgetUsd.trim();
    let budgetNum: number | null = null;
    if (anggaranTeks !== '') {
      const hasil = parseJumlahUsd(anggaranTeks);
      if (!hasil.ok) {
        toast.error(hasil.pesan, 'Anggaran Tidak Valid');
        return;
      }
      budgetNum = hasil.nilai;
    }

    setIsSubmittingCreate(true);
    try {
      const res = await api.apiKeys.create({
        name: formData.name,
        rate_limit_rpm: formData.rpm_limit || undefined,
        rate_limit_tpm: formData.tpm_limit || undefined,
        scopes: ['inference'],
        model_ids: [],
        provider_ids: [],
        expires_at: formData.expiresAt,
      });

      // B-1438: respons pembuatan berbentuk KeyCreatedResponse bersarang
      // ({key:{id}, raw_key}); membaca res.id datar selalu menghasilkan
      // undefined, sehingga anggaran pendamping tidak pernah dibuat
      // sementara toast di bawah tetap mengklaimnya berhasil.
      const keyId = res.key?.id;
      let budgetWarning: string | null = null;
      if (budgetNum !== null && !keyId) {
        // Anggaran diminta tetapi id kunci tidak terbaca dari respons:
        // laporkan sebagai peringatan, jangan biarkan toast sukses
        // mengklaim anggaran yang tidak pernah dibuat.
        budgetWarning = 'respons pembuatan kunci tidak memuat id kunci, jadi alokasi anggaran tidak dapat dibuat otomatis.';
      }
      if (keyId && budgetNum !== null) {
        try {
          await api.budgets.create({
            name: `Anggaran ${formData.name}`,
            scope: 'api_key',
            scope_id: keyId,
            period: 'monthly',
            limit_usd: budgetNum.toFixed(2),
            alert_threshold_pct: 80,
            action_on_exceed: 'block',
          });
        } catch (bErr: unknown) {
          budgetWarning = getErrorMessage(bErr);
        }
      }

      setIsCreateOpen(false);
      setCreatedRawKey(res.raw_key || null);

      if (budgetWarning) {
        toast.warn(
          `Kunci API dibuat, namun alokasi anggaran otomatis gagal: ${budgetWarning}`,
          'Kunci Dibuat Sebagian'
        );
      } else {
        toast.success(
          budgetNum !== null
            ? `Kunci API dan alokasi anggaran $${budgetNum.toFixed(2)}/bulan berhasil dibuat.`
            : 'Kunci API baru berhasil dibuat.',
          'Kunci API Dibuat'
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['apiKeys'] });
      void queryClient.invalidateQueries({ queryKey: ['budgets'] });
    } catch (err: unknown) {
      toast.error('Gagal membuat API key: ' + getErrorMessage(err));
    } finally {
      setIsSubmittingCreate(false);
    }
  };

  const handleRotate = async (id: string) => {
    // B-1050: lapis 1 dipasang SEBELUM konfirmasi — rotasi kedua
    // yang diminta selagi konfirmasi/rotasi pertama berjalan tidak
    // membuka konfirmasi tandingan dan tidak menerbitkan rotasi
    // yang akan membatalkan kunci baru hasil rotasi pertama (yang
    // sedang ditampilkan/disalin operator).
    if (rotatingKeyIdRef.current !== null) return;
    rotatingKeyIdRef.current = id;
    setRotatingKeyId(id);
    try {
      // T-04: pola S-02 — isi dialog menyebut nama kunci yang
      // diputar (dicari dari state daftar; handler hanya menerima
      // id), label konfirmasi "Ya, …". Nama tidak ditemukan (daftar
      // berubah di tengah jalan) → pesan generik lama.
      const targetPutar = keys.find((k) => k.id === id);
      const ok = await confirmModal({
        title: 'Putar Kunci API?',
        message: targetPutar
          ? `Kunci "${targetPutar.name}" akan diputar — kunci lama langsung tidak berlaku dan kunci baru akan diterbitkan seketika.`
          : 'Kunci lama akan langsung tidak berlaku dan kunci baru akan diterbitkan seketika.',
        confirmText: 'Ya, Putar Kunci',
        cancelText: 'Batal',
        danger: true,
      });
      if (!ok) return;

      const res = await api.apiKeys.rotate(id);
      setCreatedRawKey(res.raw_key || null);
      toast.success('Kunci API berhasil diputar.', 'Kunci Diperbarui');
      void queryClient.invalidateQueries({ queryKey: ['apiKeys'] });
    } catch (err: unknown) {
      toast.error('Gagal rotasi key: ' + getErrorMessage(err));
    } finally {
      rotatingKeyIdRef.current = null;
      setRotatingKeyId(null);
    }
  };

  const handleToggleEnabled = async (key: APIKey) => {
    // B-984: pertahanan lapis kedua di belakang tombol kartu yang
    // nonaktif — tidak ada PUT toggle kedua atas kunci yang sama
    // selama PUT pertamanya berjalan.
    if (togglingKeyId === key.id) return;
    setTogglingKeyId(key.id);
    try {
      // S-03: MENONAKTIFKAN kunci berdampak seketika ke seluruh
      // klien yang memakainya — wajib dialog konfirmasi, pola yang
      // sama dengan Nonaktifkan Pengguna (judul tanya, isi menyebut
      // nama kunci, label "Ya, Nonaktifkan"). Penanda sibuk dipasang
      // SEBELUM dialog (pola B-1072) agar klik kedua tidak membuka
      // dialog tandingan. MENGAKTIFKAN kembali tetap langsung tanpa
      // dialog: ia memulihkan layanan, bukan memutusnya.
      if (key.enabled) {
        const ok = await confirmModal({
          title: 'Nonaktifkan Kunci API?',
          message: `Nonaktifkan kunci "${key.name}"? Seluruh klien dan skrip yang memakainya akan langsung ditolak sampai kunci ini diaktifkan kembali.`,
          confirmText: 'Ya, Nonaktifkan',
          cancelText: 'Batal',
          danger: true,
        });
        if (!ok) return;
      }
      await api.apiKeys.toggle(key.id, !key.enabled);
      toast.success(
        key.enabled
          ? `Kunci API "${key.name}" dinonaktifkan. Klien yang memakainya akan ditolak sampai diaktifkan kembali.`
          : `Kunci API "${key.name}" diaktifkan kembali.`,
        key.enabled ? 'Kunci Nonaktif' : 'Kunci Aktif'
      );
      void queryClient.invalidateQueries({ queryKey: ['apiKeys'] });
    } catch (err: unknown) {
      toast.error('Gagal mengubah status kunci: ' + getErrorMessage(err));
    } finally {
      setTogglingKeyId(null);
    }
  };

  const handleDelete = async (key: APIKey) => {
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi — hapus kedua yang diminta selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua atas kunci yang sudah
    // terhapus (toast galat atas aksi yang operator kira berhasil).
    // Pola B-1050 (rotasi) di berkas yang sama.
    if (deletingKeyIdRef.current !== null) return;
    deletingKeyIdRef.current = key.id;
    setDeletingKeyId(key.id);
    try {
      const ok = await confirmModal({
        title: 'Hapus Kunci API Permanen?',
        message: `Hapus kunci "${key.name}" secara permanen? Tindakan ini tidak bisa dibatalkan: seluruh klien dan skrip yang memakainya akan langsung ditolak, dan kunci tidak bisa dipulihkan. Riwayat permintaan milik kunci ini tetap tersimpan. Untuk mematikan sementara tanpa menghapus, gunakan Nonaktifkan.`,
        confirmText: 'Ya, Hapus Permanen',
        cancelText: 'Batal',
        danger: true,
      });
      if (!ok) return;

      await api.apiKeys.remove(key.id);
      toast.success(`Kunci API "${key.name}" berhasil dihapus secara permanen.`, 'Kunci Dihapus');
      void queryClient.invalidateQueries({ queryKey: ['apiKeys'] });
    } catch (err: unknown) {
      toast.error('Gagal menghapus kunci: ' + getErrorMessage(err));
    } finally {
      deletingKeyIdRef.current = null;
      setDeletingKeyId(null);
    }
  };

  // Penjaga urutan untuk drawer scope (audit F7): respons getAllowed key
  // sebelumnya tidak boleh menimpa pilihan key yang sedang dibuka.
  const allowedReqRef = React.useRef(0);
  // FE-08 (issue #49): hasil mentah getAllowed terakhir untuk key
  // yang sedang dibuka — bahan penurunan ulang seleksi saat
  // scopeOptions berubah (lihat efek di bawah handleOpenAllowed).
  // Temuan Neon ronde 3 PR #53: ini WAJIB state, bukan ref — ref
  // tidak memicu render ulang, jadi efek penurunan ulang tidak
  // berjalan saat getAllowed selesai SESUDAH daftar model termuat,
  // dan resolveSelected basi (closure scopeOptions lama) menimpa
  // seleksi benar menjadi [] (= "Akses Bebas" + Simpan bisa
  // mencabut pembatasan kunci).
  const [allowedMentah, setAllowedMentah] = useState<{ model_ids: string[]; provider_ids: string[] } | null>(null);
  // Penanda operator sudah mengedit seleksi pada key yang SEDANG dibuka
  // (audit3 V-FF-04): penjaga urutan di atas hanya melindungi perpindahan
  // key; respons getAllowed yang terlambat untuk key yang sama dulu tetap
  // menimpa centang yang baru saja diubah operator.
  const allowedEditedRef = React.useRef(false);
  // Status MENYIMPAN khusus tombol Simpan drawer scope (V-FF-04): dulu
  // tombol itu menerima status MEMUAT (isLoadingAllowed/isLoadingModels),
  // jadi ia berputar selama data dimuat dan justru bebas diklik saat
  // penyimpanan berlangsung.
  const [isSavingAllowed, setIsSavingAllowed] = useState(false);
  // B-445: keadaan muat scope — kegagalan getAllowed adalah keadaan
  // galat tersendiri, bukan daftar kosong senyap.
  const [allowedError, setAllowedError] = useState<string | null>(null);
  const [isAllowedLoading, setIsAllowedLoading] = useState(false);

  // FE-08 (issue #49): penurunan seleksi scope dari hasil mentah
  // {model_ids, provider_ids} — diangkat ke tingkat komponen supaya
  // efek penurunan ulang reaktif memakai fungsi yang sama persis
  // dengan jalur buka awal.
  const resolveSelected = (modelsList: string[], providersList: string[]) => {
    // Pembatasan KHUSUS-penyedia (model kosong, provider terisi)
    // dulu berujung [] — seleksi tampil kosong dan menyimpan
    // drawer menghapus pembatasannya menjadi akses bebas. Kini
    // opsi dicocokkan dari sisi provider saja.
    if (modelsList.length === 0) {
      if (providersList.length === 0) return [];
      return scopeOptions
        .filter(
          (opt) =>
            opt.providerId !== '' &&
            (providersList.includes(opt.providerId) || providersList.includes(opt.providerName)),
        )
        .map((opt) => opt.id);
    }
    return scopeOptions
      .filter((opt) => {
        const modelMatches = modelsList.includes(opt.modelId) || modelsList.includes(opt.modelSlug);
        if (!modelMatches) return false;
        if (providersList.length === 0 || !opt.providerId) return true;
        return providersList.includes(opt.providerId) || providersList.includes(opt.providerName);
      })
      .map((opt) => opt.id);
  };

  // FE-08 (temuan Neon ronde 2 PR #53): penyedia pada hasil mentah
  // getAllowed yang tidak memiliki entri apa pun di scopeOptions
  // (penyedia belum mempunyai model terdaftar). Penyedia seperti ini
  // tidak tampil di drawer, jadi operator tidak bisa mencabut
  // pembatasannya dari sini — menyimpan drawer wajib
  // mempertahankannya, bukan menghapusnya diam-diam.
  const penyediaTakTerwakili = (providersList: string[]) =>
    providersList.filter(
      (pid) =>
        pid !== '' &&
        !scopeOptions.some((opt) => opt.providerId === pid || opt.providerName === pid),
    );

  const handleOpenAllowed = async (k: APIKey) => {
    const reqId = ++allowedReqRef.current;
    allowedEditedRef.current = false;
    setSelectedKey(k);
    setIsAllowedOpen(true);
    setScopeSearch('');
    setAllowedError(null);
    setIsAllowedLoading(true);

    const initialModels: string[] = k.allowed_models || k.model_ids || [];
    const initialProviders: string[] = k.allowed_providers || k.provider_ids || [];
    setAllowedMentah({ model_ids: initialModels, provider_ids: initialProviders });

    const awalScope = resolveSelected(initialModels, initialProviders);
    setSelectedScopeIds(awalScope);
    setPotretScopeIds(awalScope);

    try {
      const res = await api.apiKeys.getAllowed(k.id);
      // Buang respons basi: drawer sudah berpindah ke key lain.
      if (allowedReqRef.current !== reqId) return;
      // Hormati edit operator yang terjadi selagi memuat (V-FF-04).
      if (res) {
        // Turunkan ulang seleksi lewat EFEK (bukan resolveSelected di
        // sini): resolveSelected pada titik ini adalah closure dari
        // render saat drawer dibuka dan masih melihat scopeOptions
        // lama (balapan ronde 3) — menulis state mentah memicu efek
        // dengan closure segar yang menghitung dari nilai terbaru.
        // B-1235: potret mengikuti nilai tersimpan dari server
        // (efek menyetel potret bersama seleksi) — bukan edit operator.
        setAllowedMentah({
          model_ids: res.model_ids || [],
          provider_ids: res.provider_ids || [],
        });
      }
    } catch (err: unknown) {
      if (allowedReqRef.current !== reqId) return;
      // B-445: kegagalan getAllowed tampil sebagai keadaan galat —
      // tanpa penanda ini seleksi awal tampil seolah terukur kosong.
      setAllowedError(getErrorMessage(err));
    } finally {
      if (allowedReqRef.current === reqId) setIsAllowedLoading(false);
    }
  };

  // B-445: keadaan bersama drawer scope lewat keadaanMuat — daftar
  // model yang belum berhasil dimuat TIDAK BOLEH melahirkan klaim
  // kosong maupun scope kosong (= akses bebas) saat disimpan.
  const scopeSiap =
    !isModelsLoading && !isModelsError && !isAllowedLoading && allowedError == null;
  const keadaanScope = keadaanMuat({
    memuat: isModelsLoading || isAllowedLoading,
    gagal: isModelsError || allowedError != null,
    // Selama belum siap, jumlah dipaksa 0 agar data model yang ada
    // tidak menutupi keadaan galat/memuat seleksi scope (aturan
    // 'ada menang' hanya berlaku untuk data yang memang terukur).
    jumlah: scopeSiap ? scopeOptions.length : 0,
  });
  const galatScope =
    allowedError ??
    (isModelsError
      ? modelsError instanceof Error
        ? modelsError.message
        : 'Daftar model gagal dimuat.'
      : null);
  const handleRetryScope = () => {
    // FE-08 (issue #49): picu muat ulang model — penurunan ulang
    // seleksi terjadi reaktif lewat efek scopeOptions di bawah.
    // Temuan Codex pada PR ini: bila yang gagal adalah getAllowed
    // itu sendiri (allowedError terisi), memuat ulang model saja
    // tidak membersihkan galat dan drawer terkunci sampai ditutup.
    // Untuk jalur itu, jalankan ulang pembukaan drawer (getAllowed
    // dimuat segar dengan penjaga urutan yang sama).
    if (allowedError != null && selectedKey) {
      void handleOpenAllowed(selectedKey);
    }
    void refetchModels();
  };

  // FE-08 (issue #49): turunkan ulang seleksi dari hasil mentah
  // getAllowed setiap kali scopeOptions BERUBAH (model selesai
  // dimuat/dimuat ulang) ATAU hasil mentah berubah (getAllowed
  // selesai), selama drawer terbuka dan operator belum mengedit
  // seleksi sendiri (penjaga V-FF-04 tetap berlaku).
  // Temuan Neon ronde 3 PR #53: layout effect, bukan effect biasa
  // — penurunan seleksi harus mendarat dalam commit yang sama dengan
  // tampilnya daftar opsi; effect biasa menunda satu render sehingga
  // daftar sempat tampil dengan seleksi [] (= "Akses Bebas").
  React.useLayoutEffect(() => {
    if (!isAllowedOpen || allowedEditedRef.current) return;
    const mentah = allowedMentah;
    if (!mentah) return;
    const termuatScope = resolveSelected(mentah.model_ids, mentah.provider_ids);
    // Penjaga anti-putaran: scopeOptions bisa berganti identitas
    // tanpa berganti isi (mis. daftar model belum termuat — array
    // kosong baru tiap render). Menyetel state dengan array baru
    // yang isinya sama akan memicu render ulang tanpa akhir; jaga
    // identitas lama bila isi himpunannya sama.
    const samaIsi = (a: string[], b: string[]) =>
      a.length === b.length && a.every((x) => b.includes(x));
    setSelectedScopeIds((prev) => (samaIsi(prev, termuatScope) ? prev : termuatScope));
    setPotretScopeIds((prev) => (samaIsi(prev, termuatScope) ? prev : termuatScope));
    // resolveSelected membaca scopeOptions dari closure render ini;
    // efek memang harus berjalan ulang saat daftar itu berubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeOptions, isAllowedOpen, allowedMentah]);

  const handleSaveAllowed = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (isSavingAllowed) return;
    if (!selectedKey) return;
    // Penjaga lapis kedua di luar tombol nonaktif: jangan pernah
    // menurunkan scope dari daftar yang belum terukur.
    if (!scopeSiap) return;

    let modelIds: string[] = [];
    let providerIds: string[] = [];

    if (selectedScopeIds.length > 0) {
      const selectedOpts = scopeOptions.filter((opt) => selectedScopeIds.includes(opt.id));
      // Temuan Codex pada PR ini: scope KHUSUS-penyedia (model_ids
      // kosong di hasil mentah getAllowed) tidak boleh membeku jadi
      // allowlist model hari ini saat disimpan — model baru penyedia
      // itu besok akan ditolak AllowsModel. Penyedia yang mentahnya
      // khusus-penyedia DAN seluruh opsinya tetap terpilih disimpan
      // kembali sebagai provider_ids saja; sisanya mengikuti
      // serialisasi lama (model + penyedianya).
      const mentah = allowedMentah;
      const providerOnlyMentah =
        mentah && mentah.model_ids.length === 0 ? mentah.provider_ids : [];
      const utuhPerProvider = new Map<string, boolean>();
      for (const opt of scopeOptions) {
        if (!opt.providerId) continue;
        const prev = utuhPerProvider.get(opt.providerId) ?? true;
        utuhPerProvider.set(opt.providerId, prev && selectedScopeIds.includes(opt.id));
      }
      // Ronde 1 Neon PR #53: semantik khusus-penyedia hanya sah bila
      // berlaku bagi SELURUH seleksi. Backend menerapkan allowlist
      // model DAN penyedia secara konjungsi — payload campuran
      // (model_ids terisi sebagian) akan menolak diam-diam model
      // penyedia khusus-penyedia yang masih tercentang. Jadi: bila
      // semua opsi terpilih berasal dari penyedia yang mentahnya
      // khusus-penyedia dan utuh, simpan sebagai provider_ids saja;
      // seleksi campuran apa pun diserialkan eksplisit per model.
      const hanyaProvider = (opt: (typeof selectedOpts)[number]) =>
        opt.providerId !== '' &&
        (providerOnlyMentah.includes(opt.providerId) ||
          providerOnlyMentah.includes(opt.providerName)) &&
        utuhPerProvider.get(opt.providerId) === true;
      const seluruhnyaHanyaProvider =
        selectedOpts.length > 0 && selectedOpts.every(hanyaProvider);
      const modelSet = new Set<string>();
      const providerSet = new Set<string>();
      for (const opt of selectedOpts) {
        if (!seluruhnyaHanyaProvider) {
          modelSet.add(opt.modelId);
        }
        if (opt.providerId) providerSet.add(opt.providerId);
      }
      modelIds = Array.from(modelSet);
      providerIds = Array.from(providerSet);
    }

    // FE-08 (temuan Neon ronde 2 PR #53): pertahankan pembatasan
    // penyedia tak terwakili (lihat penyediaTakTerwakili) — tanpa ini
    // menyimpan drawer mencabutnya diam-diam, termasuk jalur seleksi
    // kosong hasil resolveSelected untuk penyedia tanpa model.
    const mentahSimpan = allowedMentah;
    if (mentahSimpan) {
      for (const pid of penyediaTakTerwakili(mentahSimpan.provider_ids)) {
        if (!providerIds.includes(pid)) providerIds.push(pid);
      }
    }

    setIsSavingAllowed(true);
    try {
      await api.apiKeys.setAllowed(selectedKey.id, {
        model_ids: modelIds,
        provider_ids: providerIds,
      });
      toast.success('Cakupan Hak Akses Kunci API berhasil diperbarui.', 'Cakupan Kunci Diperbarui');
      setIsAllowedOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['apiKeys'] });
    } catch (err: unknown) {
      toast.error('Gagal menyimpan cakupan yang diizinkan: ' + getErrorMessage(err));
    } finally {
      setIsSavingAllowed(false);
    }
  };

  const toggleScopeItem = (id: string) => {
    allowedEditedRef.current = true;
    setSelectedScopeIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllScopes = () => {
    allowedEditedRef.current = true;
    // Gabung (union), bukan ganti (audit3 V-FF-05): "Pilih Semua" pada hasil
    // filter dulu membuang pilihan dari filter sebelumnya.
    setSelectedScopeIds((prev) =>
      Array.from(new Set([...prev, ...filteredScopeOptions.map((opt) => opt.id)]))
    );
  };

  const handleDeselectAllScopes = () => {
    allowedEditedRef.current = true;
    setSelectedScopeIds([]);
  };

  // B-1235: penjaga tutup drawer cakupan — pilihan cakupan
  // di-resinkron dari kunci tersimpan setiap drawer dibuka, jadi
  // menutup drawer yang kotor membuang edit tanpa tanya. Kotor =
  // selectedScopeIds (sebagai himpunan) berbeda dari potret
  // cakupan tersimpan saat dibuka. Seluruh jalur tutup-batal
  // drawer (Batal/klik luar/X — jalur Esc dibuang oleh B-1522)
  // mengalir lewat prop onClose
  // APIKeyScopeDrawer yang dibungkus di sini; jalur simpan sukses
  // (handleSaveAllowed) menutup langsung tanpa penjaga.
  const scopeKotor =
    JSON.stringify([...selectedScopeIds].sort()) !==
    JSON.stringify([...potretScopeIds].sort());
  const mintaTutupScope = usePenjagaPerubahan(confirmModal, scopeKotor);
  useDaftarkanPemeriksaKotor(isAllowedOpen, scopeKotor);
  const handleCloseAllowed = () => {
    void mintaTutupScope(() => setIsAllowedOpen(false));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        description="Buat dan kelola kunci API untuk klien yang mengakses gateway, termasuk cakupan akses dan status aktifnya."
        actions={
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void refetch()}
              isLoading={isFetching}
              icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
              aria-label="Segarkan daftar kunci API"
              className="min-h-[44px] sm:min-h-[30px] min-w-[44px] sm:min-w-[30px]"
            />
            {/* B-1690: pola B-1665 (lihat Webhooks/Perutean) — saat
                daftar kosong, CTA EmptyState "Buat Kunci API Pertama"
                adalah satu-satunya CTA primer; tombol header tampil
                lagi saat ada isi atau muat gagal. Tombol Segarkan
                tetap tampil agar daftar kosong tetap bisa dimuat ulang. */}
            {(keys.length > 0 || (!isLoading && isError)) && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setIsCreateOpen(true)}
                icon={<Plus className="w-4 h-4" aria-hidden="true" />}
                className="w-full sm:w-auto justify-center font-semibold"
              >
                Buat Kunci API
              </Button>
            )}
          </div>
        }
      />

      {/* Filter & Toolbar */}
      {keys.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-bg-surface-1/40 p-3 sm:p-5 rounded-card border border-border/60">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 absolute left-3 top-3 text-text-muted" aria-hidden="true" />
            <input
              type="text"
              aria-label="Cari kunci API berdasarkan nama atau awalan kunci"
              placeholder="Cari kunci API…"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setJumlahTampil(25);
              }}
              className="input-ringkas w-full bg-bg-surface-2 border border-border rounded-nav pl-9 pr-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
            />
          </div>
          <div className="text-xs text-text-muted">
            {/* B-555: saat refetch gagal (isError) daftar lama
                dipertahankan React Query tetapi daftar di bawah
                bertukar ke QueryError — hitungan toolbar tidak
                boleh tetap definitif dari data basi; tampilkan
                penanda netral '—' pola B-518 sampai muatan
                berhasil lagi. */}
            Menampilkan{' '}
            <span className="text-text-primary font-medium">{isError ? '—' : kunciTampil.length}</span>{' '}
            dari <span className="text-text-primary font-medium">{isError ? '—' : keys.length}</span>{' '}
            kunci
          </div>
        </div>
      )}

      {/* Penanda daftar terpotong (sisa V-FF-28): kunci adalah daftar yang
          dirender; model adalah sumber pilihan pada formulir kunci;
          anggaran adalah sumber meter pada kartu kunci (FE-38). */}
      {keysData?.terpotong && <PeringatanDaftarTerpotong sumber="kunci API" className="mb-4" />}
      {modelsData?.terpotong && <PeringatanDaftarTerpotong sumber="model (pilihan pada formulir kunci)" className="mb-4" />}
      {budgetsData?.terpotong && <PeringatanDaftarTerpotong sumber="anggaran (meter kartu kunci)" className="mb-4" />}

      {/* B-558: penanda gagal-muat anggaran yang persisten (pola
          B-554). Cabang muat-awal gagal tidak melahirkan meter sama
          sekali — tanpa penanda ini kartu kunci beranggaran tak
          terbedakan dari kartu tanpa anggaran; cabang refetch gagal
          ditandai per kartu lewat prop budgetGagal di bawah.
          B-572: teks spanduk memakai rumusan yang akurat di kedua
          cabang — meter TIDAK menampilkan angka terakhir saat
          refetch gagal (bukan "memakai data terakhir"). */}
      {isBudgetsError && (
        <div
          role="alert"
          className="mb-4 p-4 rounded-lg text-xs flex items-start gap-2.5 border bg-amber-500/10 text-amber-300 border-amber-500/30"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
          <div className="flex-1">
            Anggaran gagal dimuat: meter anggaran pada kartu tidak menampilkan angka terakhir
            (atau tidak tampil bila belum pernah termuat), bukan keadaan terukur saat ini.
          </div>
        </div>
      )}

      {/* B-1002: pengumum live sopan JUMLAH hasil pencarian —
          pola B-970 di Requests: daftar hasil sendiri bukan live
          region (mengumumkan seluruh daftar akan bising), yang
          diumumkan hanya perubahan hitungannya lewat role="status"
          + aria-live="polite" sr-only. */}
      <span role="status" aria-live="polite" className="sr-only">
        {isLoading
          ? 'Memuat daftar kunci API…'
          : isError
            ? 'Daftar kunci API gagal dimuat.'
            : `${kunciTampil.length} kunci API ditampilkan.`}
      </span>

      {isError ? (
        <QueryError
          message={error instanceof Error ? error.message : 'Daftar kunci API tidak tersedia.'}
          onRetry={() => void refetch()}
        />
      ) : isLoading ? (
        // W3-13: skeleton baris divide-y meniru daftar final
        // (APIKeyCard adalah baris, bukan kartu grid).
        <div className="divide-y divide-border/60 border-y border-border/60 animate-pulse" role="status" aria-label="Memuat daftar kunci API">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="py-4 space-y-3">
              <div className="flex items-center gap-3">
                <Skeleton className="w-5 h-5 shrink-0" />
                <div className="space-y-2 flex-1">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-3 w-36" />
                </div>
                <Skeleton className="h-5 w-14 shrink-0" />
              </div>
              <Skeleton className="h-3 w-2/3" />
              <div className="space-y-2">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-3/4" />
              </div>
              <div className="flex justify-between">
                <Skeleton className="h-8 w-24" />
                <Skeleton className="h-8 w-20" />
              </div>
            </div>
          ))}
        </div>
      ) : keys.length === 0 ? (
        <EmptyState
          icon={<KeyRound className="w-6 h-6" aria-hidden="true" />}
          title="Belum Ada Kunci API Klien"
          description="Buat kunci API pertama untuk menghubungkan editor atau aplikasi Anda (Cursor, Cline, Open WebUI, LibreChat, atau skrip personal) ke Route-X Gateway."
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsCreateOpen(true)}
              icon={<Plus className="w-4 h-4" aria-hidden="true" />}
              className="min-h-[44px] px-5 font-semibold mx-auto"
            >
              Buat Kunci API Pertama
            </Button>
          }
        />
      ) : filteredKeys.length === 0 ? (
        <Card bodyClassName="p-8 text-center text-xs text-text-muted">
          Tidak ada kunci API yang cocok dengan &quot;{searchQuery}&quot;.
        </Card>
      ) : (
        <>
          <div className="divide-y divide-border/60 border-y border-border/60">
            {kunciTampil.map((k) => (
              <APIKeyCard
                key={k.id}
                apiKey={k}
                onOpenAllowed={handleOpenAllowed}
                onRotate={handleRotate}
                onToggleEnabled={handleToggleEnabled}
                onDelete={handleDelete}
                budget={budgetByKeyId.get(k.id)}
                budgetGagal={isBudgetsError}
                isToggling={togglingKeyId === k.id}
                isRotating={rotatingKeyId === k.id}
                isDeleting={deletingKeyId === k.id}
              />
            ))}
          </div>
          {/* R-08: tombol muat bertahap — pola yang sama seperti
              Permintaan/Log Audit (25 per muat). */}
          {kunciTampil.length < filteredKeys.length && (
            <div className="pt-4 flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setJumlahTampil((n) => n + 25)}
              >
                Muat Lebih Banyak…
              </Button>
            </div>
          )}
        </>
      )}

      {/* Drawer Pembuatan Kunci Baru */}
      <CreateAPIKeyDrawer
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSubmit={handleCreateSubmit}
        isSubmitting={isSubmittingCreate}
      />

      {/* Modal Penampilan Kunci Mentah */}
      <APIKeyRevealModal
        rawKey={createdRawKey}
        onClose={() => setCreatedRawKey(null)}
      />

      {/* Drawer Hak Akses Scope (Model & Provider) */}
      <APIKeyScopeDrawer
        isOpen={isAllowedOpen}
        onClose={handleCloseAllowed}
        selectedKey={selectedKey}
        scopeOptions={scopeOptions}
        filteredScopeOptions={filteredScopeOptions}
        selectedScopeIds={selectedScopeIds}
        scopeSearch={scopeSearch}
        setScopeSearch={setScopeSearch}
        onToggleScopeItem={toggleScopeItem}
        onSelectAll={handleSelectAllScopes}
        onDeselectAll={handleDeselectAllScopes}
        onSave={handleSaveAllowed}
        isLoading={isSavingAllowed}
        keadaanScope={keadaanScope}
        galatScope={galatScope}
        onRetryScope={handleRetryScope}
        simpanNonaktif={!scopeSiap}
        penyediaTakTerwakili={
          isAllowedOpen && scopeSiap && allowedMentah
            ? penyediaTakTerwakili(allowedMentah.provider_ids)
            : []
        }
      />
    </div>
  );
};
