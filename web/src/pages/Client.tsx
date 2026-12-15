import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Laptop,
  KeyRound,
  Copy,
  Check,
  ExternalLink,
  ShieldAlert,
  FileCode,
  Plus,
  RefreshCw,
  Search,
  AlertCircle,
} from 'lucide-react';
import { api } from '../api/client';
import { Button } from '../components/common/Button';
import { Checkbox } from '../components/common/Checkbox';
import { Modal } from '../components/common/Modal';
import { Select } from '../components/common/Select';
import { PageHeader } from '../components/common/PageHeader';
import { QueryError } from '../components/common/QueryError';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { Skeleton } from '../components/common/Skeleton';
import { PeringatanDaftarTerpotong } from '../components/common/PeringatanDaftarTerpotong';
import { useToast } from '../context/ToastContext';
import { copyTextToClipboard } from '../utils/clipboard';
import { getErrorMessage } from '../utils/error';
import { parseJumlahUsd } from '../utils/money';
import { formatTanggal } from '../lib/formatWaktu';
import { keadaanMuat } from '../lib/keadaanMuat';
import { usePenjagaPerubahan } from '../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../lib/useDaftarkanPemeriksaKotor';
import { statusKlien } from '../lib/statusKunci';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';
import type { APIKey, BreakdownItem, Budget, CLITool, Model } from '../types';
import { getToolCompleteSnippet } from '../components/cli/types';
import { CLIExportModal } from '../components/cli/CLIExportModal';
import {
  APIKeyCard,
  CreateAPIKeyDrawer,
  APIKeyRevealModal,
  APIKeyScopeDrawer,
  type ScopeOption,
} from '../components/apikeys';

// B-1639: halaman Client — orientasi klien LUAR server (laptop/PC),
// dipisah dari Integrasi CLI (murni Server Host) atas keputusan Arpay
// 23 Nov 2026. B-1640 (keputusan Arpay 23 Nov 2026 ±19:32 WITA):
// halaman ini menjadi pusat PENGELOLAAN klien — daftar kunci API
// terkelompok per pemilik dengan scope model/penyedia, batas, dan
// info pemakaiannya — sedangkan alur setup B-1639 turun menjadi
// lipatan "Hubungkan Perangkat Baru". Panel penjelasan lama dibuang
// atas permintaan Arpay (mengulang subtitel; peringatan kuncinya
// tetap di dalam lipatan wizard). Lapisan penyajian murni: tidak ada
// perilaku endpoint/DTO yang diubah; jalur ubah/cabut memakai
// endpoint kunci yang sudah ada.
// B-1644 (paket review UI Client, persetujuan Arpay 24 Nov 2026):
// siklus hidup kunci dilengkapi di halaman ini — sakelar
// aktif/nonaktif + Putar Kunci memakai endpoint toggle/rotate yang
// sama dengan halaman Kunci API (pola konfirmasi meniru halaman
// itu); penanda dorman (>30 hari) dan kedaluwarsa dini (≤7 hari)
// diturunkan dari field yang sudah ada; "Cabut" dipisah ke ujung
// kanan baris aksi; footer modal Ubah rata kanan; tombol aksi
// halaman dipatok 44px di semua lebar (mengalahkan sm:min-h-[38px]
// bawaan Button khusus halaman ini); teks peringatan wizard dipecah
// konsekuensi + tindakan.
interface KunciTerpilih {
  id: string;
  name: string;
  raw: string;
}

// Konsolidasi Client (6 Des 2026): status kunci 4 keadaan,
// ringkasan batas, dan catatan dorman kini hidup di lib/statusKunci
// — satu sumber kebenaran yang dipakai halaman ini dan APIKeyCard.
// Peringatan kedaluwarsa dini hidup sebagai lencana "Sisa N hari"
// di APIKeyCard (helper prosa lamanya dihapus ronde 1).

// Keadaan formulir ubah: semua angka sebagai string ('' = kosong).
interface FormUbah {
  nama: string;
  rps: string;
  rpm: string;
  tpm: string;
  reqHarian: string;
  reqBulanan: string;
  tokenHarian: string;
  tokenBulanan: string;
  ip: string;
  kedaluwarsa: string;
}

const formUbahDariKunci = (k: APIKey): FormUbah => ({
  nama: k.name,
  rps: k.rate_limit_rps ? String(k.rate_limit_rps) : '',
  rpm: k.rate_limit_rpm ? String(k.rate_limit_rpm) : '',
  tpm: k.rate_limit_tpm ? String(k.rate_limit_tpm) : '',
  reqHarian: k.daily_request_limit ? String(k.daily_request_limit) : '',
  reqBulanan: k.monthly_request_limit ? String(k.monthly_request_limit) : '',
  tokenHarian: k.daily_token_limit ? String(k.daily_token_limit) : '',
  tokenBulanan: k.monthly_token_limit ? String(k.monthly_token_limit) : '',
  ip: (k.ip_allowlist || []).join('\n'),
  // B-1652: expires_at dari backend adalah RFC3339 UTC, sedangkan dua
  // input kedaluwarsa bekerja dalam zona waktu LOKAL perangkat (sesuai
  // teks petunjuknya) — semai dengan mengonversi ke tanggal + jam
  // lokal, BUKAN memotong string UTC (selisihnya sejauh offset zona).
  kedaluwarsa: semaiKedaluwarsaLokal(k.expires_at),
});

// Konversi RFC3339 (UTC) -> "TTTT-BB-HHTJJ:MM" waktu lokal perangkat
// untuk menyemai form Ubah; string kosong bila tak ada kedaluwarsa.
const semaiKedaluwarsaLokal = (iso?: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export const Client: React.FC = () => {
  const { toast, confirmModal } = useToast();
  const { t, tJamak, bahasa } = useBahasa();
  // B-1654(c): id stabil untuk asosiasi label wizard + petunjuk
  // kedaluwarsa (aria-describedby kedua input).
  const idPilihKunciLama = useId();
  const idPetunjukKedaluwarsa = useId();
  const [keys, setKeys] = useState<APIKey[]>([]);
  const [tools, setTools] = useState<CLITool[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [pemakaian, setPemakaian] = useState<Map<string, BreakdownItem>>(new Map());
  const [loading, setLoading] = useState(true);
  // Blacksmith ronde 4 PR #170: galat muat disimpan mentah
  // ({ galat }), diterjemahkan saat render (pola Settings) agar
  // mengikuti saklar bahasa; cek null untuk retry/simpan tetap.
  const [loadError, setLoadError] = useState<{ galat: unknown } | null>(null);
  const [sumberGagal, setSumberGagal] = useState<KunciBahasa[]>([]);
  // Konsolidasi Client (6 Des 2026): penanda terpotong per sumber
  // (FE-38) + keadaan model khusus untuk drawer cakupan.
  const [keysTerpotong, setKeysTerpotong] = useState(false);
  const [modelsTerpotong, setModelsTerpotong] = useState(false);
  const [budgetsTerpotong, setBudgetsTerpotong] = useState(false);
  const [modelsGagal, setModelsGagal] = useState(false);
  const [budgetsGagal, setBudgetsGagal] = useState(false);
  // Ronde 2 PR #61 (temuan Neon #1 / Codex P1): keadaan pemuatan
  // katalog model + perkakas — tanpa ini drawer cakupan bisa
  // disimpan dengan scopeOptions=[] (= akses bebas) selagi model
  // masih memuat, dan cuplikan perkakas mengklaim gagal padahal
  // katalognya belum selesai dimuat.
  const [modelsLoading, setModelsLoading] = useState(true);
  const [toolsLoading, setToolsLoading] = useState(true);
  // Codex P2: baris pemakaian hanya sesudah breakdown BERHASIL —
  // nilai awal false (bukan turunan sumberGagal) agar kartu tidak
  // menampilkan "Belum ada pemakaian" untuk data yang belum terukur.
  const [pemakaianTermuat, setPemakaianTermuat] = useState(false);
  // Neon #4c: token urutan loadData — respons lambat dari panggilan
  // lama dibuang bila Segarkan diklik ulang sebelum selesai.
  const loadReqRef = useRef(0);

  // Konsolidasi Client: pencarian + muat bertahap daftar (pola
  // halaman Kunci API lama — 25 kartu per muat, R-08).
  const [searchQuery, setSearchQuery] = useState('');
  const [jumlahTampil, setJumlahTampil] = useState(25);

  // Konsolidasi Client: drawer pembuatan kunci kanonik
  // (CreateAPIKeyDrawer) + modal tampil kunci mentah.
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);

  // Konsolidasi Client: drawer cakupan (APIKeyScopeDrawer kanonik) —
  // keadaan mesinnya dipindah utuh dari halaman Kunci API lama
  // (penjaga urutan getAllowed, potret B-1235, FE-08).
  const [isAllowedOpen, setIsAllowedOpen] = useState(false);
  const [selectedKey, setSelectedKey] = useState<APIKey | null>(null);
  const [selectedScopeIds, setSelectedScopeIds] = useState<string[]>([]);
  const [potretScopeIds, setPotretScopeIds] = useState<string[]>([]);
  const [scopeSearch, setScopeSearch] = useState('');
  const [allowedMentah, setAllowedMentah] = useState<{ model_ids: string[]; provider_ids: string[] } | null>(null);
  const [isSavingAllowed, setIsSavingAllowed] = useState(false);
  const [allowedError, setAllowedError] = useState<{ galat: unknown } | null>(null);
  const [isAllowedLoading, setIsAllowedLoading] = useState(false);
  const allowedReqRef = useRef(0);
  const allowedEditedRef = useRef(false);

  // Lipatan wizard "Hubungkan Perangkat Baru" (B-1640): bawaan
  // tertutup — isi utama halaman adalah daftar klien di bawah.
  const [wizardTerbuka, setWizardTerbuka] = useState(false);

  // Langkah kunci wizard: 'baru' (bawaan yang disarankan) atau 'lama'
  // (pilihan eksplisit atas kunci aktif yang sudah ada).
  const [modeKunci, setModeKunci] = useState<'baru' | 'lama'>('baru');
  const [namaPerangkat, setNamaPerangkat] = useState('');
  const [tambahModelsRead, setTambahModelsRead] = useState(false);
  const [membuatKunci, setMembuatKunci] = useState(false);
  const [idKunciLama, setIdKunciLama] = useState('');
  const [tempelRaw, setTempelRaw] = useState('');
  const [kunciTerpilih, setKunciTerpilih] = useState<KunciTerpilih | null>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // B-1865: timer gulir wizard (50ms) — dibatalkan saat unmount agar
  // tidak menyala sesudah lingkungan uji dirobohkan (unhandled error flaky).
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // B-1865 ronde 2 (tinjauan Sonnet PR #85): penanda komponen masih
  // terpasang — handler async yang menjadwalkan timer SESUDAH await
  // wajib memeriksanya, karena cleanup unmount bisa sudah berjalan
  // selama await itu; timer yang dijadwalkan sesudahnya tidak akan
  // pernah dibatalkan dan menyala di komponen yang sudah mati.
  const terpasangRef = useRef(true);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  // Formulir ubah klien (B-1640). Konsolidasi Client (6 Des 2026):
  // cakupan model/penyedia TIDAK lagi diedit dari modal ini —
  // APIKeyScopeDrawer adalah pemilih cakupan kanonik tunggal
  // (duplikasi logika scope dihapus); modal Ubah mengurus nama,
  // batas, IP, dan kedaluwarsa saja.
  const [kunciUbah, setKunciUbah] = useState<APIKey | null>(null);
  const [formUbah, setFormUbah] = useState<FormUbah | null>(null);
  const [potretUbah, setPotretUbah] = useState<FormUbah | null>(null);
  const [menyimpanUbah, setMenyimpanUbah] = useState(false);

  // Penjaga anti cabut ganda (pola B-1072 halaman Kunci API).
  const deletingKeyIdRef = useRef<string | null>(null);
  const [deletingKeyId, setDeletingKeyId] = useState<string | null>(null);

  // Penjaga anti putar/sakelar ganda (B-1644, pola yang sama).
  const rotatingKeyIdRef = useRef<string | null>(null);
  const [rotatingKeyId, setRotatingKeyId] = useState<string | null>(null);
  const [togglingKeyId, setTogglingKeyId] = useState<string | null>(null);

  const publicBaseURL = useMemo(() => {
    if (typeof window !== 'undefined') {
      return window.location.origin;
    }
    return 'http://localhost:8080';
  }, []);

  const muatDaftarKunci = async () => {
    const segar = await api.apiKeys.listAll().catch(() => null);
    if (segar) {
      setKeys(segar.items || []);
      setKeysTerpotong(!!segar.terpotong);
    }
    return segar;
  };

  // Neon #4b: pemulihan per sumber menghapus labelnya dari
  // sumberGagal — banner generik tidak menempel dengan info basi.
  const hapusGagal = (label: KunciBahasa) =>
    setSumberGagal((prev) => prev.filter((x) => x !== label));

  const muatAnggaran = async () => {
    const segar = await api.budgets.listAll().catch(() => null);
    if (segar) {
      setBudgets(segar.items || []);
      setBudgetsTerpotong(!!segar.terpotong);
      setBudgetsGagal(false);
      hapusGagal('client.sumberAnggaran');
    } else {
      setBudgetsGagal(true);
    }
    return segar;
  };

  const muatModel = async () => {
    setModelsLoading(true);
    const segar = await api.models.listAll().catch(() => null);
    setModelsLoading(false);
    if (segar) {
      setModels(segar.items || []);
      setModelsTerpotong(!!segar.terpotong);
      setModelsGagal(false);
      hapusGagal('client.sumberModel');
    } else {
      setModelsGagal(true);
    }
    return segar;
  };

  // Konsolidasi Client (6 Des 2026): pemuatan PROGRESIF — daftar
  // kunci tampil begitu sumber kuncinya selesai, tanpa menunggu
  // model/katalog/anggaran/pemakaian (perilaku per-query halaman
  // Kunci API lama; monolit allSettled lama menahan seluruh halaman
  // di sumber paling lambat, dan drawer cakupan tidak bisa dibuka
  // selagi model masih memuat — balapan FE-08 ronde 3).
  const loadData = async () => {
    loadReqRef.current += 1;
    const req = loadReqRef.current;
    setLoading(true);
    setModelsLoading(true);
    setToolsLoading(true);
    setSumberGagal([]);
    const catatGagal = (label: KunciBahasa) =>
      setSumberGagal((prev) => (prev.includes(label) ? prev : [...prev, label]));

    // Lemparan sinkron saat MEMBANGUN rantai (namespace api tidak
    // berbentuk seperti yang diharapkan) harus masuk jalur gagal
    // per-sumber yang sama, bukan menolak loadData utuh.
    const mulai = <T,>(fn: () => Promise<T>): Promise<T> => {
      try {
        return fn();
      } catch (err) {
        return Promise.reject(err);
      }
    };

    const kunciP = mulai(() => api.apiKeys.listAll())
      .then((res) => {
        if (loadReqRef.current !== req) return;
        setKeys(res?.items || []);
        setKeysTerpotong(!!res?.terpotong);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (loadReqRef.current !== req) return;
        catatGagal('client.sumberKunciApi');
        // Pesan galat nyata tampil di QueryError (paritas halaman
        // Kunci API lama, B-555) — bukan teks generik yang menelan
        // penyebabnya.
        setLoadError({ galat: err });
      })
      .finally(() => {
        if (loadReqRef.current === req) setLoading(false);
      });

    const cliP = mulai(() => api.cli.detected())
      .then((res) => {
        if (loadReqRef.current !== req) return;
        if (res) setTools(res.tools || []);
        else catatGagal('client.sumberKatalogPerkakas');
      })
      .catch(() => {
        if (loadReqRef.current !== req) return;
        catatGagal('client.sumberKatalogPerkakas');
      })
      .finally(() => {
        if (loadReqRef.current === req) setToolsLoading(false);
      });

    const modelsP = mulai(() => api.models.listAll())
      .then((res) => {
        if (loadReqRef.current !== req) return;
        setModels(res?.items || []);
        setModelsTerpotong(!!res?.terpotong);
        setModelsGagal(false);
      })
      .catch(() => {
        if (loadReqRef.current !== req) return;
        catatGagal('client.sumberModel');
        setModelsGagal(true);
      })
      .finally(() => {
        if (loadReqRef.current === req) setModelsLoading(false);
      });

    const budgetsP = mulai(() => api.budgets.listAll())
      .then((res) => {
        if (loadReqRef.current !== req) return;
        setBudgets(res?.items || []);
        setBudgetsTerpotong(!!res?.terpotong);
        setBudgetsGagal(false);
      })
      .catch(() => {
        if (loadReqRef.current !== req) return;
        catatGagal('client.sumberAnggaran');
        setBudgetsGagal(true);
      });

    const pakaiP = mulai(() => api.observability.breakdown('api_key', '24h'))
      .then((res) => {
        if (loadReqRef.current !== req) return;
        const peta = new Map<string, BreakdownItem>();
        for (const item of res?.items || []) peta.set(item.id, item);
        setPemakaian(peta);
        setPemakaianTermuat(true);
      })
      .catch(() => {
        if (loadReqRef.current !== req) return;
        catatGagal('client.sumberPemakaian');
        setPemakaianTermuat(false);
      });

    await Promise.allSettled([kunciP, cliP, modelsP, budgetsP, pakaiP]);
  };

  useEffect(() => {
    terpasangRef.current = true;
    void loadData();
    return () => {
      terpasangRef.current = false;
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCopy = async (text: string, key: string) => {
    if (!text) {
      toast.error(t('client.tidakAdaTeksDisalin'), t('client.tidakAdaTeksJudul'));
      return;
    }
    try {
      await copyTextToClipboard(text);
      // B-1865 ronde 3 (saran Sonnet ronde 2 PR #85): keluarga race
      // yang sama — timer salin dijadwalkan sesudah await; bila
      // halaman sudah dilepas selama penyalinan, jangan jadwalkan
      // timer yang tidak akan pernah dibatalkan cleanup.
      if (!terpasangRef.current) return;
      setCopiedKey(key);
      toast.success(t('client.teksBerhasilDisalin'), t('client.disalinJudul'));
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedKey(null), 2000);
    } catch (err: unknown) {
      toast.error(t('umum.gagalMenyalin', { pesan: err instanceof Error ? err.message : String(err) }));
    }
  };

  const handleBuatKunci = async () => {
    const nama = namaPerangkat.trim();
    if (!nama) {
      toast.error(t('client.labelPerangkatKosong'), t('client.labelKosongJudul'));
      return;
    }
    if (membuatKunci) return;
    setMembuatKunci(true);
    try {
      const scopes = tambahModelsRead ? ['inference', 'models:read'] : ['inference'];
      const res = await api.apiKeys.create({ name: nama, scopes });
      const raw = res.raw_key || '';
      setKunciTerpilih({ id: res.key?.id || '', name: res.key?.name || nama, raw });
      toast.success(
        t('client.kunciPerangkatDibuatPesan', { nama }),
        t('client.kunciPerangkatDibuatJudul'),
      );
      // Segarkan daftar kunci agar kunci baru tampil juga sebagai
      // kartu klien di daftar bawah.
      await muatDaftarKunci();
    } catch (err: unknown) {
      toast.error(
        t('client.gagalMembuatKunciPesan', { pesan: err instanceof Error ? err.message : String(err) }),
        t('client.gagalMembuatKunciJudul'),
      );
    } finally {
      setMembuatKunci(false);
    }
  };

  const pilihKunciLama = (id: string) => {
    setIdKunciLama(id);
    const k = keys.find((x) => x.id === id);
    if (!k) {
      setKunciTerpilih(null);
      return;
    }
    // Kunci lama TIDAK membawa nilai mentah dari daftar — pengguna
    // menempel salinannya sendiri bila punya; tanpa itu cuplikan
    // memakai penanda tempat yang harus diganti di laptop.
    setTempelRaw('');
    setKunciTerpilih({ id: k.id, name: k.name, raw: k.raw_key || '' });
  };

  const rawDipakai = kunciTerpilih?.raw || '';
  const kunciAktif = useMemo(() => keys.filter((k) => statusKlien(k) === 'Aktif'), [keys]);

  // B-1747: Ekspor Cepat memakai variabel yang benar-benar dibaca
  // perkakas (ANTHROPIC_API_KEY / OPENAI_API_KEY) — variabel lama
  // ROUTEX_API_KEY tidak dibaca perkakas mana pun. Satu-satunya
  // sumber perintah: blok tampilan merender konstanta ini juga,
  // agar yang terlihat selalu sama dengan yang disalin.
  // Ronde 2 PR #55 temuan #7: OPENAI_BASE_URL ikut diekspor —
  // dibaca Qwen Code (tools.go:188), SDK resmi OpenAI, dan
  // QuickStartGuide; OPENAI_API_BASE saja tidak cukup untuk
  // perkakas-perkakas itu.
  const perintahSatuBaris = `export ANTHROPIC_BASE_URL="${publicBaseURL}"\nexport ANTHROPIC_API_KEY="${rawDipakai || t('cli.placeholderKunciApiRoutex')}"\nexport OPENAI_API_BASE="${publicBaseURL}/v1"\nexport OPENAI_BASE_URL="${publicBaseURL}/v1"\nexport OPENAI_API_KEY="${rawDipakai || t('cli.placeholderKunciApiRoutex')}"`;

  // Konsolidasi Client (6 Des 2026): pengelompokan per pemilik
  // DIHAPUS sebagai struktur permanen (keputusan Opsi A — daftar
  // datar; pemilik menjadi atribut + filter opsional hanya bila
  // ≥2 pemilik, fase P4). Meter anggaran per kunci dipetakan dari
  // entitas Budget scope 'api_key' (pola halaman Kunci API lama,
  // B-558: hanya anggaran aktif & valid yang dipetakan).
  const budgetByKeyId = useMemo(() => {
    const map = new Map<
      string,
      { spentUsd: number; limitUsd: number; periodLabel: string; thresholdPct: number }
    >();
    for (const b of budgets) {
      if (b.scope !== 'api_key' || !b.scope_id || !b.enabled || map.has(b.scope_id)) continue;
      const limitUsd = parseFloat(b.max_spend_usd || b.limit_usd || '');
      const spentUsd = parseFloat(b.spent_usd || '');
      if (!Number.isFinite(limitUsd) || limitUsd <= 0 || !Number.isFinite(spentUsd)) continue;
      map.set(b.scope_id, {
        spentUsd,
        limitUsd,
        periodLabel:
          // FE-24: 'total' bukan 'Bulanan' — pagu seumur anggaran.
          b.period === 'daily'
            ? t('client.periodeHarian')
            : b.period === 'weekly'
              ? t('client.periodeMingguan')
              : b.period === 'total'
                ? t('client.periodeTotal')
                : t('client.periodeBulanan'),
        thresholdPct: b.alert_threshold ?? b.alert_threshold_pct ?? 80,
      });
    }
    return map;
    // bahasa: label periode ikut saklar bahasa.
  }, [budgets, bahasa]);

  const filteredKeys = useMemo(() => {
    if (!searchQuery.trim()) return keys;
    const q = searchQuery.toLowerCase().trim();
    return keys.filter(
      (k) =>
        k.name.toLowerCase().includes(q) ||
        k.masked_key.toLowerCase().includes(q),
    );
  }, [keys, searchQuery]);

  // R-08: irisan yang benar-benar dirender (muat bertahap 25).
  const kunciTampil = filteredKeys.slice(0, jumlahTampil);


  // --- Aksi kartu: Paket Penyiapan membuka lipatan wizard dan memilih
  // kunci itu sebagai kunci lama (alur B-1639 utuh).
  const bukaPaketSetup = (k: APIKey) => {
    // B-1746: paket penyiapan hanya bermakna untuk kunci Aktif —
    // kunci Nonaktif tidak ada di opsi Select (kunciAktif = enabled)
    // sehingga memilihnya menampilkan fallback UUID mentah, dan
    // kunci Kedaluwarsa sudah mati walau masih enabled.
    if (statusKlien(k) !== 'Aktif') return;
    setWizardTerbuka(true);
    setModeKunci('lama');
    pilihKunciLama(k.id);
    // B-1865: timer dicatat di ref agar dibatalkan saat unmount.
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      document.getElementById('wizard-klien')?.scrollIntoView({ behavior: 'smooth' });
    }, 50);
  };

  // --- Aksi kartu: Cabut = DELETE permanen (satu-satunya aksi
  // terminal yang ada; pola konfirmasi jujur halaman Kunci API).
  const handleCabut = async (k: APIKey) => {
    if (deletingKeyIdRef.current !== null) return;
    deletingKeyIdRef.current = k.id;
    setDeletingKeyId(k.id);
    // B-1673: kunci yang SUDAH dicabut (mis. sisa putaran) tidak
    // "dicabut" dua kali — aksi terminalnya adalah menghapus
    // catatan permanen, dan kata konfirmasinya menyebut itu.
    const sudahDicabut = statusKlien(k) === 'Dicabut';
    try {
      const ok = await confirmModal({
        title: sudahDicabut ? t('client.hapusPermanenKunciJudul') : t('client.cabutKunciJudul'),
        message: sudahDicabut
          ? t('client.hapusCatatanKunciPesan', { nama: k.name })
          : t('client.cabutKunciPesan', { nama: k.name }),
        confirmText: sudahDicabut ? t('client.yaHapusPermanen') : t('client.yaCabutPermanen'),
        cancelText: t('umum.batal'),
        danger: true,
      });
      if (!ok) return;
      await api.apiKeys.remove(k.id);
      toast.success(
        sudahDicabut
          ? t('client.catatanKunciDihapusPesan', { nama: k.name })
          : t('client.kunciDicabutPesan', { nama: k.name }),
        sudahDicabut ? t('client.catatanDihapusJudul') : t('client.kunciDicabutJudul'),
      );
      if (kunciTerpilih?.id === k.id) setKunciTerpilih(null);
      await muatDaftarKunci();
    } catch (err: unknown) {
      toast.error(
        t(sudahDicabut ? 'client.gagalMenghapusCatatanPesan' : 'client.gagalMencabutKunciPesan', {
          pesan: err instanceof Error ? err.message : String(err),
        }),
        sudahDicabut ? t('client.gagalMenghapusJudul') : t('client.gagalMencabutJudul'),
      );
    } finally {
      deletingKeyIdRef.current = null;
      setDeletingKeyId(null);
    }
  };

  // --- Aksi kartu: Putar Kunci (B-1644) = rotate endpoint yang sama
  // dengan halaman Kunci API. Nilai baru tampil SATU KALI lewat
  // paket penyiapan: wizard dibuka dengan kunci ini terpilih dan nilai
  // mentah barunya, menutup alur "salinan kunci lama hilang" yang
  // dulu buntu ke cabut + buat baru.
  const handlePutar = async (k: APIKey) => {
    if (rotatingKeyIdRef.current !== null) return;
    rotatingKeyIdRef.current = k.id;
    setRotatingKeyId(k.id);
    try {
      const ok = await confirmModal({
        title: t('client.putarKunciJudul'),
        message: t('client.putarKunciPesan', { nama: k.name }),
        confirmText: t('client.yaPutarKunci'),
        cancelText: t('umum.batal'),
        danger: true,
      });
      if (!ok) return;
      const res = await api.apiKeys.rotate(k.id);
      const raw = res.raw_key || '';
      // Ronde 2 PR #55 temuan #6: segarkan daftar DULU sebelum
      // wizard dibuka — id kunci baru harus sudah ada di keys /
      // kunciAktif saat Select dirender, bukan sesudahnya. Bila
      // penyegaran gagal (segar null), sisipkan kunci baru ke
      // daftar lokal agar wizard tidak jatuh ke fallback.
      const segar = await muatDaftarKunci();
      if (!segar && res.key) {
        setKeys((sebelum) => [
          ...sebelum.filter((x) => x.id !== res.key!.id),
          res.key!,
        ]);
      }
      // Ronde 2 PR #55 temuan #4: rotasi MEMPERTAHANKAN status
      // backend (internal/database/repo/keys/mutate.go: statusBaru
      // diwarisi; expires_at juga) — kunci baru dari kunci
      // Nonaktif/Kedaluwarsa mewarisi status itu dan TIDAK masuk
      // opsi Select. Jangan pasang id-nya ke Select (jatuh ke
      // fallback nilai tak terdaftar, persis bug B-1745): biarkan
      // Select di placeholder, tetapi wizard tetap dibuka agar
      // nilai mentah — yang hanya tampil sekali — tetap terlihat.
      // Ronde 4 PR #55: arahan di pemberitahuan dibedakan menurut
      // status yang diwarisi — kartu Kedaluwarsa TIDAK punya sakelar
      // (bisaDisakelar hanya Aktif/Nonaktif), jadi "aktifkan dari
      // kartunya" tidak bisa dijalankan; arahannya perpanjang/hapus
      // tanggal kedaluwarsa lewat tombol Ubah di kartu itu.
      const statusBaru = res.key ? statusKlien(res.key) : 'Nonaktif';
      setWizardTerbuka(true);
      setModeKunci('lama');
      setTempelRaw('');
      setKunciTerpilih({ id: res.key?.id || '', name: res.key?.name || k.name, raw });
      if (statusBaru === 'Aktif') {
        // B-1745: kunci yang terpilih untuk paket penyiapan adalah
        // kunci BARU hasil putaran (res.key.id) — memakai id kunci lama
        // (k.id, sudah dicabut) membuat Select jatuh ke fallback nilai
        // tak terdaftar karena kunci tercabut tidak ada di kunciAktif.
        setIdKunciLama(res.key?.id || '');
        toast.success(
          t('client.kunciDiputarPesan', { nama: k.name }),
          t('client.kunciDiputarJudul'),
        );
      } else if (statusBaru === 'Kedaluwarsa') {
        setIdKunciLama('');
        toast.warn(
          t('client.kunciDiputarKedaluwarsaPesan', { nama: k.name }),
          t('client.kunciDiputarKedaluwarsaJudul'),
        );
      } else {
        setIdKunciLama('');
        toast.warn(
          t('client.kunciDiputarTidakAktifPesan', {
            nama: k.name,
            status: t(
              (
                {
                  Aktif: 'client.statusAktif',
                  Nonaktif: 'client.statusNonaktif',
                  Dicabut: 'client.statusDicabut',
                  Kedaluwarsa: 'client.statusKedaluwarsa',
                } as const
              )[statusBaru],
            ),
          }),
          t('client.kunciDiputarTidakAktifJudul'),
        );
      }
      // B-1865 ronde 2: titik ini dicapai SESUDAH beberapa await
      // (konfirmasi, putar, muat ulang daftar) — bila halaman sudah
      // dilepas selama salah satunya, cleanup unmount sudah lewat
      // dan timer yang dijadwalkan sekarang tidak akan pernah
      // dibatalkan. Jangan jadwalkan timer di komponen yang mati.
      if (!terpasangRef.current) return;
      // B-1865: timer dicatat di ref agar dibatalkan saat unmount.
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = setTimeout(() => {
        document.getElementById('wizard-klien')?.scrollIntoView({ behavior: 'smooth' });
      }, 50);
    } catch (err: unknown) {
      toast.error(
        t('client.gagalMemutarKunciPesan', { pesan: err instanceof Error ? err.message : String(err) }),
        t('client.gagalMemutarKunciJudul'),
      );
    } finally {
      rotatingKeyIdRef.current = null;
      setRotatingKeyId(null);
    }
  };

  // --- Aksi kartu: sakelar aktif/nonaktif (B-1644) = toggle endpoint
  // yang sama dengan halaman Kunci API. Menonaktifkan berdampak
  // seketika → konfirmasi dulu (pola S-03 halaman Kunci API);
  // mengaktifkan kembali langsung tanpa dialog.
  const handleSakelar = async (k: APIKey) => {
    if (togglingKeyId === k.id) return;
    setTogglingKeyId(k.id);
    try {
      if (k.enabled) {
        const ok = await confirmModal({
          title: t('client.nonaktifkanKlienJudul'),
          message: t('client.nonaktifkanKlienPesan', { nama: k.name }),
          confirmText: t('client.yaNonaktifkan'),
          cancelText: t('umum.batal'),
          danger: true,
        });
        if (!ok) return;
      }
      await api.apiKeys.toggle(k.id, !k.enabled);
      toast.success(
        k.enabled
          ? t('client.klienDinonaktifkanPesan', { nama: k.name })
          : t('client.klienDiaktifkanPesan', { nama: k.name }),
        k.enabled ? t('client.klienNonaktifJudul') : t('client.klienAktifJudul'),
      );
      await muatDaftarKunci();
    } catch (err: unknown) {
      toast.error(
        t('client.gagalMengubahStatusPesan', { pesan: err instanceof Error ? err.message : String(err) }),
        t('client.gagalMengubahStatusJudul'),
      );
    } finally {
      setTogglingKeyId(null);
    }
  };

  // --- Drawer cakupan (Konsolidasi Client): mesin scope dipindah
  // utuh dari halaman Kunci API lama — scopeOptions per
  // penyedia::model, penurunan seleksi FE-08, penjaga urutan
  // getAllowed, potret B-1235, dan penjaga perubahan B-1235.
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

  // FE-08 (issue #49): penurunan seleksi scope dari hasil mentah
  // {model_ids, provider_ids} — fungsi yang sama dipakai jalur buka
  // awal dan efek penurunan ulang reaktif.
  const resolveSelected = (modelsList: string[], providersList: string[]) => {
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

  // FE-08: penyedia pada hasil mentah getAllowed yang tidak
  // memiliki entri apa pun di scopeOptions — menyimpan drawer wajib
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
      if (allowedReqRef.current !== reqId) return;
      if (res) {
        // Turunkan ulang seleksi lewat EFEK (bukan resolveSelected
        // di sini): closure di titik ini masih melihat scopeOptions
        // lama; menulis state mentah memicu efek dengan closure
        // segar. B-1235: potret mengikuti nilai tersimpan server.
        setAllowedMentah({
          model_ids: res.model_ids || [],
          provider_ids: res.provider_ids || [],
        });
      }
    } catch (err: unknown) {
      if (allowedReqRef.current !== reqId) return;
      // B-445: kegagalan getAllowed tampil sebagai keadaan galat.
      setAllowedError({ galat: err });
    } finally {
      if (allowedReqRef.current === reqId) setIsAllowedLoading(false);
    }
  };

  // B-445: daftar model yang gagal dimuat TIDAK BOLEH melahirkan
  // klaim kosong maupun scope kosong (= akses bebas) saat disimpan.
  const scopeSiap = !modelsLoading && !modelsGagal && !isAllowedLoading && allowedError == null;
  const keadaanScope = keadaanMuat({
    memuat: modelsLoading || isAllowedLoading,
    gagal: modelsGagal || allowedError != null,
    jumlah: scopeSiap ? scopeOptions.length : 0,
  });
  const galatScope = allowedError
    ? getErrorMessage(allowedError.galat)
    : modelsGagal
      ? t('client.daftarModelGagalDimuat')
      : null;
  const handleRetryScope = () => {
    if (allowedError != null && selectedKey) {
      void handleOpenAllowed(selectedKey);
    }
    void muatModel();
  };

  // FE-08: turunkan ulang seleksi dari hasil mentah getAllowed
  // setiap kali scopeOptions berubah atau hasil mentah berubah,
  // selama drawer terbuka dan operator belum mengedit sendiri.
  // Layout effect: penurunan harus mendarat dalam commit yang sama
  // dengan tampilnya daftar opsi.
  React.useLayoutEffect(() => {
    if (!isAllowedOpen || allowedEditedRef.current) return;
    const mentah = allowedMentah;
    if (!mentah) return;
    const termuatScope = resolveSelected(mentah.model_ids, mentah.provider_ids);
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
    // B-1044: penjaga lapis 1 di kepala handler.
    if (isSavingAllowed) return;
    if (!selectedKey) return;
    if (!scopeSiap) return;

    let modelIds: string[] = [];
    let providerIds: string[] = [];

    if (selectedScopeIds.length > 0) {
      const selectedOpts = scopeOptions.filter((opt) => selectedScopeIds.includes(opt.id));
      // Scope KHUSUS-penyedia tidak boleh membeku jadi allowlist
      // model hari ini saat disimpan (lihat komentar panjang di
      // riwayat halaman Kunci API lama): penyedia yang mentahnya
      // khusus-penyedia dan seluruh opsinya tetap terpilih disimpan
      // kembali sebagai provider_ids saja.
      const mentah = allowedMentah;
      const providerOnlyMentah =
        mentah && mentah.model_ids.length === 0 ? mentah.provider_ids : [];
      const utuhPerProvider = new Map<string, boolean>();
      for (const opt of scopeOptions) {
        if (!opt.providerId) continue;
        const prev = utuhPerProvider.get(opt.providerId) ?? true;
        utuhPerProvider.set(opt.providerId, prev && selectedScopeIds.includes(opt.id));
      }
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

    // FE-08: pertahankan pembatasan penyedia tak terwakili.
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
      toast.success(t('client.cakupanDiperbaruiPesan'), t('client.cakupanDiperbaruiJudul'));
      setIsAllowedOpen(false);
      await muatDaftarKunci();
    } catch (err: unknown) {
      toast.error(t('client.gagalMenyimpanCakupanPesan', { pesan: getErrorMessage(err) }));
    } finally {
      setIsSavingAllowed(false);
    }
  };

  const toggleScopeItem = (id: string) => {
    allowedEditedRef.current = true;
    setSelectedScopeIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleSelectAllScopes = () => {
    allowedEditedRef.current = true;
    // Gabung (union), bukan ganti (audit3 V-FF-05).
    setSelectedScopeIds((prev) =>
      Array.from(new Set([...prev, ...filteredScopeOptions.map((opt) => opt.id)])),
    );
  };

  const handleDeselectAllScopes = () => {
    allowedEditedRef.current = true;
    setSelectedScopeIds([]);
  };

  // B-1235: penjaga tutup drawer cakupan — kotor = seleksi berbeda
  // dari potret tersimpan saat dibuka.
  const scopeKotor =
    JSON.stringify([...selectedScopeIds].sort()) !==
    JSON.stringify([...potretScopeIds].sort());
  const mintaTutupScope = usePenjagaPerubahan(confirmModal, scopeKotor);
  useDaftarkanPemeriksaKotor(isAllowedOpen, scopeKotor);
  const handleCloseAllowed = () => {
    void mintaTutupScope(() => setIsAllowedOpen(false));
  };

  // --- Pembuatan kunci lewat drawer kanonik (Konsolidasi Client):
  // pola halaman Kunci API lama utuh — anggaran divalidasi SEBELUM
  // kunci dibuat (audit3 V-FF-07) dan dibuat sebagai entitas Budget
  // pendamping sesudahnya (B-1438).
  const handleCreateSubmit = async (formData: {
    name: string;
    rpm_limit: number;
    tpm_limit: number;
    monthlyBudgetUsd: string;
    expiresAt?: string;
  }) => {
    // B-1044: penjaga lapis 1 — buat kunci tidak idempoten.
    if (isSubmittingCreate) return;
    if (!formData.name) {
      toast.error(t('client.namaKunciWajib'), t('client.dataKunciTidakLengkapJudul'));
      return;
    }
    if (formData.rpm_limit < 0 || formData.tpm_limit < 0) {
      toast.error(t('client.batasRpmTpmNegatif'), t('client.batasLajuTidakValidJudul'));
      return;
    }
    const anggaranTeks = formData.monthlyBudgetUsd.trim();
    let budgetNum: number | null = null;
    if (anggaranTeks !== '') {
      const hasil = parseJumlahUsd(anggaranTeks);
      if (!hasil.ok) {
        toast.error(hasil.pesan, t('client.anggaranTidakValidJudul'));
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

      // B-1438: respons berbentuk KeyCreatedResponse bersarang
      // ({key:{id}, raw_key}).
      const keyId = res.key?.id;
      let budgetWarning: string | null = null;
      if (budgetNum !== null && !keyId) {
        budgetWarning = t('client.responsTanpaIdKunci');
      }
      if (keyId && budgetNum !== null) {
        try {
          await api.budgets.create({
            name: t('client.namaAnggaranKunci', { nama: formData.name }),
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
          t('client.kunciDibuatAnggaranGagalPesan', { pesan: budgetWarning }),
          t('client.kunciDibuatSebagianJudul'),
        );
      } else {
        toast.success(
          budgetNum !== null
            ? t('client.kunciDanAnggaranDibuatPesan', { jumlah: budgetNum.toFixed(2) })
            : t('client.kunciBaruDibuatPesan'),
          t('client.kunciApiDibuatJudul'),
        );
      }
      await muatDaftarKunci();
      await muatAnggaran();
    } catch (err: unknown) {
      toast.error(t('client.gagalMembuatApiKeyPesan', { pesan: getErrorMessage(err) }));
    } finally {
      setIsSubmittingCreate(false);
    }
  };

  // --- Formulir ubah: buka, simpan = PUT tri-state hanya field
  // berubah (FE-18: potret maju sesudah update tersimpan).
  const bukaUbah = (k: APIKey) => {
    const form = formUbahDariKunci(k);
    setKunciUbah(k);
    setFormUbah(form);
    setPotretUbah(form);
  };

  const tutupUbah = () => {
    setKunciUbah(null);
    setFormUbah(null);
    setPotretUbah(null);
  };
  // B-1901: tutup lokal modal Ubah berpenjaga draf kotor.
  const ubahKotor =
    formUbah !== null &&
    potretUbah !== null &&
    JSON.stringify(formUbah) !== JSON.stringify(potretUbah);
  const mintaTutupUbah = usePenjagaPerubahan(confirmModal, ubahKotor);
  // PR-8 (Blacksmith P2): penjaga tutup lokal saja tidak menahan
  // tombol Kembali peramban — daftarkan draf modal Ubah ke penjaga
  // navigasi global seperti drawer Cakupan di halaman ini.
  useDaftarkanPemeriksaKotor(kunciUbah !== null && formUbah !== null, ubahKotor);

  const ubahField = (field: keyof FormUbah, nilai: string) => {
    setFormUbah((prev) => (prev ? { ...prev, [field]: nilai } : prev));
  };

  // B-1649: kedaluwarsa modal Ubah dipecah menjadi dua input aplikasi
  // (tanggal + jam) menggantikan pemilih datetime-local yang dirender
  // bawaan browser. Nilai gabungan tetap satu string di
  // formUbah.kedaluwarsa; selama pengisian salah satu sisi boleh kosong
  // (bentuk parsial 'TTTT-BB-HHT' / 'TJJ:MM'), kesahihan diperiksa utuh
  // saat simpan.
  const [tglKedaluwarsa, jamKedaluwarsa] = (formUbah?.kedaluwarsa ?? '').split('T');
  // B-1651 + B-1654(d): kedua input diformat otomatis dari digit saja —
  // pemisah disisipkan mesin, jadi pengguna keyboard angka ponsel tetap
  // bisa mengisi, dan tempelan string ISO tidak bisa menyelipkan 'T'
  // kedua yang dulu membuat jalur simpan melempar RangeError.
  const formatDigitTanggal = (v: string): string => {
    const d = v.replace(/\D/g, '').slice(0, 8);
    if (d.length <= 4) return d;
    if (d.length <= 6) return `${d.slice(0, 4)}-${d.slice(4)}`;
    return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
  };
  const formatDigitJam = (v: string): string => {
    const d = v.replace(/\D/g, '').slice(0, 4);
    if (d.length <= 2) return d;
    return `${d.slice(0, 2)}:${d.slice(2)}`;
  };
  const setTglKedaluwarsa = (v: string) => {
    const f = formatDigitTanggal(v);
    ubahField('kedaluwarsa', jamKedaluwarsa ? `${f}T${jamKedaluwarsa}` : f);
  };
  const setJamKedaluwarsa = (v: string) => {
    const f = formatDigitJam(v);
    ubahField('kedaluwarsa', tglKedaluwarsa ? `${tglKedaluwarsa}T${f}` : f ? `T${f}` : '');
  };

  const handleSimpanUbah = async () => {
    if (!kunciUbah || !formUbah || !potretUbah || menyimpanUbah) return;
    // Bangun muatan tri-state: hanya field yang berubah dari potret.
    const muatan: Record<string, unknown> = {};
    if (formUbah.nama.trim() !== potretUbah.nama) muatan.name = formUbah.nama.trim();
    const labelIsian = (field: keyof FormUbah): string =>
      t(
        (
          {
            rps: 'client.batasRps',
            rpm: 'client.batasRpm',
            tpm: 'client.batasTpm',
            reqHarian: 'client.batasPermintaanHarian',
            reqBulanan: 'client.batasPermintaanBulanan',
            tokenHarian: 'client.batasTokenHarian',
            tokenBulanan: 'client.batasTokenBulanan',
          } as Record<string, KunciBahasa>
        )[field as string] ?? 'client.batasFallback',
      );
    const angka = (
      field: keyof FormUbah,
      kolom: string,
      nilaiPotret: string,
    ) => {
      const kini = (formUbah[field] as string).trim();
      if (kini === nilaiPotret) return;
      if (kini === '') {
        muatan[kolom] = null;
        return;
      }
      const n = Number(kini);
      // B-1846: batas adalah bilangan bulat — pecahan ("1.5") dan
      // notasi ilmiah ("12e3") yang dulu lolos Number() kini ditolak
      // di sini dengan pesan yang sama (pola validasi B-1843).
      if (!/^\d+$/.test(kini) || !Number.isFinite(n) || n <= 0) {
        throw new Error(t('client.isianBatasHarusAngka', { label: labelIsian(field) }));
      }
      muatan[kolom] = n;
    };
    try {
      angka('rps', 'rate_limit_rps', potretUbah.rps);
      angka('rpm', 'rate_limit_rpm', potretUbah.rpm);
      angka('tpm', 'rate_limit_tpm', potretUbah.tpm);
      angka('reqHarian', 'daily_request_limit', potretUbah.reqHarian);
      angka('reqBulanan', 'monthly_request_limit', potretUbah.reqBulanan);
      angka('tokenHarian', 'daily_token_limit', potretUbah.tokenHarian);
      angka('tokenBulanan', 'monthly_token_limit', potretUbah.tokenBulanan);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : String(err), t('client.isianTidakSahJudul'));
      return;
    }
    const ipKini = formUbah.ip
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .sort();
    const ipPotret = potretUbah.ip
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .sort();
    if (ipKini.join('\n') !== ipPotret.join('\n')) muatan.ip_allowlist = ipKini;
    if (formUbah.kedaluwarsa !== potretUbah.kedaluwarsa) {
      if (!formUbah.kedaluwarsa) {
        muatan.expires_at = null;
      } else {
        // B-1649: dua input aplikasi (tanggal + jam) wajib sama-sama sah;
        // pola toast yang sama dengan validasi isian angka di atas.
        // B-1651: tanggal dirakit dari komponen lokal dan dijaga
        // isNaN SEBELUM toISOString — string aneh (segmen 'T' ganda,
        // spasi) berakhir sebagai toast, bukan RangeError tak tertangkap.
        const bagian = formUbah.kedaluwarsa.split('T');
        const tgl = (bagian[0] ?? '').trim();
        const jam = (bagian[1] ?? '').trim();
        const d = new Date(`${tgl}T00:00:00`);
        const tglSah =
          bagian.length <= 2 &&
          /^\d{4}-\d{2}-\d{2}$/.test(tgl) &&
          d.getFullYear() === Number(tgl.slice(0, 4)) &&
          d.getMonth() === Number(tgl.slice(5, 7)) - 1 &&
          d.getDate() === Number(tgl.slice(8, 10));
        const jamSah = /^([01]\d|2[0-3]):[0-5]\d$/.test(jam);
        const dt = new Date(
          Number(tgl.slice(0, 4)),
          Number(tgl.slice(5, 7)) - 1,
          Number(tgl.slice(8, 10)),
          Number(jam.slice(0, 2)),
          Number(jam.slice(3, 5)),
        );
        if (!tglSah || !jamSah || Number.isNaN(dt.getTime())) {
          toast.error(
            t('client.isianKedaluwarsaTidakSah'),
            t('client.isianTidakSahJudul'),
          );
          return;
        }
        muatan.expires_at = dt.toISOString();
      }
    }
    if (Object.keys(muatan).length === 0) {
      toast.info(t('client.tidakAdaPerubahanDisimpan'), t('client.tanpaPerubahanJudul'));
      return;
    }
    setMenyimpanUbah(true);
    try {
      await api.apiKeys.update(kunciUbah.id, muatan);
      // FE-18 (PR-F2): majukan potret ke keadaan yang baru tersimpan
      // — bila operator menyimpan ulang dari modal yang sama,
      // muatan yang sama tidak dikirim ulang (backend menolak
      // nilai-sama dengan 400 no_changes). Bentuk potret mengikuti
      // normalisasi pembandingnya: nama & angka ter-trim, ip
      // digabung ternormalisasi, kedaluwarsa apa adanya.
      setPotretUbah({
        nama: formUbah.nama.trim(),
        rps: formUbah.rps.trim(),
        rpm: formUbah.rpm.trim(),
        tpm: formUbah.tpm.trim(),
        reqHarian: formUbah.reqHarian.trim(),
        reqBulanan: formUbah.reqBulanan.trim(),
        tokenHarian: formUbah.tokenHarian.trim(),
        tokenBulanan: formUbah.tokenBulanan.trim(),
        ip: ipKini.join('\n'),
        kedaluwarsa: formUbah.kedaluwarsa,
      });
      toast.success(t('client.klienDiperbaruiPesan', { nama: kunciUbah.name }), t('client.klienDiperbaruiJudul'));
      tutupUbah();
      await muatDaftarKunci();
    } catch (err: unknown) {
      toast.error(
        t('client.gagalMenyimpanPerubahanPesan', { pesan: err instanceof Error ? err.message : String(err) }),
        t('client.gagalMenyimpanJudul'),
      );
    } finally {
      setMenyimpanUbah(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        description={t('client.deskripsiHalaman')}
        actions={
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadData()}
              isLoading={loading}
              icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
              aria-label={t('client.segarkanDaftarKunciAria')}
              className="min-h-[44px] sm:min-h-[38px] min-w-[44px] sm:min-w-[38px]"
            />
            {/* B-1690: saat daftar kosong, CTA EmptyState adalah
                satu-satunya CTA primer buat kunci; tombol header
                tampil lagi saat ada isi atau muat gagal. */}
            {(keys.length > 0 || loadError) && (
              <Button
                variant="secondary"
                size="md"
                onClick={() => setIsCreateOpen(true)}
                icon={<Plus className="w-4 h-4" aria-hidden="true" />}
                className="font-semibold"
              >
                {t('client.buatKunciApi')}
              </Button>
            )}
            <Button
              variant="primary"
              className="gap-1.5 min-h-[44px] sm:min-h-[38px]"
              aria-expanded={wizardTerbuka}
              aria-controls="wizard-klien"
              onClick={() => setWizardTerbuka((v) => !v)}
            >
              <Plus className="w-4 h-4" />
              {t('client.hubungkanPerangkatBaru')}
            </Button>
          </div>
        }
      />

      {loadError && (
        <QueryError message={getErrorMessage(loadError.galat)} onRetry={() => void loadData()} />
      )}
      {sumberGagal.filter((x) => x !== 'client.sumberAnggaran').length > 0 && !loadError && (
        <div
          role="status"
          aria-live="polite"
          className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-xl p-3 sm:p-5 flex items-center gap-2"
        >
          <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
          <span>
            {t('client.sebagianDataGagal', {
              sumber: sumberGagal
                .filter((x) => x !== 'client.sumberAnggaran')
                .map((x) => t(x))
                .join(', '),
            })}
          </span>
        </div>
      )}

      {/* Lipatan wizard "Hubungkan Perangkat Baru" (B-1640): alur
          B-1639 utuh — kunci khusus perangkat + peringatan + paket
          setup — kini hanya tampil saat dibuka. */}
      {wizardTerbuka && (
        <div id="wizard-klien" className="space-y-6 scroll-mt-20">
          {/* Seksi kunci khusus perangkat + peringatan */}
          <section className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 space-y-4">
            <h2 className="text-sm font-semibold text-text-primary flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-accent-text" aria-hidden="true" />
              {t('client.kunciKhususPerangkat')}
            </h2>

            <div
              role="alert"
              className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-xl p-3 sm:p-5 flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="space-y-1">
                <span className="block">
                  {t('client.peringatanKunciTersalin')}
                  <strong>{t('client.tersalinKeMesinLain')}</strong>
                  {t('client.peringatanKunciTersalin2')}
                </span>
                <span className="block">
                  {t('client.bilaKunciBocor')}
                  {/* B-1673: target sentuh kelas permukaan data
                      >= 28px (DS-10 A) — dulu tautan sebaris 16px.
                      Konsolidasi Client: tujuannya kini daftar di
                      halaman ini sendiri (menu Kunci API dilebur). */}
                  <button
                    type="button"
                    className="underline font-semibold text-amber-200 hover:text-amber-100 inline-flex items-center min-h-[28px] px-1 -my-1 align-middle"
                    onClick={() => {
                      document
                        .getElementById('daftar-klien')
                        ?.scrollIntoView({ behavior: 'smooth' });
                    }}
                  >
                    {t('client.daftarKlienDiBawah')}
                  </button>
                  .
                </span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={modeKunci === 'baru'}
                onClick={() => setModeKunci('baru')}
                className={`text-xs px-3 min-h-[44px] sm:min-h-[36px] rounded-lg font-medium border transition-all ${
                  modeKunci === 'baru'
                    ? 'bg-accent text-white font-bold border-accent'
                    : 'bg-bg-surface-2 text-text-muted border-border hover:text-white'
                }`}
              >
                {t('client.buatKunciBaruDisarankan')}
              </button>
              <button
                type="button"
                aria-pressed={modeKunci === 'lama'}
                onClick={() => setModeKunci('lama')}
                className={`text-xs px-3 min-h-[44px] sm:min-h-[36px] rounded-lg font-medium border transition-all ${
                  modeKunci === 'lama'
                    ? 'bg-accent text-white font-bold border-accent'
                    : 'bg-bg-surface-2 text-text-muted border-border hover:text-white'
                }`}
              >
                {t('client.pakaiKunciSudahAda')}
              </button>
            </div>

            {modeKunci === 'baru' ? (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
                  <label className="flex-1 space-y-1">
                    <span className="text-xs text-text-muted">{t('client.labelPerangkat')}</span>
                    <input
                      type="text"
                      value={namaPerangkat}
                      onChange={(e) => setNamaPerangkat(e.target.value)}
                      placeholder={t('client.labelPerangkatPlaceholder')}
                      autoComplete="off"
                      className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                    />
                  </label>
                  <Button
                    variant="primary"
                    onClick={() => void handleBuatKunci()}
                    disabled={membuatKunci || !namaPerangkat.trim()}
                    className="gap-1.5"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    {membuatKunci ? t('client.membuat') : t('client.buatKunciPerangkat')}
                  </Button>
                </div>
                <Checkbox
                  checked={tambahModelsRead}
                  onChange={(e) => setTambahModelsRead(e.target.checked)}
                  label={
                    <span className="text-xs text-text-secondary">
                      {t('client.tambahCakupanModelsRead')}
                      <code>models:read</code>
                      {t('client.tambahCakupanModelsRead2')}
                      <code>inference</code>
                      {t('client.tambahCakupanModelsRead3')}
                    </span>
                  }
                />
                <p className="text-[11px] text-text-muted">
                  {t('client.kunciBaruKhususPerangkat')}
                  <code>inference</code>
                  {t('client.kunciBaruKhususPerangkat2')}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-[11px] text-text-muted">
                  {t('client.memakaiKunciLamaEksplisit')}
                </p>
                <div className="block space-y-1">
                  <label htmlFor={idPilihKunciLama} className="block text-xs text-text-muted">
                    {t('client.kunciDapatDipakaiKlien')}
                  </label>
                  {/* B-1649: Select kustom proyek menggantikan elemen
                      select native (render bawaan browser dilarang).
                      B-1654(a,c): label terasosiasi htmlFor + placeholder
                      deskriptif agar judul bottom sheet ponsel bermakna. */}
                  <Select
                    id={idPilihKunciLama}
                    value={idKunciLama}
                    onChange={pilihKunciLama}
                    placeholder={t('client.pilihKunciDapatDipakaiKlien')}
                    aria-label={t('client.kunciDapatDipakaiKlien')}
                    options={[
                      { value: '', label: t('client.pilihKunciAktif') },
                      ...kunciAktif.map((k) => ({
                        value: k.id,
                        label: `${k.name} (${k.masked_key})`,
                        description: t('client.terakhirDipakai', {
                          waktu: k.last_used_at ? formatTanggal(k.last_used_at) : t('client.belumPernah'),
                        }),
                      })),
                    ]}
                  />
                </div>
                {kunciTerpilih && modeKunci === 'lama' && (
                  <label className="block space-y-1">
                    <span className="text-xs text-text-muted">
                      {t('client.nilaiMentahKunciLabel', { nama: kunciTerpilih.name })}
                    </span>
                    <input
                      type="password"
                      value={tempelRaw}
                      autoComplete="off"
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        setTempelRaw(v);
                        setKunciTerpilih((prev) => (prev ? { ...prev, raw: v } : prev));
                      }}
                      placeholder="sk_..."
                      className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono"
                    />
                  </label>
                )}
                {/* Konsolidasi Client: tombol "Kelola & cabut kunci
                    di Kunci API" dihapus — kelola & cabut kini ada di
                    kartu daftar pada halaman ini sendiri. */}
              </div>
            )}

            {kunciTerpilih && (
              <p role="status" className="text-xs text-text-secondary">
                {t('client.kunciTerpilihPaket')}
                <strong>{kunciTerpilih.name}</strong>
                {kunciTerpilih.raw
                  ? t('client.nilaiMentahSiapDisalin')
                  : t('client.nilaiMentahBelumDiisi', { penanda: t('cli.placeholderKunciApiRoutex') })}
              </p>
            )}
          </section>

          {/* Seksi paket penyiapan — hanya sesudah kunci dipilih/dibuat */}
          {kunciTerpilih && (
            <section className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-text-primary flex items-center gap-2 min-w-0">
                  <FileCode className="w-4 h-4 shrink-0 text-accent-text" aria-hidden="true" />
                  {t('client.paketPenyiapanUntuk', { nama: kunciTerpilih.name })}
                </h2>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsExportModalOpen(true)}
                  className="text-xs gap-1 whitespace-nowrap shrink-0 text-text-muted hover:text-white"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  {t('client.lihatSkripPenuh')}
                </Button>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                  {t('client.eksporCepatTerminalLaptop')}
                </h3>
                <p className="text-xs text-text-secondary">
                  {t('client.jalankanPerintahTerminal')}
                </p>
                <div className="flex items-start gap-2 bg-bg-surface-2 border border-border p-2 rounded-lg">
                  <pre className="text-[11px] font-mono text-accent-text flex-1 overflow-x-auto whitespace-pre leading-relaxed select-all m-0">
                    {perintahSatuBaris}
                  </pre>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs gap-1 text-text-muted hover:text-white"
                    onClick={() => void handleCopy(perintahSatuBaris, 'laptop-snippet')}
                  >
                    {copiedKey === 'laptop-snippet' ? (
                      <Check className="w-3.5 h-3.5 text-accent-text" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedKey === 'laptop-snippet' ? t('client.tersalin') : t('client.salin')}
                  </Button>
                </div>
                {/* P1 Codex (temuan peninjau PR #55, 6 Des 2026):
                    Codex TIDAK membaca variabel OPENAI_API_BASE —
                    endpoint-nya diatur lewat config.toml (openai_base_url
                    atau [model_providers.<id>] base_url + env_key).
                    Tanpa konfigurasi itu, kunci yang diekspor di atas
                    terkirim ke endpoint bawaan OpenAI. Peringatan ini
                    tampil di samping perintahnya, bukan di dokumentasi
                    terpisah, supaya tidak terlewat saat menyalin.
                    Ronde 2: mendefinisikan [model_providers.routex]
                    saja TIDAK mengaktifkannya — kunci akar
                    model_provider = "routex" wajib disetel, beserta
                    wire_api = "responses" (satu-satunya wire API yang
                    didukung Codex; tools.go:126-129, manager.go:3360).
                    Istilah "provider" diganti "penyedia" mengikuti
                    kosakata proyek. */}
                <p className="text-[11px] leading-relaxed text-amber-300/90">
                  {t('client.peringatanCodex')}
                  <code className="font-mono">OPENAI_API_BASE</code>
                  {t('client.peringatanCodex2')}
                  <code className="font-mono">~/.codex/config.toml</code>
                  {t('client.peringatanCodex3')}
                  <code className="font-mono">model_provider = &quot;routex&quot;</code>
                  {t('client.peringatanCodex4')}
                  <code className="font-mono">[model_providers.routex]</code>
                  {t('client.peringatanCodex5')}
                  <code className="font-mono">base_url</code>
                  {t('client.peringatanCodex6')}
                  {publicBaseURL}/v1
                  {t('client.peringatanCodex7')}
                  <code className="font-mono">env_key = &quot;OPENAI_API_KEY&quot;</code>
                  {t('client.peringatanCodex8')}
                  <code className="font-mono">wire_api = &quot;responses&quot;</code>
                  {t('client.peringatanCodex9')}
                </p>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                  {t('client.cuplikanPerPerkakas')}
                </h3>
                {toolsLoading && <p className="text-xs text-text-muted">{t('client.memuatKatalogPerkakas')}</p>}
                {!toolsLoading && tools.length === 0 && (
                  <p className="text-xs text-text-muted">
                    {t('client.katalogPerkakasTidakTermuat')}
                  </p>
                )}
                <div className="divide-y divide-border/60">
                  {tools.map((tool) => {
                    const snippet = getToolCompleteSnippet(
                      tool,
                      {
                        mode: 'model_only',
                        target: models[0]?.model_id || tool.active_target || '',
                        apiKey: rawDipakai,
                      },
                      models,
                      rawDipakai,
                      publicBaseURL,
                    );
                    return (
                      <div key={tool.id} className="py-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-semibold text-text-primary">{tool.name}</h4>
                          {snippet && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs gap-1 text-text-muted hover:text-white"
                              onClick={() => void handleCopy(snippet, `snippet-${tool.id}`)}
                            >
                              {copiedKey === `snippet-${tool.id}` ? (
                                <Check className="w-3.5 h-3.5 text-accent-text" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              {copiedKey === `snippet-${tool.id}` ? t('client.tersalin') : t('client.salinCuplikan')}
                            </Button>
                          )}
                        </div>
                        {snippet ? (
                          <>
                            <code className="block text-[11px] font-mono text-accent-text whitespace-nowrap overflow-x-auto select-all">
                              {snippet.split('\n')[0]}
                            </code>
                            {/* Ronde 2 PR #55 temuan #2: perkakas tanpa
                                permukaan env (env_vars kosong) tetapi
                                dengan var kunci sendiri — codex,
                                grok-build — hanya mengekspor kuncinya;
                                endpoint-nya hidup di berkas konfigurasi
                                perkakas. Tanpa catatan ini, pengguna
                                menyalin satu baris kunci dan mengira
                                perkakas sudah terarah ke gateway,
                                padahal kunci itu terkirim ke endpoint
                                bawaan perkakas. */}
                            {Object.keys(tool.env_vars || {}).length === 0 && tool.env_var_api_key && (
                              <p className="text-[11px] leading-relaxed text-amber-300/90">
                                {t('client.perkakasBerkasKonfigurasi')}
                                {publicBaseURL}/v1
                                {t('client.perkakasBerkasKonfigurasi2')}
                              </p>
                            )}
                          </>
                        ) : (
                          <p className="text-[11px] text-text-muted">
                            {t('client.perkakasTanpaVariabelLingkungan')}
                            {publicBaseURL}/v1
                            {t('client.perkakasTanpaVariabelLingkungan2')}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Daftar kunci — Konsolidasi Client (6 Des 2026): SATU daftar
          datar APIKeyCard (pengelompokan pemilik dihapus, Opsi A),
          menyerap infrastruktur daftar halaman Kunci API lama:
          pencarian, muat bertahap 25, hitungan + pengumum live,
          penanda terpotong, spanduk gagal anggaran, EmptyState, dan
          Skeleton. Panel samar membungkus satu seksi hasil
          keseluruhan (aturan panel daftar baris Arpay). */}
      <section id="daftar-klien" aria-label={t('client.daftarKlienAria')} className="space-y-4 scroll-mt-20">
        <h2 className="text-sm font-semibold text-text-primary flex items-center gap-2">
          <Laptop className="w-4 h-4 text-accent-text" aria-hidden="true" />
          {t('client.klienTerdaftar')}
        </h2>

        {keys.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-bg-surface-1/40 p-3 sm:p-5 rounded-card border border-border/60">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" aria-hidden="true" />
              <input
                type="text"
                aria-label={t('client.cariKunciApiAria')}
                placeholder={t('client.cariKunciApiPlaceholder')}
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setJumlahTampil(25);
                }}
                className="input-ringkas min-h-[44px] sm:min-h-[34px] w-full bg-bg-surface-2 border border-border rounded-nav pl-9 pr-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
              />
            </div>
            <div className="text-xs text-text-muted">
              {/* B-555: saat muat gagal hitungan tidak boleh tetap
                  definitif dari data basi — penanda netral '—'. */}
              {t('client.menampilkan')}
              <span className="text-text-primary font-medium">{loadError ? '—' : kunciTampil.length}</span>
              {t('client.dari')}
              <span className="text-text-primary font-medium">{loadError ? '—' : keys.length}</span>
              {tJamak('client.kunciSuffixSatu', 'client.kunciSuffix', loadError ? 0 : keys.length)}
            </div>
          </div>
        )}

        {/* Penanda daftar terpotong (FE-38): kunci adalah daftar
            yang dirender; model adalah sumber pilihan drawer
            cakupan; anggaran adalah sumber meter pada kartu. */}
        {keysTerpotong && <PeringatanDaftarTerpotong sumber={t('client.sumberKunciApi')} className="mb-4" />}
        {modelsTerpotong && <PeringatanDaftarTerpotong sumber={t('client.sumberTerpotongModel')} className="mb-4" />}
        {budgetsTerpotong && <PeringatanDaftarTerpotong sumber={t('client.sumberTerpotongAnggaran')} className="mb-4" />}

        {/* B-558/B-572: penanda gagal-muat anggaran yang persisten —
            meter pada kartu tidak menampilkan angka terakhir, bukan
            keadaan terukur saat ini. */}
        {budgetsGagal && (
          <div
            role="alert"
            className="mb-4 p-4 rounded-lg text-xs flex items-start gap-2.5 border bg-amber-500/10 text-amber-300 border-amber-500/30"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
            <div className="flex-1">
              {t('client.anggaranGagalDimuat')}
            </div>
          </div>
        )}

        {/* B-1002: pengumum live sopan jumlah hasil (pola B-970). */}
        <span role="status" aria-live="polite" className="sr-only">
          {loading
            ? t('client.memuatDaftarKunciApi')
            : loadError
              ? t('client.daftarKunciApiGagalDimuat')
              : tJamak('client.kunciApiDitampilkanSatu', 'client.kunciApiDitampilkanLain', kunciTampil.length)}
        </span>

        {loadError ? null : loading && keys.length === 0 ? (
          <div className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
            <div className="divide-y divide-border/60 animate-pulse" role="status" aria-label={t('client.memuatDaftarKunciApiAria')}>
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
                  <div className="flex justify-between">
                    <Skeleton className="h-8 w-24" />
                    <Skeleton className="h-8 w-20" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : keys.length === 0 && !loadError ? (
          <EmptyState
            icon={<KeyRound className="w-6 h-6" aria-hidden="true" />}
            title={t('client.belumAdaKunciApiKlien')}
            description={t('client.belumAdaKunciApiDeskripsi')}
            action={
              <Button
                variant="primary"
                size="sm"
                onClick={() => setIsCreateOpen(true)}
                icon={<Plus className="w-4 h-4" aria-hidden="true" />}
                className="min-h-[44px] px-5 font-semibold mx-auto"
              >
                {t('client.buatKunciApiPertama')}
              </Button>
            }
          />
        ) : filteredKeys.length === 0 ? (
          <Card bodyClassName="p-3 sm:p-5 text-center text-xs text-text-muted">
            {t('client.tidakAdaKunciCocok', { kueri: searchQuery })}
          </Card>
        ) : (
          <>
            <div className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
              <div className="divide-y divide-border/60">
                {kunciTampil.map((k) => (
                  <APIKeyCard
                    key={k.id}
                    apiKey={k}
                    onOpenAllowed={handleOpenAllowed}
                    onRotate={(id) => {
                      const target = keys.find((x) => x.id === id);
                      if (target) void handlePutar(target);
                    }}
                    onToggleEnabled={handleSakelar}
                    onDelete={handleCabut}
                    onUbah={bukaUbah}
                    onPaketPenyiapan={bukaPaketSetup}
                    budget={budgetByKeyId.get(k.id)}
                    budgetGagal={budgetsGagal}
                    pemakaian={pemakaian.get(k.id) ?? null}
                    pemakaianTermuat={pemakaianTermuat}
                    isToggling={togglingKeyId === k.id}
                    isRotating={rotatingKeyId === k.id}
                    isDeleting={deletingKeyId === k.id}
                  />
                ))}
              </div>
            </div>
            {/* R-08: tombol muat bertahap (25 per muat). */}
            {kunciTampil.length < filteredKeys.length && (
              <div className="pt-4 flex justify-center">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setJumlahTampil((n) => n + 25)}
                >
                  {t('client.muatLebihBanyak')}
                </Button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Modal ubah klien (B-1640): PUT tri-state hanya field berubah.
          Cakupan TIDAK di sini — diatur lewat APIKeyScopeDrawer. */}
      <Modal
        isOpen={kunciUbah !== null && formUbah !== null}
        onClose={() => void mintaTutupUbah(tutupUbah)}
        title={kunciUbah ? t('client.ubahKlienJudul', { nama: kunciUbah.name }) : t('client.ubahKlien')}
        maxWidth="lg"
        footer={
          // Rata kanan (B-1644): aksi utama paling kanan, sekunder di
          // kirinya — konvensi dialog Material/Apple; dibungkus di
          // halaman ini agar komponen Modal bersama tidak berubah.
          <div className="flex w-full flex-wrap items-center justify-end gap-3">
            <Button variant="ghost" onClick={() => void mintaTutupUbah(tutupUbah)} disabled={menyimpanUbah}>
              {t('umum.batal')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleSimpanUbah()}
              disabled={menyimpanUbah}
            >
              {menyimpanUbah ? t('client.menyimpan') : t('client.simpanPerubahan')}
            </Button>
          </div>
        }
      >
        {kunciUbah && formUbah && (
          <div className="space-y-4">
            <label className="block space-y-1">
              <span className="text-xs text-text-muted">{t('client.namaKlien')}</span>
              <input
                type="text"
                value={formUbah.nama}
                onChange={(e) => ubahField('nama', e.target.value)}
                autoComplete="off"
                className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
              />
            </label>

            <p className="text-xs text-text-secondary">
              {t('client.cakupanAksesTetap')}
              <strong>
                {(kunciUbah.scopes || []).map((s) => (s === 'inference' ? t('client.inferensi') : s)).join(', ') || '—'}
              </strong>
              {t('client.cakupanTidakDapatDiubah')}
              <strong>{t('client.cakupanYangDiizinkan')}</strong>
              {t('client.cakupanTidakDapatDiubah2')}
            </p>

            {/* Konsolidasi Client (6 Des 2026): fieldset Cakupan
                Model + Cakupan Penyedia DIHAPUS dari modal ini —
                APIKeyScopeDrawer adalah pemilih cakupan kanonik
                tunggal; duplikasi logika scope tidak dipertahankan
                dua kali. */}

            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                {t('client.batasLajuKuota')}
              </legend>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(
                  [
                    ['rps', t('client.batasRps')],
                    ['rpm', t('client.batasRpm')],
                    ['tpm', t('client.batasTpm')],
                    ['reqHarian', t('client.permintaanPerHari')],
                    ['reqBulanan', t('client.permintaanPerBulan')],
                    ['tokenHarian', t('client.tokenPerHari')],
                    ['tokenBulanan', t('client.tokenPerBulan')],
                  ] as [keyof FormUbah, string][]
                ).map(([field, label]) => (
                  <label key={field} className="block space-y-1">
                    <span className="text-xs text-text-muted">{label}</span>
                    {/* B-1846: tujuh batas ubah memakai type="text" +
                        inputMode="numeric" (pola B-1843/PR #75) —
                        InputBilangan tidak cocok karena kosong adalah
                        nilai sah ("hapus batas"). Dulu input angka
                        native: peramban membersihkan ketikan
                        "e"/"1.5"/"12e3" menjadi '' sehingga validasi
                        submit melihat kolom kosong, bukan ketikan
                        operator. */}
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formUbah[field]}
                      onChange={(e) => ubahField(field, e.target.value)}
                      placeholder={t('client.tanpaBatas')}
                      className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                    />
                  </label>
                ))}
              </div>
              <p className="text-[11px] text-text-muted">
                {t('client.kosongkanIsianHapusBatas')}
              </p>
            </fieldset>

            <label className="block space-y-1">
              <span className="text-xs text-text-muted">
                {t('client.daftarIpDiizinkan')}
              </span>
              <textarea
                value={formUbah.ip}
                onChange={(e) => ubahField('ip', e.target.value)}
                rows={3}
                autoComplete="off"
                className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono"
              />
            </label>

            {/* B-1649: dua input aplikasi (tanggal + jam) menggantikan
                pemilih datetime native bawaan browser. B-1654(c):
                dikelompokkan fieldset + legend seperti seksi Scope dan
                Batas Laju; petunjuk terhubung aria-describedby. */}
            <fieldset className="space-y-2 min-w-0">
              <legend className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                {t('client.kedaluwarsa')}
              </legend>
              {/* B-1792 (ronde 2 PR #61): fieldset tanpa min-w-0
                  memaksa lebar min-content — input Jam meluber 17px
                  di ponsel. Grid minmax(0,1fr) menjaga kedua input
                  di dalam lebar bersih dialog. */}
              <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  aria-label={t('client.tanggalKedaluwarsaAria')}
                  aria-describedby={idPetunjukKedaluwarsa}
                  placeholder={t('client.formatTanggalPlaceholder')}
                  value={tglKedaluwarsa ?? ''}
                  onChange={(e) => setTglKedaluwarsa(e.target.value)}
                  className="flex-1 min-w-0 bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  aria-label={t('client.jamKedaluwarsaAria')}
                  aria-describedby={idPetunjukKedaluwarsa}
                  placeholder={t('client.formatJamPlaceholder')}
                  value={jamKedaluwarsa ?? ''}
                  onChange={(e) => setJamKedaluwarsa(e.target.value)}
                  className="w-24 bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono"
                />
              </div>
              <p id={idPetunjukKedaluwarsa} className="text-[11px] text-text-muted">
                {t('client.petunjukKedaluwarsa')}
              </p>
            </fieldset>
          </div>
        )}
      </Modal>

      {/* Konsolidasi Client: drawer pembuatan kunci kanonik +
          modal kunci mentah + drawer cakupan (dari halaman Kunci
          API lama, kini satu-satunya tempatnya). */}
      <CreateAPIKeyDrawer
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSubmit={handleCreateSubmit}
        isSubmitting={isSubmittingCreate}
      />

      <APIKeyRevealModal
        rawKey={createdRawKey}
        onClose={() => setCreatedRawKey(null)}
      />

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

      {/* Modal Skrip Ekspor Gabungan — bingkai konteks klien (B-1639) */}
      <CLIExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        userApiKey={rawDipakai}
        copiedKey={copiedKey}
        onCopy={(text, key) => void handleCopy(text, key)}
        konteks="klien"
      />
    </div>
  );
};
