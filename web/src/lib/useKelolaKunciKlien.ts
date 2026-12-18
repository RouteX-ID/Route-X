import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../context/ToastContext';
import { copyTextToClipboard } from '../utils/clipboard';
import { getErrorMessage, pesanGalatMentah } from '../utils/error';
import { keadaanMuat } from './keadaanMuat';
import { usePenjagaPerubahan } from './usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from './useDaftarkanPemeriksaKotor';
import { statusKlien } from './statusKunci';
import { useBahasa } from './bahasa/BahasaProvider';
import type { KunciBahasa } from './bahasa/kamus-id';
import type { APIKey, BreakdownItem, Budget, CLITool, Model } from '../types';
import type { APIKeyCardProps, ScopeOption } from '../components/apikeys';
import { useStatusSalin } from './useStatusSalin';
import type { KunciTerpilih } from '../components/client/SeksiHubungkanPerangkat';

// B-1904 R7 Client tahap 4: mesin halaman Client — muat data
// progresif, aksi kartu (cabut/putar/sakelar), drawer cakupan,
// dan keadaan wizard perangkat — dipindah utuh dari pages/Client.tsx
// tanpa perubahan perilaku. State yang dipakai JSX induk (dan
// handler buat/ubah yang tetap di induk) dikembalikan eksplisit
// lewat objek return di bawah; tidak ada state tersembunyi.
export function useKelolaKunciKlien() {
  const { toast, confirmModal } = useToast();
  const { t, bahasa } = useBahasa();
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
  // UI13 (audit Astra): mutasi berhasil tetapi pengambilan ulang
  // daftar sesudahnya gagal — daftar yang tampil belum sinkron dan
  // wajib ditandai menetap (dengan coba-lagi khusus pembacaan),
  // bukan tertinggal diam sampai operator mengulangi mutasi yang
  // sebenarnya sudah selesai. Dihapus begitu pembacaan berhasil.
  const [daftarBelumSinkron, setDaftarBelumSinkron] = useState<{ galat: unknown } | null>(null);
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
  // UI13 zip kedua: token urutan BERSAMA bacaan daftar kunci —
  // muatDaftarKunci dan cabang kunci loadData berbagi token ini,
  // hanya bacaan TERAKHIR yang boleh menerapkan keys/terpotong/
  // penanda belum-sinkron. Bacaan lama yang pulang belakangan
  // (gagal maupun sukses) tidak menimpa daftar segar dan tidak
  // memasang lagi banner palsu.
  const daftarKunciReqRef = useRef(0);

  // Konsolidasi Client: pencarian + muat bertahap daftar (pola
  // halaman Kunci API lama — 25 kartu per muat, R-08).
  const [searchQuery, setSearchQuery] = useState('');
  const [jumlahTampil, setJumlahTampil] = useState(25);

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

  const [copiedKey, tandaiCopiedKey] = useStatusSalin<string | null>(null);
  // B-1865: timer gulir wizard (50ms) — dibatalkan saat unmount agar
  // tidak menyala sesudah lingkungan uji dirobohkan (unhandled error flaky).
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // B-1865 ronde 2 (tinjauan Sonnet PR #85): penanda komponen masih
  // terpasang — handler async yang menjadwalkan timer SESUDAH await
  // wajib memeriksanya, karena cleanup unmount bisa sudah berjalan
  // selama await itu; timer yang dijadwalkan sesudahnya tidak akan
  // pernah dibatalkan dan menyala di komponen yang sudah mati.
  const terpasangRef = useRef(true);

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
    // UI13: kegagalan membaca ulang sesudah mutasi tidak lagi
    // ditelan menjadi null senyap — penanda belum-sinkron dipasang
    // (konfirmasi sukses mutasi pemanggil tetap apa adanya) dan
    // hanya pembacaan yang berhasil yang menghapusnya. Nilai balik
    // null dipertahankan untuk pemanggil yang memerlukannya
    // (mis. sisipan lokal sesudah putar kunci).
    // UI13 zip kedua: token urutan bersama — hasil bacaan yang
    // bukan lagi bacaan terakhir dibuang (state tidak disentuh);
    // nilai baliknya tetap diteruskan agar pemanggil putar kunci
    // tidak menyisipkan duplikat atas daftar yang lebih segar.
    const req = ++daftarKunciReqRef.current;
    try {
      const segar = await api.apiKeys.listAll();
      if (daftarKunciReqRef.current !== req) return segar;
      setKeys(segar.items || []);
      setKeysTerpotong(!!segar.terpotong);
      setDaftarBelumSinkron(null);
      // Pemulihan daftar juga membersihkan galat sumber kunci
      // lama (loadError/sumberGagal) agar QueryError basi tidak
      // tertinggal di atas daftar yang sudah segar; sumber gagal
      // lain tidak ikut terhapus.
      setLoadError(null);
      hapusGagal('client.sumberKunciApi');
      return segar;
    } catch (err: unknown) {
      if (daftarKunciReqRef.current !== req) return null;
      setDaftarBelumSinkron({ galat: err });
      return null;
    }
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

    // UI13 zip kedua: cabang kunci loadData mengambil token
    // urutan daftar yang sama dengan muatDaftarKunci — bacaan
    // pasca-mutasi yang lebih baru membatalkan penerapan hasil
    // cabang ini, dan sebaliknya.
    const reqKunci = ++daftarKunciReqRef.current;
    const kunciP = mulai(() => api.apiKeys.listAll())
      .then((res) => {
        if (loadReqRef.current !== req) return;
        if (daftarKunciReqRef.current !== reqKunci) return;
        setKeys(res?.items || []);
        setKeysTerpotong(!!res?.terpotong);
        setLoadError(null);
        // UI13: pembacaan daftar yang berhasil lewat Segarkan
        // penuh juga menyinkronkan daftar.
        setDaftarBelumSinkron(null);
      })
      .catch((err: unknown) => {
        if (loadReqRef.current !== req) return;
        if (daftarKunciReqRef.current !== reqKunci) return;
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
      tandaiCopiedKey(key);
      toast.success(t('client.teksBerhasilDisalin'), t('client.disalinJudul'));
    } catch (err: unknown) {
      toast.error(t('umum.gagalMenyalin', { pesan: pesanGalatMentah(err) }));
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
        t('client.gagalMembuatKunciPesan', { pesan: pesanGalatMentah(err) }),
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

  const ubahTempelRaw = (nilai: string) => {
    const v = nilai.trim();
    setTempelRaw(v);
    setKunciTerpilih((prev) => (prev ? { ...prev, raw: v } : prev));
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
    const map = new Map<string, NonNullable<APIKeyCardProps['budget']>>();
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
          pesan: pesanGalatMentah(err),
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
        t('client.gagalMemutarKunciPesan', { pesan: pesanGalatMentah(err) }),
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
        t('client.gagalMengubahStatusPesan', { pesan: pesanGalatMentah(err) }),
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

  return {
    keys,
    tools,
    models,
    pemakaian,
    loading,
    loadError,
    daftarBelumSinkron,
    sumberGagal,
    keysTerpotong,
    modelsTerpotong,
    budgetsTerpotong,
    budgetsGagal,
    pemakaianTermuat,
    toolsLoading,
    searchQuery,
    setSearchQuery,
    setJumlahTampil,
    isAllowedOpen,
    selectedKey,
    selectedScopeIds,
    scopeSearch,
    setScopeSearch,
    allowedMentah,
    isSavingAllowed,
    wizardTerbuka,
    setWizardTerbuka,
    modeKunci,
    setModeKunci,
    namaPerangkat,
    setNamaPerangkat,
    tambahModelsRead,
    setTambahModelsRead,
    membuatKunci,
    idKunciLama,
    tempelRaw,
    kunciTerpilih,
    copiedKey,
    deletingKeyId,
    rotatingKeyId,
    togglingKeyId,
    publicBaseURL,
    loadData,
    muatDaftarKunci,
    muatAnggaran,
    handleCopy,
    handleBuatKunci,
    pilihKunciLama,
    ubahTempelRaw,
    rawDipakai,
    kunciAktif,
    perintahSatuBaris,
    budgetByKeyId,
    filteredKeys,
    kunciTampil,
    bukaPaketSetup,
    handleCabut,
    handlePutar,
    handleSakelar,
    scopeOptions,
    filteredScopeOptions,
    handleOpenAllowed,
    scopeSiap,
    keadaanScope,
    galatScope,
    handleRetryScope,
    handleSaveAllowed,
    toggleScopeItem,
    handleSelectAllScopes,
    handleDeselectAllScopes,
    handleCloseAllowed,
    penyediaTakTerwakili,
  };
}
