import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { RoutingRule, Model, Provider } from '../types';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/common/PageHeader';
import { Drawer } from '../components/common/Drawer';
import { Plus, Layers, FlaskConical, ArrowUpRight } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { QueryError } from '../components/common/QueryError';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import { keadaanMuat } from '../lib/keadaanMuat';
import { usePendingPerId } from '../lib/usePendingPerId';
import { PeringatanDaftarTerpotong } from '../components/common/PeringatanDaftarTerpotong';
import {
  PanelSimulasiRouting,
  keadaanAwalSimulasiRouting,
  type KeadaanSimulasiRouting,
  RuleCard,
  CreateRuleDrawer,
  EditRuleDrawer,
  RuleProvidersDrawer,
} from '../components/routing';
import { EmptyState } from '../components/common/EmptyState';
import { Skeleton } from '../components/common/Skeleton';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';
import { getErrorMessage } from '../utils/error';
import { RUTE } from '../lib/navigasi';
import { identitasSesiKini, useIdentitasSesi } from '../lib/identitasSesi';
import {
  umumkanEntitasTerhapus,
  useEntitasTerhapus,
} from '../lib/entitasTerhapus';
import {
  kunciPendingOperasi,
  pendingOperasiBerjalan,
  turunkanIdsPendingOperasi,
  usePendingOperasiModul,
} from '../lib/pendingOperasiModul';
import { catatPenyediaTerhapusDeskripsi } from '../components/routing/types';
import {
  penerimaMutasiHalamanAktif,
  usePenerimaMutasiHalaman,
} from '../lib/penerimaMutasiHalaman';

// Sapuan ronde 11 temuan 2: batas umur state halaman
// per identitas sesi — drawer aturan/simulasi + draf
// sesi lama tidak tampil di sesi pengganti.
export const RoutingRules: React.FC = () => {
  const sesiHalaman = useIdentitasSesi();
  return <IsiRoutingRules key={sesiHalaman ?? 'tanpa-sesi'} />;
};

const IsiRoutingRules: React.FC = () => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();
  const [rules, setRules] = useState<RoutingRule[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [isRulesLoading, setIsRulesLoading] = useState(true);
  // Refaktor UI/UX Des 2026: simulasi keputusan perutean dipindah dari
  // panel sebaris di bawah daftar aturan ke laci yang dibuka aksi
  // sekunder kepala halaman — badan halaman kini HANYA daftar aturan.
  const [isSimulasiOpen, setIsSimulasiOpen] = useState(false);
  // CodeRabbit PR #282 (review 6444390123): keadaan simulasi
  // (masukan + hasil) milik halaman ini, bukan panel di dalam
  // laci — Drawer mengembalikan null saat tertutup sehingga
  // state lokal panel hilang setiap tutup laci, padahal panel
  // sebaris sebelumnya awet. Tutup-buka laci kini memulihkan
  // masukan + hasil, dan lari yang selesai selagi laci tertutup
  // tetap mendarat di sini.
  const [keadaanSimulasi, setKeadaanSimulasi] =
    useState<KeadaanSimulasiRouting>(keadaanAwalSimulasiRouting);

  // Drawer Modals
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<RoutingRule | null>(null);
  const [isProvidersDrawerOpen, setIsProvidersDrawerOpen] = useState(false);
  const [selectedRuleForProviders, setSelectedRuleForProviders] = useState<RoutingRule | null>(null);

  const [rulesError, setRulesError] = useState<{ galat: unknown } | null>(null);
  // B-984 + CodeRabbit PR #282: aturan yang sedang ditoggle
  // (PUT berjalan) dilacak per ID — switch kartu itu nonaktif
  // selama pending, toggle aturan lain tidak mengaktifkannya lagi.
  const togglingRule = usePendingPerId('toggleAturan');
  // B-1072 (Putaran #20 K-02): aturan yang sedang dihapus — pola
  // B-1050: ref sinkron menahan klik kedua bahkan sebelum render
  // ulang (penjaga konfirmasi tunggal lokal dipertahankan).
  // Review Blacksmith PR h-black01#1 ronde 5 temuan 6: ID
  // tampilnya diturunkan dari registry pending modul
  // (hapusAturan, terikat sesi) — ref/state instance hilang
  // saat remount sehingga toggle/edit/hapus aturan yang
  // DELETE-nya berjalan instance lama lolos dari halaman
  // baru. Drawer aturan lain tetap bisa dibuka/dibaca.
  const deletingRuleIdRef = useRef<string | null>(null);
  const pendingHapusAturan = usePendingOperasiModul();
  const deletingRuleIds = turunkanIdsPendingOperasi(
    pendingHapusAturan.kunci,
    'hapusAturan',
    identitasSesiKini(),
  );
  const aturanSedangDihapus = (id: string) =>
    deletingRuleIdRef.current === id ||
    pendingOperasiBerjalan(
      kunciPendingOperasi('hapusAturan', identitasSesiKini(), id),
    );
  // Ronde 7 temuan 3: aturan yang simpan edit/kandidat-
  // nya masih berjalan tidak dibuka dari snapshot pra-
  // mutasi — registry hanya menahan submit kedua,
  // drawer yang dibuka dengan objek lama bisa
  // menyimpan kembali kandidat/bobot lama sesudah
  // kunci lepas. Status diturunkan ke tombol kartu.
  const aturanSedangDisimpanIds = turunkanIdsPendingOperasi(
    pendingHapusAturan.kunci,
    'simpanAturan',
    identitasSesiKini(),
  );
  const aturanSedangDisimpan = (id: string) =>
    pendingOperasiBerjalan(
      kunciPendingOperasi('simpanAturan', identitasSesiKini(), id),
    );
  // Sapuan review Blacksmith PR h-black01#1 ronde 4
  // temuan 3 (pola pool egress): DELETE aturan yang
  // terkonfirmasi sukses menutup drawer edit/penyedia
  // aturan itu + membuang kartunya di halaman yang kini
  // tampil, termasuk instance hasil remount yang membuka
  // kembali drawer-nya selagi DELETE tertahan. Instance
  // pemrakarsa melewati pembuangan kartu pengumumannya
  // sendiri (reload sesudah hapusnya yang menerapkannya,
  // pola Egress), tetapi drawer-nya tetap ditutup.
  const pengumumanSendiriRef = useRef<Set<string>>(new Set());
  const editingRuleRef = useRef<RoutingRule | null>(null);
  editingRuleRef.current = editingRule;
  const selectedRuleRef = useRef<RoutingRule | null>(null);
  selectedRuleRef.current = selectedRuleForProviders;
  // Listener entitas terhapus didaftarkan sesudah loadRules/
  // resetSimulasi di bawah (keduanya dipakai penerima).
  // Refaktor UI/UX Des 2026: panel pemutus sirkuit (beserta reset
  // berkonfirmasi B-229 dan penjaga klik-ganda B-1090) PINDAH ke
  // halaman Kesehatan Sistem — breaker adalah keadaan operasional
  // gateway, bukan konfigurasi aturan. Halaman ini tidak lagi memuat
  // daftar breaker sama sekali.

  // B-449: kegagalan sumber sekunder (model/provider) dicatat
  // sebagai keadaan tersendiri — dulu ditelan sehingga daftar
  // kosongnya terbaca sebagai "0 Terhubung"/pilihan kosong.
  const [modelsError, setModelsError] = useState<{ galat: unknown } | null>(null);
  const [providersError, setProvidersError] = useState<{ galat: unknown } | null>(null);
  // Sumber daftar yang terpotong saat dimuat (sisa V-FF-28): nama sumber
  // yang hasil listAll-nya bertanda `terpotong`, untuk peringatan visual.
  // PR-I4: nama sumber sebagai kunci kamus, diterjemahkan saat tampil.
  const [sumberTerpotong, setSumberTerpotong] = useState<KunciBahasa[]>([]);

  // Review 6446646794: reset simulasi segera sesudah mutasi
  // aturan berhasil, SEBELUM loadRules — hasil/lari dari
  // konfigurasi lama tidak boleh tampil atau mendarat selama
  // muat ulang berjalan, dan muat ulang yang GAGAL tidak boleh
  // membiarkan hasil konfigurasi lama tampil sebagai terbaru.
  // Reset sesudah muat ulang berhasil di loadRules dipertahankan
  // (muat ulang lain pun mengubah konfigurasi yang teramati).
  // Masukan simulasi dipertahankan.
  const resetSimulasi = () =>
    setKeadaanSimulasi((prev) => ({
      ...prev,
      hasil: null,
      galat: null,
      berjalan: false,
      lari: prev.lari + 1,
    }));

  // Sapuan review 6451829319: galat simulasi awet di halaman
  // tanpa penanda umur — tutup-buka laci tidak boleh
  // menampilkannya lagi sebagai keadaan kini (aturan/model
  // bisa berubah konsol lain di antaranya), dan lari yang
  // masih berjalan saat laci dibuka lagi tidak boleh
  // menerbitkan galat lama sesudahnya. Buka laci mengosongkan
  // galat + menaikkan seq lari + melepas berjalan; masukan
  // dan hasil sukses tetap pulih seperti perilaku terkunci
  // review 6444390123.
  const bukaSimulasi = () => {
    setKeadaanSimulasi((prev) =>
      prev.galat === null && !prev.berjalan
        ? prev
        : { ...prev, galat: null, berjalan: false, lari: prev.lari + 1 },
    );
    setIsSimulasiOpen(true);
  };

  // Audit tahap 3: penjaga balapan muat — panggilan lama yang
  // selesai belakangan tidak menimpa data yang lebih baru, dan
  // hanya panggilan terakhir yang mematikan loading.
  // Sapuan review 6449798751 (pola Egress): data tampil tiap
  // sumber berversi — bacaan sukses yang lebih baru dari data
  // tampil sumber itu diterapkan walau bukan permintaan
  // terakhir (refresh kedua yang mulai lalu gagal tidak
  // membuang bacaan sukses pertama), dan kegagalan permintaan
  // terakhir tetap berpenanda data terakhir per sumber.
  const loadSeqRef = useRef(0);
  const versiDataTampilRef = useRef({ rules: 0, models: 0, providers: 0 });
  const loadRules = async () => {
    const seq = ++loadSeqRef.current;
    setIsRulesLoading(true);
    try {
      const [resRules, resModels, resProv] = await Promise.allSettled([
        api.routing.listAll(),
        api.models.listAll(),
        api.providers.listAll(),
      ]);
      const terakhir = loadSeqRef.current === seq;
      const versi = versiDataTampilRef.current;
      // Sumber yang bacaan suksesnya benar-benar diterapkan
      // panggilan ini — penanda terpotong di bawah mengikutinya.
      const diterapkan = { rules: false, models: false, providers: false };

      if (resRules.status === 'fulfilled' && seq > versi.rules) {
        versi.rules = seq;
        diterapkan.rules = true;
        setRules(resRules.value?.items || []);
        if (terakhir) setRulesError(null);
        // CodeRabbit PR #282 (review 6445528173): aturan berhasil
        // dimuat ulang (sesudah toggle/simpan/hapus, atau muat
        // ulang lain) — hasil simulasi lama dihitung dari
        // konfigurasi sebelumnya dan tidak boleh tampil sebagai
        // konfigurasi terbaru. Kosongkan hasil + galat, reset
        // berjalan, naikkan seq lari agar lari yang sedang
        // berjalan tidak mendaratkan hasil lama sesudahnya.
        // Masukan simulasi dipertahankan. Muat ulang yang GAGAL
        // tidak mereset di sini: daftar lama berlabel data
        // terakhir — tetapi mutasi yang mendahului muat ulang
        // itu sudah mereset lewat resetSimulasi di handler-nya
        // (review 6446646794).
        resetSimulasi();
      } else if (resRules.status === 'rejected' && terakhir) {
        const err = resRules.reason;
        setRulesError({ galat: err });
      }

      if (resModels.status === 'fulfilled' && seq > versi.models) {
        versi.models = seq;
        diterapkan.models = true;
        setModels(resModels.value?.items || []);
        if (terakhir) setModelsError(null);
      } else if (resModels.status === 'rejected' && terakhir) {
        const err = resModels.reason;
        setModelsError({ galat: err });
      }

      if (resProv.status === 'fulfilled' && seq > versi.providers) {
        versi.providers = seq;
        diterapkan.providers = true;
        const pItems = Array.isArray(resProv.value) ? resProv.value : resProv.value?.items;
        setProviders(pItems || []);
        if (terakhir) setProvidersError(null);
      } else if (resProv.status === 'rejected' && terakhir) {
        const err = resProv.reason;
        setProvidersError({ galat: err });
      }

      // Penanda terpotong per sumber (sisa V-FF-28): daftar yang tidak
      // terbaca utuh tidak boleh tampil seolah lengkap. Audit tahap 3:
      // sumber yang refetch-nya DITOLAK mempertahankan flag lama —
      // data lamanya masih tampil, jadi peringatan kelengkapannya
      // tidak boleh hilang hanya karena muat ulang gagal. Sapuan
      // review 6449798751: flag hanya mengikuti bacaan yang
      // benar-benar diterapkan; bacaan sukses yang lebih lama
      // dari data tampil (dibuang versi) mempertahankan flag
      // data tampilnya.
      setSumberTerpotong((prev) => {
        const terpotong: KunciBahasa[] = [];
        const nilai = (
          hasil: PromiseSettledResult<{ terpotong?: boolean } | unknown[]>,
          kunci: KunciBahasa,
          sumberDiterapkan: boolean,
        ) => {
          if (hasil.status === 'fulfilled' && sumberDiterapkan) {
            if (!Array.isArray(hasil.value) && hasil.value?.terpotong) terpotong.push(kunci);
          } else if (prev.includes(kunci)) {
            terpotong.push(kunci);
          }
        };
        nilai(resRules, 'perutean.sumberAturanRouting', diterapkan.rules);
        nilai(resModels, 'perutean.sumberModel', diterapkan.models);
        nilai(resProv, 'perutean.sumberProvider', diterapkan.providers);
        return terpotong;
      });
    } catch (err: unknown) {
      if (loadSeqRef.current === seq) setRulesError({ galat: err });
    } finally {
      if (loadSeqRef.current === seq) setIsRulesLoading(false);
    }
  };

  // Review Blacksmith PR h-black01#1 ronde 5 temuan 2:
  // penerima penghapusan aturan (instance hasil remount)
  // membatalkan simulasi lama/berjalan + membatasi versi
  // bacaan aturan pada seq terakhir yang sudah dimulai —
  // GET aturan pra-DELETE yang sudah selesai tetapi baru
  // diterapkan sesudah Promise.allSettled (GET model
  // tertahan) tidak memasukkan aturan terhapus kembali,
  // dan GET konfirmasi yang gagal tidak menghidupkannya.
  // Instance pemrakarsa melewati pembuangan kartu +
  // reload pengumumannya sendiri (handler hapusnya sudah
  // resetSimulasi + loadRules), drawer-nya tetap ditutup.
  useEntitasTerhapus('aturanPerutean', (ruleId) => {
    setEditingRule((prev) => (prev?.id === ruleId ? null : prev));
    setIsEditOpen((prev) =>
      editingRuleRef.current?.id === ruleId ? false : prev,
    );
    setSelectedRuleForProviders((prev) =>
      prev?.id === ruleId ? null : prev,
    );
    setIsProvidersDrawerOpen((prev) =>
      selectedRuleRef.current?.id === ruleId ? false : prev,
    );
    if (pengumumanSendiriRef.current.delete(ruleId)) return;
    // Ronde 8 temuan 12: reset simulasi + muat ulang adalah
    // milik tunggal tanganiMutasiAturan handler DELETE
    // (yang menjangkau penerima halaman hasil remount);
    // listener ini hanya menutup drawer, membatasi versi
    // bacaan, dan menyaring kartu — tidak merekonsiliasi
    // kedua kalinya.
    versiDataTampilRef.current.rules = loadSeqRef.current;
    setRules((prev) => prev.filter((r) => r.id !== ruleId));
  });

  // Review Blacksmith PR h-black01#1 ronde 5 temuan 1:
  // penghapusan penyedia memperbarui Perutean yang sudah
  // terbuka — kartu kandidat terakhir [A] yang penyedianya
  // terhapus sebenarnya berlaku terhadap semua penyedia,
  // bukan tetap terbatas ke A. Simulasi dibatalkan, versi
  // bacaan ketiga sumber dibatasi seq terakhir yang sudah
  // dimulai (bacaan pra-DELETE yang baru diterapkan
  // sesudahnya tidak menghidupkan A), A disaring dari
  // daftar penyedia + kandidat aturan, lalu dimuat ulang.
  // Daftar model induk sengaja tidak diganti array-nya
  // (efek inisialisasi EditRuleDrawer bergantung padanya
  // dan akan membuang draf); pemetaan model lokal
  // disaring drawer kandidat sendiri. Drawer kandidat terbuka
  // menyaring drafnya sendiri (RuleProvidersDrawer) tanpa
  // re-init; objek aturan terpilih sengaja tidak diganti
  // di sini agar efek inisialisasi drawer tidak membuang
  // draf bobot penyedia lain.
  useEntitasTerhapus('penyedia', (providerId) => {
    catatPenyediaTerhapusDeskripsi(
      identitasSesiKini(),
      providerId,
      providers.find((p) => p.id === providerId)?.name ?? '',
    );
    resetSimulasi();
    const batas = loadSeqRef.current;
    versiDataTampilRef.current = {
      rules: batas,
      models: batas,
      providers: batas,
    };
    setProviders((prev) => prev.filter((p) => p.id !== providerId));
    setRules((prev) =>
      prev.map((r) =>
        r.providers?.some((p) => p.provider_id === providerId)
          ? {
              ...r,
              providers: r.providers.filter(
                (p) => p.provider_id !== providerId,
              ),
            }
          : r,
      ),
    );
    void loadRules();
  });

  useEffect(() => {
    void loadRules();
  }, []);

  // Ronde 7 temuan 4: halaman ini penerima
  // penyelesaian mutasi aturan sesi yang sama —
  // simpan/toggle/hapus yang selesai sesudah remount
  // menyegarkan daftar + membatalkan simulasi halaman
  // yang kini tampil, bukan instance lama.
  usePenerimaMutasiHalaman('perutean', () => {
    resetSimulasi();
    void loadRules();
  });
  const tanganiMutasiAturan = (sesiAsal?: string | null) => {
    // Ronde 10 temuan 5: penyelesaian sesi lama tidak
    // jatuh ke fallback closure sesi pengganti.
    if (sesiAsal !== undefined && identitasSesiKini() !== sesiAsal) return;
    const penerima =
      sesiAsal !== undefined
        ? penerimaMutasiHalamanAktif('perutean', sesiAsal)
        : null;
    if (penerima) {
      penerima();
      return;
    }
    resetSimulasi();
    void loadRules();
  };


  const handleToggle = async (r: RoutingRule) => {
    // B-691: pertahanan lapis kedua di belakang switch yang
    // nonaktif — tidak ada toggle atas kartu aturan basi.
    // PR-8 (Blacksmith P1): baris lama selama muat ulang juga
    // dikunci — payload/keadaan pra-refresh tidak boleh menulis.
    if (isRulesLoading) return;
    if (rulesError != null && rules.length > 0) return;
    if (aturanSedangDihapus(r.id) || aturanSedangDisimpan(r.id)) return;
    // B-984: pertahanan lapis kedua di belakang switch kartu yang
    // nonaktif — tidak ada PUT toggle kedua atas aturan yang sama
    // selama PUT pertamanya berjalan.
    if (!togglingRule.mulai(r.id)) return;
    const sesiAsalToggle = identitasSesiKini();
    try {
      await api.routing.toggle(r.id, !r.enabled);
      if (identitasSesiKini() !== sesiAsalToggle) return;
      toast.success(t(!r.enabled ? 'perutean.aturanDiaktifkan' : 'perutean.aturanDinonaktifkan'), t('perutean.statusAturanDiubah'));
      tanganiMutasiAturan(sesiAsalToggle);
    } catch (err: unknown) {
      if (identitasSesiKini() !== sesiAsalToggle) return;
      toast.error(t('perutean.gagalUbahStatusAturan', { pesan: getErrorMessage(err) }));
      // Sapuan review 6463615657: PUT toggle gagal bisa
      // terapan di server — simulasi direset + daftar dimuat
      // ulang membaca status sebenarnya.
      tanganiMutasiAturan(sesiAsalToggle);
    } finally {
      // Hanya lepas indikator milik aturan ini.
      togglingRule.selesai(r.id);
    }
  };

  const handleDelete = async (id: string) => {
    // B-714 (Fase 36): hapus adalah tulis destruktif atas
    // kartu basi — Fase 35 hanya membekukan toggle.
    if (isRulesLoading) return;
    if (rulesError != null && rules.length > 0) return;
    if (aturanSedangDisimpan(id)) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — hapus kedua selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua.
    if (deletingRuleIdRef.current !== null) return;
    const sesiAsal = identitasSesiKini();
    // Ronde 5 temuan 6: kunci registry diambil SEBELUM
    // konfirmasi — instance hasil remount tidak membuka
    // konfirmasi/DELETE kedua dan aksi atas aturan ini
    // terkunci di sana; batal/gagal melepasnya di finally.
    const kunciHapus = kunciPendingOperasi('hapusAturan', sesiAsal, id);
    if (!pendingHapusAturan.mulai(kunciHapus)) return;
    deletingRuleIdRef.current = id;
    try {
      const target = rules.find((r) => r.id === id);
      const confirmed = await confirmModal({
        title: t('perutean.hapusAturanJudul'),
        message: target
          ? t('perutean.hapusAturanPesanNama', { nama: target.name })
          : t('perutean.hapusAturanPesan'),
        danger: true,
        confirmText: t('perutean.yaHapusAturan'),
      });
      // Ronde 10 temuan 4: konfirmasi terikat sesi pembuka.
      if (!confirmed || identitasSesiKini() !== sesiAsal) return;

      await api.routing.delete(id);
      pengumumanSendiriRef.current.add(id);
      umumkanEntitasTerhapus('aturanPerutean', id, sesiAsal);
      if (identitasSesiKini() !== sesiAsal) return;
      toast.success(t('perutean.aturanDihapusPesan'), t('perutean.aturanDihapusJudul'));
      tanganiMutasiAturan(sesiAsal);
    } catch (err: unknown) {
      if (identitasSesiKini() !== sesiAsal) return;
      toast.error(t('perutean.gagalMenghapus', { pesan: getErrorMessage(err) }));
      // Sapuan review 6463615657: DELETE gagal bisa terapan
      // di server — simulasi direset + daftar dimuat ulang
      // membaca keadaan sebenarnya.
      tanganiMutasiAturan(sesiAsal);
    } finally {
      deletingRuleIdRef.current = null;
      pendingHapusAturan.selesai(kunciHapus);
    }
  };

  // Review 6446646794 + ronde 8 temuan 7: onReconcile drawer
  // buat/edit/provider dipanggil tepat sekali sesudah
  // permintaan tulis diterbitkan (sukses maupun galat
  // ambigu), jadi reset simulasi di sini mendahului
  // loadRules yang membaca keadaan sebenarnya.
  // tanganiMutasiAturan didefinisikan di atas
  // handleToggle (penerima mutasi halaman).

  const handleOpenEdit = (r: RoutingRule) => {
    // B-714: drawer edit membangun payload utuh dari objek
    // aturan — aturan basi tidak boleh dibuka untuk diedit
    // (pola yang ditutup B-691 untuk Edit di halaman Egress).
    // PR-8 (Blacksmith P1): selama refresh sesudah simpan pertama
    // baris lama masih tampil — membuka Ubah darinya membangun
    // payload pra-simpan sehingga simpan kedua membatalkan yang
    // pertama. Dikunci sampai muat ulang selesai.
    if (isRulesLoading) return;
    if (rulesError != null && rules.length > 0) return;
    if (aturanSedangDihapus(r.id) || aturanSedangDisimpan(r.id)) return;
    setEditingRule(r);
    setIsEditOpen(true);
  };

  const handleOpenProviders = (r: RoutingRule) => {
    // B-714: drawer provider menyimpan bobot untuk objek
    // aturan yang sama — gerbang yang sama.
    if (isRulesLoading) return;
    if (rulesError != null && rules.length > 0) return;
    if (aturanSedangDihapus(r.id) || aturanSedangDisimpan(r.id)) return;
    setSelectedRuleForProviders(r);
    setIsProvidersDrawerOpen(true);
  };

  // B-449: nama + alasan sumber sekunder yang gagal, untuk banner
  // halaman dan penanda di dalam drawer aturan.
  const sumberGagalBagian: string[] = [];
  if (modelsError) sumberGagalBagian.push(t('perutean.sumberModelGalat', { pesan: getErrorMessage(modelsError.galat) }));
  if (providersError) sumberGagalBagian.push(t('perutean.sumberPenyediaGalat', { pesan: getErrorMessage(providersError.galat) }));
  const sumberGagal = sumberGagalBagian.length > 0 ? sumberGagalBagian.join('; ') : null;

  // B-674: banner halaman sadar keadaan PER SUMBER — sumber yang
  // gagal saat daftar lamanya masih ada berarti nama pada kartu
  // memakai DATA TERAKHIR (pola eksplisit B-554 Budgets), bukan
  // "belum terukur"; rumusan "belum terukur, bukan kosong" hanya
  // sah bila daftar sumber itu memang belum pernah termuat.
  // (Prop sumberGagal ke drawer tidak berubah: drawer menggerbang
  // simpan sepenuhnya apa pun cabangnya.)
  const sumberBasiBagian: string[] = [];
  const sumberKosongBagian: string[] = [];
  if (modelsError) (models.length > 0 ? sumberBasiBagian : sumberKosongBagian).push(t('perutean.sumberModelGalat', { pesan: getErrorMessage(modelsError.galat) }));
  if (providersError) (providers.length > 0 ? sumberBasiBagian : sumberKosongBagian).push(t('perutean.sumberPenyediaGalat', { pesan: getErrorMessage(providersError.galat) }));
  const sumberBasi = sumberBasiBagian.length > 0 ? sumberBasiBagian.join('; ') : null;
  const sumberKosong = sumberKosongBagian.length > 0 ? sumberKosongBagian.join('; ') : null;
  const modelsBasi = modelsError != null && models.length > 0;
  const providersBasi = providersError != null && providers.length > 0;
  // B-691 (Fase 35): sumber UTAMA halaman (daftar aturan)
  // basi — muat ulang aturan gagal sementara daftar lamanya
  // tampil. Toggle kartu dibekukan selama keadaan ini.
  const rulesBasi = rulesError != null && rules.length > 0;
  // PR-8 (Blacksmith P1): kunci kartu yang sama selama muat ulang
  // berjalan (baris lama tampil), bukan hanya sesudahnya gagal.
  const rulesTerkunci = rulesBasi || isRulesLoading;

  // B-714: penjaga simpan drawer Edit/Providers membaca
  // sumberGagal (sumber sekunder) — keadaan rules basi wajib
  // ikut di dalamnya, supaya drawer yang SUDAH terbuka saat
  // muat ulang gagal pun tidak bisa menyimpan payload dari
  // objek aturan basi.
  const sumberGagalDrawer = rulesBasi
    ? sumberGagal
      ? `${sumberGagal}; ${t('perutean.sumberAturanRouting')}`
      : t('perutean.sumberAturanRouting')
    : sumberGagal;

  return (
    <div className="space-y-6">
      <PageHeader
        description={
          <>
            {t('perutean.deskripsi')}{' '}
            {/* Refaktor UI/UX Des 2026: tautan senyap bagi operator
                yang mencari panel pemutus sirkuit di tempat lamanya.
                Halaman ini tidak menerima onNavigate — tautan hash
                biasa, dilewatkan App ke penjaga navigasi (B-1222). */}
            <a
              href={`#${RUTE.kesehatan}`}
              className="inline-flex items-center gap-0.5 text-text-muted hover:text-text-primary underline-offset-2 hover:underline whitespace-nowrap min-h-[44px] sm:pointer-fine:min-h-[28px]"
            >
              {t('perutean.pemutusDiKesehatan')}
              <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
            </a>
          </>
        }
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={bukaSimulasi}
              icon={<FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />}
              className="whitespace-nowrap"
            >
              {t('perutean.simulasiBuka')}
            </Button>
            {/* B-1672/B-1673 (pola B-1665): CTA header disembunyikan
                pada keadaan kosong yang sudah termuat — EmptyState
                membawa "Tambah Aturan Pertama" sendiri; dua CTA
                setara tidak tampil bersamaan. Tetap tampil saat ada
                data atau muat gagal (anti-kedip). */}
            {rules.length > 0 || (!isRulesLoading && rulesError != null) ? (
              <Button
                variant="primary"
                size="md"
                onClick={() => setIsCreateOpen(true)}
                icon={<Plus className="w-4 h-4" />}
                className="whitespace-nowrap justify-center"
              >
                {t('perutean.tambahAturan')}
              </Button>
            ) : null}
          </>
        }
      />

      {rulesError && (
        <div className="mb-4">
          <QueryError message={getErrorMessage(rulesError.galat)} onRetry={() => void loadRules()} />
        </div>
      )}

      {/* B-668: penanda "data terakhir" persisten standar B-650 —
          QueryError di atas tidak menyatakan daftar aturan di
          bawahnya adalah data terakhir saat muat ulang gagal. */}
      {rulesError != null && rules.length > 0 && <PenandaDataTerakhir />}

      {sumberTerpotong.length > 0 && (
        <PeringatanDaftarTerpotong sumber={sumberTerpotong.map((k) => t(k)).join(', ')} className="mb-4" />
      )}

      {sumberGagal && (
        <div role="alert" className="mb-4 text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3 flex items-center justify-between gap-3">
          <span>
            {sumberBasi && <>{t('perutean.bannerBasiNama', { sumber: sumberBasi })} </>}
            {sumberKosong && <>{t('perutean.bannerKosongDaftar', { sumber: sumberKosong })}</>}
          </span>
          <Button variant="secondary" size="sm" onClick={() => void loadRules()}>
            {t('umum.cobaLagi')}
          </Button>
        </div>
      )}

      {isRulesLoading && rules.length === 0 ? (
        <div role="status" aria-busy="true" aria-label={t('perutean.memuatDaftar')}>
        <div className="space-y-3 animate-pulse" aria-hidden="true">
          {[...Array(3)].map((_, idx) => (
            <div key={idx} className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 space-y-3">
              <div className="flex items-center gap-3">
                <Skeleton className="w-9 h-9 rounded-full" />
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
              <Skeleton className="h-12" />
            </div>
          ))}
        </div>
        </div>
      ) : keadaanMuat({ memuat: isRulesLoading, gagal: rulesError != null, jumlah: rules.length }) === 'gagal' ? (
        // B-409: muatan aturan gagal — daftar kosong berarti belum
        // terukur, bukan "belum ada aturan". QueryError di atas
        // membawa rincian + coba lagi.
        <EmptyState
          icon={<Layers className="w-5 h-5" />}
          title={t('perutean.belumDapatDimuat')}
          description={t('perutean.belumTerukur')}
        />
      ) : rules.length === 0 ? (
        <EmptyState
          icon={<Layers className="w-5 h-5" />}
          title={t('perutean.belumAdaAktif')}
          description={t('perutean.konfigurasiPertama')}
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsCreateOpen(true)}
              icon={<Plus className="w-4 h-4" />}
              className="h-9 px-4 text-xs font-semibold"
            >
              {t('perutean.tambahAturanPertama')}
            </Button>
          }
        />
      ) : (
        <div className="space-y-3" aria-busy={isRulesLoading}>
          {rules.map((r) => (
            <RuleCard
              key={r.id}
              rule={r}
              models={models}
              providers={providers}
              modelsBasi={modelsBasi}
              providersBasi={providersBasi}
              rulesBasi={rulesTerkunci}
              isToggling={togglingRule.ids.has(r.id)}
              isDeleting={deletingRuleIds.has(r.id)}
              isSaving={aturanSedangDisimpanIds.has(r.id)}
              onEdit={handleOpenEdit}
              onConfigureProviders={handleOpenProviders}
              onToggle={handleToggle}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}

      {/* Simulasi keputusan awal (D13): hipotesis berlabel jelas,
          terpisah dari jalur aktual (riwayat permintaan). Refaktor
          UI/UX Des 2026: kini di laci — alat bantu sesekali, bukan
          bagian badan halaman; label hipotesis tetap di puncak isi
          laci (milik PanelSimulasiRouting). */}
      <Drawer
        isOpen={isSimulasiOpen}
        onClose={() => setIsSimulasiOpen(false)}
        lebar="lebar"
        title={
          <span className="inline-flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-text-muted" aria-hidden="true" />
            {t('perutean.simulasiJudul')}
          </span>
        }
        subtitle={t('perutean.simulasiDeskripsi')}
      >
        <PanelSimulasiRouting
          models={models}
          keadaan={keadaanSimulasi}
          onKeadaanChange={setKeadaanSimulasi}
          modelGalat={modelsError ? getErrorMessage(modelsError.galat) : null}
          modelMemuat={isRulesLoading && models.length === 0 && !modelsError}
          modelTerpotong={sumberTerpotong.includes('perutean.sumberModel')}
        />
      </Drawer>

      {/* Drawer Buat Routing Rule */}
      <CreateRuleDrawer
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        models={models}
        providers={providers}
        onReconcile={tanganiMutasiAturan}
        sumberGagal={sumberGagal}
        sumberBasi={sumberBasi}
        sumberKosong={sumberKosong}
      />

      {/* Drawer Edit Routing Rule */}
      <EditRuleDrawer
        isOpen={isEditOpen}
        onClose={() => {
          setIsEditOpen(false);
          setEditingRule(null);
        }}
        rule={editingRule}
        models={models}
        providers={providers}
        onReconcile={tanganiMutasiAturan}
        sumberGagal={sumberGagalDrawer}
        sumberBasi={sumberBasi}
        sumberKosong={sumberKosong}
      />

      {/* Drawer Edit Penyedia & Bobot */}
      <RuleProvidersDrawer
        isOpen={isProvidersDrawerOpen}
        onClose={() => {
          setIsProvidersDrawerOpen(false);
          setSelectedRuleForProviders(null);
        }}
        rule={selectedRuleForProviders}
        models={models}
        providers={providers}
        onReconcile={tanganiMutasiAturan}
        sumberGagal={sumberGagalDrawer}
        sumberBasi={sumberBasi}
        sumberKosong={sumberKosong}
      />
    </div>
  );
};
