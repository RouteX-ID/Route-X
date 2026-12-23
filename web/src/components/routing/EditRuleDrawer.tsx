import React, { useEffect, useRef, useState } from 'react';
import type { RoutingRule, Model, Provider } from '../../types';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { InputBilangan } from '../common/InputBilangan';
import { Select } from '../common/Select';
import { ComboBuilder } from './ComboBuilder';
import { GalatField } from '../common/GalatField';
import { BannerSumberGagal } from './BannerSumberGagal';
import { useToast } from '../../context/ToastContext';
import { usePenjagaPerubahan } from '../../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';
import { api } from '../../api/client';
import {
  Zap,
  Layers,
  Settings,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  LABEL_STRATEGI,
  pipelineKosong,
  parsePipeline,
  parsePipelineDariTag,
  bangunPipeline,
  bangunPayloadUpdate,
  validasiPipeline,
  validasiAlias,
  type ComboPipeline,
} from '../../lib/rulePipeline';
import { getRuleMode, bangunDeskripsiAutoModelOnly, normalisasiDeskripsiAutoModelOnly, adalahDeskripsiAutoModelOnly, daftarPenyediaTerhapusDeskripsi } from './types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import { getErrorMessage } from '../../utils/error';
import { useEntitasTerhapus } from '../../lib/entitasTerhapus';
import { useGenerasiLapisan } from '../../lib/useGenerasiLapisan';
import { identitasSesiKini } from '../../lib/identitasSesi';
import {
  kunciPendingOperasi,
  pendingOperasiBerjalan,
  turunkanIdsPendingOperasi,
  usePendingOperasiModul,
} from '../../lib/pendingOperasiModul';

export interface EditRuleDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  rule: RoutingRule | null;
  models: Model[];
  providers: Provider[];
  onReconcile: (sesiAsal?: string | null) => void;
  // B-449: nama sumber (model/provider) yang gagal dimuat di halaman
  // induk — daftar kosong di drawer berarti belum terukur.
  sumberGagal?: string | null;
  // B-679: keadaan per sumber dari halaman induk untuk banner
  // drawer yang sadar-keadaan (basi vs kosong), sejajar banner
  // halaman B-674.
  sumberBasi?: string | null;
  sumberKosong?: string | null;
}

interface EditRuleFormState {
  name: string;
  description: string;
  priority: number;
  strategy: string;
  max_attempts: number;
  backoff_ms: number;
  failure_threshold: number;
  open_duration_ms: number;
  half_open_probes: number;
}

export const EditRuleDrawer: React.FC<EditRuleDrawerProps> = ({
  isOpen,
  onClose,
  rule,
  models,
  providers,
  onReconcile,
  sumberGagal,
  sumberBasi,
  sumberKosong,
}) => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();
  const [editMode, setEditMode] = useState<'model_only' | 'combo_routing'>('model_only');
  const [editTargetModelId, setEditTargetModelId] = useState('');
  const [editTargetProviderId, setEditTargetProviderId] = useState('');
  // B-926: galat validasi kirim terhubung ke field pemiliknya
  // (aria-invalid + aria-describedby via prop error Select / GalatField),
  // bukan toast-saja. Toast dipertahankan sebagai pengumuman tambahan.
  // PR-I4: galat inline sebagai kunci+nilai agar tampil
  // mengikuti bahasa aktif (pola InputBilangan PR-I3).
  type GalatKunci = { kunci: KunciBahasa; nilai?: Record<string, string> };
  const [galatModel, setGalatModel] = useState<GalatKunci | null>(null);
  const [galatProvider, setGalatProvider] = useState<GalatKunci | null>(null);
  const [galatRegistry, setGalatRegistry] = useState<GalatKunci | null>(null);
  // Penanda ikatan provider disentuh operator (audit3 V-FF-01): pilihan
  // provider di drawer ini hanya sanggup menampilkan SATU provider, jadi
  // tanpa penanda ini aturan yang terikat ke >= 2 provider selalu tersimpan
  // kembali sebagai [] — ikatan lamanya terhapus oleh edit yang tidak
  // bermaksud menyentuhnya sama sekali.
  const [providerDiubah, setProviderDiubah] = useState(false);
  // Penanda deskripsi hasil generator saat inisialisasi (cocok
  // persis model + salah satu penyedia tersimpan). Bila target
  // berubah dan deskripsi tidak disunting operator, deskripsi
  // dibangun ulang dari target baru saat simpan — bukan
  // mempertahankan target lama sebagai catatan kustom.
  const [deskripsiOtomatis, setDeskripsiOtomatis] = useState(false);
  // Ronde 13 temuan 8: penyedia yang dirujuk deskripsi
  // otomatis saat inisialisasi (id + nama; nama ditangkap
  // karena daftar penyedia sesudah reload tidak lagi
  // memuat yang terhapus).
  const [rujukanDeskripsiAuto, setRujukanDeskripsiAuto] = useState<{
    id: string;
    nama: string;
  } | null>(null);
  const [editVirtualAlias, setEditVirtualAlias] = useState('');
  const [editPipeline, setEditPipeline] = useState<ComboPipeline>(pipelineKosong());
  const [showEditAdvanced, setShowEditAdvanced] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // FE-21 (issue #49): nama kolom angka yang teksnya sedang tak
  // sah, dilaporkan tiap InputBilangan lewat onValidityChange.
  // Selama himpunan ini tak kosong, simpan ditahan — tanpa ini
  // simpan berhasil memakai nilai lama selagi kolom menampilkan
  // galat (nilai yang operator lihat ≠ nilai yang tersimpan).
  const [kolomTakSah, setKolomTakSah] = useState<ReadonlySet<string>>(new Set());
  const catatValiditas = (nama: string) => (sah: boolean) => {
    setKolomTakSah((prev) => {
      if (sah === !prev.has(nama)) return prev;
      const next = new Set(prev);
      if (sah) next.delete(nama);
      else next.add(nama);
      return next;
    });
  };

  // Catatan PR #140: tidak ada filter per-mode atas kolomTakSah —
  // InputBilangan melaporkan sah saat dilepas (cleanup FE-21),
  // jadi entri maxAttempts/attemptsCombo terhapus sendiri begitu
  // mode berganti dan kolomnya unmount.

  const [editRuleForm, setEditRuleForm] = useState<EditRuleFormState>({
    name: '',
    description: '',
    priority: 100,
    strategy: 'priority',
    max_attempts: 3,
    backoff_ms: 200,
    failure_threshold: 5,
    open_duration_ms: 30000,
    half_open_probes: 2,
  });

  // B-1241 (Putaran #28): penanda inisialisasi adalah STATE, bukan
  // ref. Ref yang dipasang di akhir efek inisialisasi terlihat oleh
  // efek penangkap potret dalam PASS EFEK YANG SAMA, tetapi closure
  // efek itu berasal dari render pra-inisialisasi — potret yang
  // tertangkap adalah keadaan sebelum inisialisasi, sehingga form
  // selalu kotor sejak dibuka. Sebagai state, penanda ini terpasang
  // dalam batch yang sama dengan setState inisialisasi dan baru
  // terlihat oleh efek penangkap pada RENDER SESUDAHNYA, yang sudah
  // membawa nilai terinisialisasi final (prinsip potret
  // CredentialsTab B-1236).
  const [initBaru, setInitBaru] = useState(false);
  const [potretAwal, setPotretAwal] = useState<string | null>(null);
  // Sapuan review Blacksmith PR h-black01#1 ronde 5
  // temuan 1: penyedia yang DELETE-nya terkonfirmasi
  // selagi drawer terbuka dibersihkan dari target +
  // ikatan tersimpan payload + daftar lokal — draf lain
  // bertahan, ID terhapus tidak terkirim. Potret awal
  // ikut disesuaikan agar pembersihan ini sendiri tidak
  // terbaca sebagai edit operator.
  const [penyediaTerhapus, setPenyediaTerhapus] = useState<ReadonlySet<string>>(
    new Set(),
  );
  useEntitasTerhapus('penyedia', (id) => {
    setPenyediaTerhapus((prev) =>
      prev.has(id) ? prev : new Set(prev).add(id),
    );
    setEditTargetProviderId((prev) => (prev === id ? '' : prev));
    // Ronde 13 temuan 8: deskripsi otomatis yang masih
    // menyebut penyedia terhapus ini dibangun ulang tanpa
    // via-nya — providerDiubah TIDAK disentuh (flag itu
    // juga mengatur penimpaan ikatan/bobot tersimpan).
    // Deskripsi yang sudah disunting operator (tidak lagi
    // bentuk otomatis persis) adalah kustom, tidak ditimpa.
    let deskripsiBaru: string | null = null;
    if (
      deskripsiOtomatis &&
      rujukanDeskripsiAuto?.id === id &&
      editMode === 'model_only'
    ) {
      const namaModel = models.find(
        (m) => m.id === editTargetModelId,
      )?.model_id;
      if (
        namaModel &&
        adalahDeskripsiAutoModelOnly(
          editRuleForm.description.trim(),
          namaModel,
          rujukanDeskripsiAuto.nama,
        )
      ) {
        const penyediaTersisa =
          editTargetProviderId && editTargetProviderId !== id
            ? providers.find((prov) => prov.id === editTargetProviderId)
                ?.name
            : undefined;
        deskripsiBaru = bangunDeskripsiAutoModelOnly(
          namaModel,
          penyediaTersisa,
        );
        setEditRuleForm((prev) => ({
          ...prev,
          description: deskripsiBaru as string,
        }));
      }
    }
    setPotretAwal((prev) => {
      if (prev === null) return prev;
      try {
        const potret = JSON.parse(prev) as {
          tp?: string;
          f?: { description?: string };
        };
        if (potret.tp !== id && deskripsiBaru === null) return prev;
        return JSON.stringify({
          ...potret,
          tp: potret.tp === id ? '' : potret.tp,
          ...(deskripsiBaru !== null && potret.f
            ? { f: { ...potret.f, description: deskripsiBaru } }
            : {}),
        });
      } catch {
        return prev;
      }
    });
  });
  const providersTampil = providers.filter(
    (prov) => !penyediaTerhapus.has(prov.id),
  );
  const modelsTampil = models.map((m) =>
    m.providers?.some((mp) => penyediaTerhapus.has(mp.provider_id))
      ? {
          ...m,
          providers: m.providers.filter(
            (mp) => !penyediaTerhapus.has(mp.provider_id),
          ),
        }
      : m,
  );
  // Sapuan ronde 5 temuan 4/6: generasi sesi drawer +
  // simpan atas aturan yang DELETE-nya berjalan
  // (registry modul) tidak diterbitkan.
  const generasiLapisan = useGenerasiLapisan(isOpen, rule?.id ?? null, () =>
    setIsSubmitting(false),
  );
  const pendingHapus = usePendingOperasiModul();
  // Ronde 6 temuan 2: dedup simpan aturan yang sama
  // terpisah dari indikator sesi UI.
  const kunciSimpanAturan = rule
    ? kunciPendingOperasi('simpanAturan', identitasSesiKini(), rule.id)
    : null;
  const simpanAturanBerjalan =
    kunciSimpanAturan !== null &&
    pendingHapus.kunci.has(kunciSimpanAturan);
  const aturanSedangDihapus =
    rule != null &&
    turunkanIdsPendingOperasi(
      pendingHapus.kunci,
      'hapusAturan',
      identitasSesiKini(),
    ).has(rule.id);

  // Ronde 6 temuan 3: inisialisasi sesi edit terpisah
  // dari pembaruan daftar referensi — reload Perutean
  // sesudah hapus penyedia (array models baru, isi
  // identik pun) tidak menginisialisasi ulang draf.
  // Daftar models terbaru tetap dipakai opsi/validasi;
  // penyaringan penyedia terhapus terpisah di atas.
  const idDiinisialisasiRef = useRef<string | null>(null);
  useEffect(() => {
    if (!rule || !isOpen) {
      idDiinisialisasiRef.current = null;
      return;
    }
    if (idDiinisialisasiRef.current === rule.id) return;
    idDiinisialisasiRef.current = rule.id;

    // Sapuan review 6451829319: galat validasi upaya simpan
    // sebelumnya tidak ikut ke form yang baru diinisialisasi
    // ini — buka ulang (aturan sama atau lain) mulai bersih,
    // bukan menampilkan galat lama tanpa penanda umur.
    setGalatModel(null);
    setGalatProvider(null);
    setGalatRegistry(null);

    const detected = getRuleMode(rule, models);
    const mMode = detected.mode;

    let cleanDesc = rule.description || '';
    cleanDesc = cleanDesc
      .replace(/\[combo:alias=[^\]]+\]\s*/g, '')
      .replace(/\[combo:pipeline=\[[\s\S]*?\}\]\s*/g, '')
      .replace(/\[combo:tier2=[^\]]+\]\s*/g, '')
      .replace(/^\[model_only\]\s*/, '')
      .replace(/^\[routing\]\s*/, '')
      .trim();
    // B-1108: normalisasi saat baca — deskripsi auto lama yang tersimpan
    // ('Direct 1:1 passthrough …') diterjemahkan saat tampil; data di
    // DB tidak dimigrasi (disimpan ulang dalam bentuk baru saat operator
    // menyimpan dari drawer ini).
    if (mMode === 'model_only') {
      const modelTersimpan = models.find((m) => m.id === rule.match_model_id);
      const namaPenyediaTersimpan = (rule.providers ?? [])
        .map((rp) => providers.find((p) => p.id === rp.provider_id)?.name)
        .filter((n): n is string => Boolean(n));
      // Bentuk tanpa via diperiksa dulu: helper mengembalikan true
      // untuknya apa pun nama penyedia, jadi mencari nama lebih
      // dulu akan menempelkan penyedia pertama secara keliru.
      const tanpaPenyedia = adalahDeskripsiAutoModelOnly(
        cleanDesc,
        modelTersimpan?.model_id,
      );
      const penyediaCocok = tanpaPenyedia
        ? undefined
        : namaPenyediaTersimpan.find((nama) =>
            adalahDeskripsiAutoModelOnly(cleanDesc, modelTersimpan?.model_id, nama),
          );
      // Ronde 14 temuan 9: deskripsi otomatis persis
      // menyebut penyedia yang sudah terhapus sebelum
      // drawer dibuka — bangun ulang tanpa via, bobot
      // penyedia tersisa utuh, kustom persis tidak
      // tersentuh (hanya template persis yang cocok).
      const terhapusCocok =
        !tanpaPenyedia && penyediaCocok === undefined
          ? daftarPenyediaTerhapusDeskripsi(identitasSesiKini()).find(
              (entri) =>
                adalahDeskripsiAutoModelOnly(
                  cleanDesc,
                  modelTersimpan?.model_id,
                  entri.nama,
                ),
            )
          : undefined;
      if (terhapusCocok && modelTersimpan) {
        cleanDesc = bangunDeskripsiAutoModelOnly(modelTersimpan.model_id);
      }
      const otomatis =
        tanpaPenyedia || penyediaCocok !== undefined || !!terhapusCocok;
      setDeskripsiOtomatis(otomatis);
      const rpCocok = penyediaCocok
        ? (rule.providers ?? []).find(
            (rp) =>
              providers.find((prov) => prov.id === rp.provider_id)
                ?.name === penyediaCocok,
          )
        : undefined;
      setRujukanDeskripsiAuto(
        rpCocok && penyediaCocok
          ? { id: rpCocok.provider_id, nama: penyediaCocok }
          : null,
      );
      if (!terhapusCocok) {
        cleanDesc = normalisasiDeskripsiAutoModelOnly(
          cleanDesc,
          modelTersimpan?.model_id,
          penyediaCocok,
        );
      }
    } else {
      setDeskripsiOtomatis(false);
      setRujukanDeskripsiAuto(null);
    }

    const aliasMatch = (rule.description || '').match(/\[combo:alias=([^\]]+)\]/);
    const currAlias =
      (rule.virtual_alias && rule.virtual_alias.trim()) || (aliasMatch ? aliasMatch[1] : '');
    setEditVirtualAlias(currAlias);

    setEditRuleForm({
      name: rule.name || currAlias || '',
      description: cleanDesc,
      priority: rule.priority ?? 100,
      strategy: rule.strategy || 'priority',
      max_attempts: rule.max_attempts ?? 3,
      backoff_ms: rule.backoff_ms ?? 200,
      failure_threshold: rule.failure_threshold ?? 5,
      open_duration_ms: rule.open_duration_ms ?? 30000,
      half_open_probes: rule.half_open_probes ?? 2,
    });

    const pIds = rule.providers
      ? rule.providers
          .map((p) => p.provider_id)
          .filter((pid) => !penyediaTerhapus.has(pid))
      : [];

    setEditTargetModelId(rule.match_model_id || '');
    setEditTargetProviderId(pIds.length === 1 ? pIds[0] : '');
    setProviderDiubah(false);

    if (mMode === 'combo_routing') {
      setEditMode('combo_routing');
      const modelUtama = models.find((m) => m.id === rule.match_model_id);
      const pipeline =
        parsePipeline(rule) ?? parsePipelineDariTag(rule.description, modelUtama?.model_id);
      setEditPipeline(pipeline ?? pipelineKosong());
    } else if (mMode === 'routing') {
      // FE-06 (issue #49): aturan lama bertipe 'routing' (tanpa
      // jsonb pipeline) dulu dikonversi otomatis menjadi combo
      // 1-model dari match_model_id — dan selalu ditolak backend
      // (pipeline wajib >= 2 model unik), jadi aturan legacy tidak
      // bisa disunting sama sekali. Kini ia dibuka sebagai
      // model_only (target model + penyedia sudah diisi di atas);
      // operator dapat beralih ke mode Combo secara eksplisit dan
      // menambah model kedua bila memang ingin mengonversinya.
      setEditMode('model_only');
      setEditPipeline(pipelineKosong());
    } else {
      setEditMode('model_only');
      setEditPipeline(pipelineKosong());
    }
    // B-1053 + B-1241: tandai bahwa potret awal perlu ditangkap
    // ulang sesudah render inisialisasi ini (lihat efek penangkap
    // di bawah) — pembanding keadaan kotor penjaga tutup. Penanda
    // dipasang sebagai state (setInitBaru) dalam batch yang sama
    // dengan seluruh setState inisialisasi di atas.
    setInitBaru(true);
  }, [rule, isOpen, models]);

  // B-1053 (Putaran #19 K-12): potret awal form sesudah
  // inisialisasi dari aturan yang dibuka; menutup drawer saat
  // keadaan kini berbeda dari potret itu wajib konfirmasi buang
  // lewat penjaga bersama.
  const potretKini = JSON.stringify({
    f: editRuleForm,
    m: editMode,
    tm: editTargetModelId,
    tp: editTargetProviderId,
    a: editVirtualAlias,
    pl: editPipeline,
    pu: providerDiubah,
  });
  // B-1241: efek ini bereaksi terhadap STATE initBaru, jadi ia
  // menangkap potret dari render yang sudah memuat nilai
  // terinisialisasi — bukan dari pass efek yang sama dengan
  // inisialisasi. Sesudah menangkap, penanda diturunkan agar
  // render/edit berikutnya tidak menangkap ulang.
  useEffect(() => {
    if (initBaru) {
      setInitBaru(false);
      setPotretAwal(potretKini);
    }
  });
  const formKotor =
    (potretAwal !== null && potretKini !== potretAwal) ||
    // FE-21 (ronde 2 PR #62): kolom angka tak sah tidak mengubah
    // state form (onChange tidak dipanggil), jadi tanpa ini menutup
    // drawer membuang suntingan tanpa konfirmasi.
    kolomTakSah.size > 0;
  const mintaTutup = usePenjagaPerubahan(confirmModal, formKotor);
  // B-1234 (Putaran #27): daftarkan kekotoran ke penjaga navigasi
  // global selama drawer terbuka — penahan hashchange/navigate
  // App ikut menahan draf ini, bukan hanya penjaga tutup lokal.
  useDaftarkanPemeriksaKotor(isOpen, formKotor);
  const handleClose = () => {
    void mintaTutup(onClose);
  };

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (isSubmitting || simpanAturanBerjalan) return;
    if (!rule) return;
    if (
      pendingOperasiBerjalan(
        kunciPendingOperasi('hapusAturan', identitasSesiKini(), rule.id),
      )
    ) {
      return;
    }
    // Sapuan ronde 6 temuan 6: payload membawa ikatan
    // penyedia tersimpan/terpilih — simpan yang
    // menerbitkan ID penyedia yang DELETE-nya berjalan
    // ditolak (mode combo melepas ikatan, dikecualikan).
    const idIkatanPayload =
      editMode !== 'model_only'
        ? []
        : providerDiubah
          ? editTargetProviderId
            ? [editTargetProviderId]
            : []
          : (rule.providers ?? []).map((rp) => rp.provider_id);
    if (
      idIkatanPayload.some((pid) =>
        pendingOperasiBerjalan(
          kunciPendingOperasi('hapusPenyedia', identitasSesiKini(), pid),
        ),
      )
    ) {
      return;
    }
    // B-490: penjaga simpan setara B-445 — selama sumber gagal
    // dimuat, formulir terinisialisasi dari daftar kosong-palsu
    // (model/pipeline yang dipilih operator bukan cerminan data
    // terukur); simpan diblokir, bukan hanya diberi banner.
    if (sumberGagal) {
      toast.error(
        t('perutean.belumDapatSimpanIsi', { sumber: sumberGagal }),
        t('perutean.daftarGagalDimuat'),
      );
      return;
    }
    // FE-21 (ronde 2 PR #62): bersihkan galat inline SEBELUM
    // pemeriksaan kolomTakSah, selaras CreateRuleDrawer — galat
    // lama ikut dibersihkan bila upaya simpan tertahan.
    setGalatModel(null);
    setGalatProvider(null);
    setGalatRegistry(null);
    // FE-21: tahan simpan selama ada kolom angka tak sah —
    // kolom itu menampilkan galat tetapi nilainya tidak pernah
    // sampai ke state, jadi menyimpan sekarang akan menulis
    // nilai lama yang tidak lagi operator lihat.
    if (kolomTakSah.size > 0) {
      toast.error(
        t('perutean.kolomAngkaTidakSah'),
        t('perutean.dataAturanTidakLengkap')
      );
      return;
    }
    setIsSubmitting(true);
    const generasi = generasiLapisan.tangkap();

    try {
      // Mulai dari keadaan tersimpan agar field yang TIDAK diedit formulir ini tetap
      // utuh — ini perbaikan inti bug K2: handler lama menimpa seluruh payload per
      // mode, sehingga operator yang hanya mengganti nama aturan combo kehilangan
      // provider_ids/weights. Setiap mode hanya menimpa field yang dikelolanya.
      const existingProviders = (rule.providers || [])
        .map((p) => p.provider_id)
        .filter((pid) => !penyediaTerhapus.has(pid));
      const existingWeights: Record<string, number> = {};
      (rule.providers || []).forEach((p) => {
        if (p.weight && !penyediaTerhapus.has(p.provider_id)) {
          existingWeights[p.provider_id] = p.weight;
        }
      });

      let payload: Partial<RoutingRule> = bangunPayloadUpdate(
        {
          name: rule.name || '',
          description: rule.description || '',
          priority: rule.priority ?? 100,
          strategy: rule.strategy || 'priority',
          max_attempts: rule.max_attempts ?? 3,
          backoff_ms: rule.backoff_ms ?? 200,
          failure_threshold: rule.failure_threshold ?? 5,
          open_duration_ms: rule.open_duration_ms ?? 30000,
          half_open_probes: rule.half_open_probes ?? 2,
          match_model_id: rule.match_model_id || '',
          provider_ids: existingProviders,
          weights: existingWeights,
          pipeline: rule.pipeline ?? null,
          virtual_alias: rule.virtual_alias ?? '',
        },
        {
          priority: editRuleForm.priority,
          failure_threshold: editRuleForm.failure_threshold,
          open_duration_ms: editRuleForm.open_duration_ms,
          half_open_probes: editRuleForm.half_open_probes,
          backoff_ms: editRuleForm.backoff_ms,
        },
      );

      // Ronde 13 temuan 8 (lapis simpan): rujukan
      // deskripsi otomatis terhapus selagi drawer terbuka
      // dan teksnya masih bentuk otomatis persis ->
      // bangun ulang dari target tersisa; kustom utuh.
      const rujukanTerhapus =
        deskripsiOtomatis &&
        rujukanDeskripsiAuto !== null &&
        penyediaTerhapus.has(rujukanDeskripsiAuto.id) &&
        adalahDeskripsiAutoModelOnly(
          editRuleForm.description?.trim() ?? '',
          modelsTampil.find((m) => m.id === editTargetModelId)?.model_id,
          rujukanDeskripsiAuto.nama,
        );
      const customDesc =
        deskripsiOtomatis &&
        (providerDiubah || editMode === 'combo_routing' || rujukanTerhapus)
          ? ''
          : editRuleForm.description?.trim();

      if (editMode === 'model_only') {
        if (!editTargetModelId) {
          setGalatModel({ kunci: 'perutean.pilihModelTargetDulu' });
          toast.error(t('perutean.pilihModelTargetDulu'), t('perutean.dataAturanTidakLengkap'));
          setIsSubmitting(false);
          return;
        }
        const selModel = modelsTampil.find((m) => m.id === editTargetModelId);
        const selProv = providersTampil.find((p) => p.id === editTargetProviderId);
        const modelName = selModel?.model_id || editTargetModelId;
        // Ikatan provider (V-FF-01): hanya timpa provider_ids/weights bila
        // operator BENAR-BENAR mengubah pilihan provider atau model target
        // (mengubah model memang mereset pilihan provider di UI). Bila
        // tidak disentuh, pertahankan ikatan tersimpan dari payload dasar —
        // termasuk aturan multi-provider yang tidak bisa ditampilkan
        // pilihan tunggalnya di drawer ini.
        const ikatanProvider: Partial<RoutingRule> = providerDiubah
          ? {
              provider_ids: editTargetProviderId ? [editTargetProviderId] : [],
              weights: {},
            }
          : {};
        // Cermin penolakan server (V-FF-11) untuk pilihan provider baru.
        if (
          providerDiubah &&
          editTargetProviderId &&
          selModel?.providers &&
          !selModel.providers.some((mp) => mp.provider_id === editTargetProviderId)
        ) {
          const galat: GalatKunci = {
            kunci: 'perutean.penyediaTidakMemetakan',
            nilai: { penyedia: selProv?.display_name || selProv?.name || editTargetProviderId, model: modelName },
          };
          setGalatProvider(galat);
          toast.error(t(galat.kunci, galat.nilai), t('perutean.dataAturanTidakLengkap'));
          setIsSubmitting(false);
          return;
        }
        payload = {
          ...payload,
          name: editRuleForm.name || `direct-${modelName.replace(/[^a-zA-Z0-9_-]/g, '-')}`,
          // Temuan Codex pada PR ini: strategi mengikuti isian form
          // (yang diinisialisasi dari rule.strategy) — mengeras ke
          // 'priority' membuang strategi aturan legacy
          // (round_robin/weighted/lowest_cost) secara senyap setiap
          // kali aturan itu disunting lewat mode model_only.
          strategy: editRuleForm.strategy || 'priority',
          // V-FF-10: hormati isian Maksimal Percobaan operator (dulu ditimpa 1).
          max_attempts: editRuleForm.max_attempts,
          match_model_id: editTargetModelId,
          ...ikatanProvider,
          pipeline: null,
          virtual_alias: '',
          description: customDesc
            ? `[model_only] ${customDesc}`
            : `[model_only] ${bangunDeskripsiAutoModelOnly(modelName, selProv?.name)}`,
        };
      } else {
        // editMode === 'combo_routing' (Failover & Combo Cascade terpadu)
        const bersih = bangunPipeline(editPipeline);
        // Model hantu dinilai LEBIH DULU daripada validasiPipeline:
        // sesudah FE-06 (MODELS_MIN 2), resep warisan berisi satu
        // model hantu tertutup pesan jumlah minimum, padahal galat
        // yang jujur dan bisa ditindak adalah modelnya sudah tidak
        // terdaftar. Pemeriksaan ini hanya berjalan bila ada model
        // pertama untuk dinilai.
        const modelPertama =
          bersih.models.length > 0
            ? models.find((m) => m.model_id === bersih.models[0])
            : undefined;
        if (bersih.models.length > 0 && !modelPertama) {
          const galat: GalatKunci = { kunci: 'perutean.modelTidakTerdaftar', nilai: { model: bersih.models[0] } };
          setGalatRegistry(galat);
          toast.error(t(galat.kunci, galat.nilai), t('perutean.dataAturanTidakLengkap'));
          setIsSubmitting(false);
          return;
        }
        const errors = [
          ...validasiPipeline(editPipeline),
          validasiAlias(editVirtualAlias, editPipeline),
        ].filter((errItem): errItem is string => typeof errItem === 'string');
        if (errors.length > 0) {
          toast.error(errors[0], t('perutean.dataAturanTidakLengkap'));
          setIsSubmitting(false);
          return;
        }

        // FE-06 (temuan Neon ronde 2 PR #53): pencarian model utama
        // kedua di sini dulu dead code — validasiPipeline yang lolos
        // mensyaratkan models.length >= 2, jadi modelPertama di atas
        // pasti ada. Sisa penjaga ini hanya penyempitan tipe.
        if (!modelPertama) {
          setIsSubmitting(false);
          return;
        }
        const modelUtama = modelPertama;

        const cleanAlias = editVirtualAlias.trim().toLowerCase();
        const namaModel = bersih.models.map(
          (id) => models.find((m) => m.model_id === id)?.display_name || id,
        );

        payload = {
          ...payload,
          name:
            editRuleForm.name ||
            cleanAlias ||
            `combo-${bersih.models[0].replace(/[^a-zA-Z0-9_-]/g, '-')}`,
          strategy: bersih.strategy,
          max_attempts: bersih.attempts,
          match_model_id: modelUtama.id,
          description: customDesc
            ? customDesc
            : t('perutean.deskripsiComboAuto', { strategi: t(LABEL_STRATEGI[bersih.strategy].label), model: namaModel.join(' -> ') }),
          pipeline: bersih,
          virtual_alias: cleanAlias,
          // FE-07 (issue #49): mode Combo melepas ikatan penyedia —
          // payload dasar membawa provider_ids/weights aturan lama
          // (penjaga K2) dan backend menolak kombinasi pipeline +
          // provider_ids (provider_tidak_berlaku_untuk_combo),
          // sehingga transisi dari aturan terikat penyedia macet 400.
          provider_ids: [],
          weights: {},
        };
      }

      const sesiAsalSimpan = identitasSesiKini();
      const kunciSimpan = kunciPendingOperasi(
        'simpanAturan',
        sesiAsalSimpan,
        rule.id,
      );
      if (!pendingHapus.mulai(kunciSimpan)) {
        setIsSubmitting(false);
        return;
      }
      try {
        await api.routing.update(rule.id, payload);
        const namaUpdate = (payload.name as string) || rule.name;
        if (identitasSesiKini() === sesiAsalSimpan) {
          toast.success(t('perutean.aturanDiperbaruiPesan', { nama: namaUpdate }), t('perutean.aturanDiperbaruiJudul'));
          if (generasiLapisan.masihAktif(generasi)) onClose();
        }
      } catch (err: unknown) {
        if (identitasSesiKini() === sesiAsalSimpan) {
          toast.error(t('perutean.gagalMemperbaruiAturan', { pesan: getErrorMessage(err) }));
        }
      } finally {
        pendingHapus.selesai(kunciSimpan);
        // Ronde 8 temuan 7: rekonsiliasi tepat sekali
        // sesudah permintaan diterbitkan, sukses maupun
        // galat transport ambigu.
        onReconcile(sesiAsalSimpan);
        if (generasiLapisan.masihAktif(generasi)) setIsSubmitting(false);
      }
    } catch (err: unknown) {
      toast.error(t('perutean.gagalMemperbaruiAturan', { pesan: getErrorMessage(err) }));
      if (generasiLapisan.masihAktif(generasi)) setIsSubmitting(false);
    }
  };

  return (
    <Drawer
      fokusAwalPadaTutup
      isOpen={isOpen}
      onClose={handleClose}
      title={t('perutean.ubahAturanJudul', { nama: rule?.name || '' })}
      lebar="lebar"
      footer={
        <div className="flex items-center justify-between gap-3 w-full">
          <Button type="button" variant="ghost" size="md" onClick={handleClose}>
            {t('umum.batal')}
          </Button>
          <Button
            type="submit"
            form="edit-routing-rule-form"
            variant="primary"
            size="md"
            isLoading={isSubmitting || simpanAturanBerjalan}
            disabled={!!sumberGagal || aturanSedangDihapus}
            className="flex-1 sm:flex-initial"
          >
            {editMode === 'combo_routing' ? t('perutean.simpanPerubahanCombo') : t('perutean.simpanPerubahan')}
          </Button>
        </div>
      }
    >
      <div className="space-y-5 text-xs">
<BannerSumberGagal sumberBasi={sumberBasi} sumberKosong={sumberKosong} sumberGagal={sumberGagal} />
                {/* Mode Selector */}
        <div>
          <span className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">
            {t('perutean.pilihMode')}
          </span>
          <div className="grid grid-cols-2 gap-2 p-1 bg-bg-surface-2/40 border border-border rounded-xl">
            <button
              type="button"
              disabled={isSubmitting}
              aria-pressed={editMode === 'model_only'}
              onClick={() => setEditMode('model_only')}
              className={`py-2 px-2 text-center rounded-lg text-xs font-semibold transition-all flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
                editMode === 'model_only'
                  ? 'bg-sky-500/15 border border-sky-400/60 text-sky-300 shadow-sm shadow-sky-500/10'
                  : 'text-text-muted hover:text-white hover:bg-bg-surface border border-transparent'
              }`}
            >
              <Zap
                className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                  editMode === 'model_only' ? 'text-sky-400' : 'text-text-muted'
                }`}
              />
              <span className="text-label sm:text-xs">{t('perutean.modeModelSaja')}</span>
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              aria-pressed={editMode === 'combo_routing'}
              onClick={() => setEditMode('combo_routing')}
              className={`py-2 px-2 text-center rounded-lg text-xs font-semibold transition-all flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
                editMode === 'combo_routing'
                  ? 'bg-accent/15 border border-accent/60 text-accent-text shadow-sm shadow-accent/10'
                  : 'text-text-muted hover:text-white hover:bg-bg-surface border border-transparent'
              }`}
            >
              <Layers
                className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                  editMode === 'combo_routing' ? 'text-accent-text' : 'text-text-muted'
                }`}
              />
              <span className="text-label sm:text-xs">{t('perutean.modeCombo')}</span>
            </button>
          </div>
        </div>

        <form id="edit-routing-rule-form" noValidate onSubmit={handleEditSave}>
          <fieldset disabled={isSubmitting} className="min-w-0 border-0 p-0 m-0 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="edit-rule-nama" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                {t('perutean.namaAturan')}
              </label>
              <input
                id="edit-rule-nama"
                type="text"
                placeholder={editMode === 'model_only' ? 'direct-gpt4o' : 'combo-gpt4o'}
                value={editRuleForm.name}
                onChange={(e) => setEditRuleForm({ ...editRuleForm, name: e.target.value })}
                className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary text-xs placeholder:text-text-muted focus:outline-none focus:border-accent transition-colors"
              />
            </div>
            <div>
              <label htmlFor="edit-rule-deskripsi" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                {t('perutean.deskripsiOpsional')}
              </label>
              <input
                id="edit-rule-deskripsi"
                type="text"
                placeholder={t('perutean.deskripsiPlaceholder')}
                value={editRuleForm.description}
                onChange={(e) => {
                  setDeskripsiOtomatis(false);
                  setEditRuleForm({ ...editRuleForm, description: e.target.value });
                }}
                className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary text-xs placeholder:text-text-muted focus:outline-none focus:border-accent transition-colors"
              />
            </div>
          </div>

          {/* Mode 1: Model Only Form Fields */}
          {editMode === 'model_only' && (
            <div className="space-y-3 pt-1 border-t border-border/40">
              <Select
                disabled={isSubmitting}
                label={t('perutean.targetModel')}
                required
                error={galatModel ? t(galatModel.kunci, galatModel.nilai) : undefined}
                value={editTargetModelId}
                onChange={(val) => {
                  setEditTargetModelId(val);
                  setEditTargetProviderId('');
                  // Mengubah model mereset pilihan provider secara terlihat
                  // di UI — pilihan (kosong) itu yang berlaku saat simpan.
                  setProviderDiubah(true);
                  setGalatModel(null);
                  setGalatProvider(null);
                }}
                placeholder={t('perutean.pilihModelTargetPlaceholder')}
                options={modelsTampil.map((m) => {
                  const provNames = m.providers
                    ?.map((p) => p.display_name || p.provider_name)
                    .join(', ');
                  return {
                    value: m.id,
                    label: `${m.display_name} (${m.model_id})`,
                    description: provNames
                      ? t('perutean.tersediaDi', { penyedia: provNames })
                      : m.family
                      ? t('perutean.keluarga', { keluarga: m.family })
                      : undefined,
                  };
                })}
              />
              <Select
                disabled={isSubmitting}
                label={t('perutean.targetPenyediaOpsional')}
                error={galatProvider ? t(galatProvider.kunci, galatProvider.nilai) : undefined}
                value={editTargetProviderId}
                onChange={(val) => {
                  setEditTargetProviderId(val);
                  setProviderDiubah(true);
                  setGalatProvider(null);
                }}
                placeholder={t('perutean.bawaanSemuaPenyedia')}
                options={[
                  { value: '', label: t('perutean.bawaanSemuaPenyedia') },
                  ...providersTampil.map((p) => {
                    const selModel = modelsTampil.find((m) => m.id === editTargetModelId);
                    const matched = selModel?.providers?.find((mp) => mp.provider_id === p.id);
                    return {
                      value: p.id,
                      label: `${p.display_name || p.name} (${p.kind})${
                        matched ? t('perutean.menyediakanModel') : ''
                      }`,
                      description: matched
                        ? t('perutean.modelUpstream', { model: matched.upstream_model_name })
                        : undefined,
                    };
                  }),
                ]}
              />
              {!providerDiubah && (rule?.providers?.length ?? 0) > 1 && (
                <p className="text-label text-text-muted leading-relaxed">
                  {t('perutean.terikatBanyakPenyedia', { jumlah: rule?.providers?.length ?? 0 })}
                </p>
              )}
            </div>
          )}

          {/* Mode 2: Failover & Combo Cascade Form Fields */}
          {editMode === 'combo_routing' && (
            <div className="space-y-4 pt-1 border-t border-border/40">
              <ComboBuilder
                idPrefix="edit-combo"
                value={editPipeline}
                onChange={(v) => {
                  setEditPipeline(v);
                  setGalatRegistry(null);
                }}
                alias={editVirtualAlias}
                onAliasChange={setEditVirtualAlias}
                models={models}
                onAttemptsValidityChange={catatValiditas('attemptsCombo')}
              />
              {galatRegistry && (
                <GalatField id="edit-combo-registry-galat">{t(galatRegistry.kunci, galatRegistry.nilai)}</GalatField>
              )}
            </div>
          )}

          {/* Pengaturan Lanjutan (Coba Lagi, Prioritas & Pemutus Sirkuit) - Collapsible Accordion */}
          <div className="pt-2 border-t border-border/40">
            <button
              type="button"
              onClick={() => setShowEditAdvanced((prev) => !prev)}
              aria-expanded={showEditAdvanced}
              className="flex items-center justify-between w-full py-1.5 px-2 text-xs font-semibold text-text-secondary hover:text-white rounded-lg hover:bg-bg-surface-2 transition-colors cursor-pointer min-h-[44px] sm:min-h-[38px]"
            >
              <span className="flex items-center gap-1.5">
                <Settings className="w-3.5 h-3.5 shrink-0 text-text-muted" aria-hidden="true" />
                {t('perutean.pengaturanLanjutan')}
              </span>
              {showEditAdvanced ? (
                <ChevronUp className="w-4 h-4 shrink-0 text-text-muted" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0 text-text-muted" aria-hidden="true" />
              )}
            </button>

            {showEditAdvanced && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
                {/* B-1893: di mode combo anggaran percobaan diatur
                    ComboBuilder dan payload menimpa max_attempts —
                    field ini disembunyikan agar tidak ada dua
                    field percobaan yang satu diam-diam dibuang. */}
                {editMode !== 'combo_routing' && (
                <div>
                  <label htmlFor="edit-rule-max-attempts" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                    {t('perutean.maksimalPercobaan')}
                  </label>
                  <InputBilangan
                    id="edit-rule-max-attempts"
                    ariaLabel={t('perutean.maksimalPercobaan')}
                    value={editRuleForm.max_attempts}
                    onChange={(n) => setEditRuleForm({ ...editRuleForm, max_attempts: n })}
                    onValidityChange={catatValiditas('maxAttempts')}
                    min={1}
                    max={10}
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono text-xs focus:outline-none focus:border-accent transition-colors"
                  />
                </div>
                )}
                <div>
                  <label htmlFor="edit-rule-backoff" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                    {t('perutean.jedaBackoffMs')}
                  </label>
                  <InputBilangan
                    id="edit-rule-backoff"
                    ariaLabel={t('perutean.jedaBackoffMs')}
                    value={editRuleForm.backoff_ms}
                    onChange={(n) => setEditRuleForm({ ...editRuleForm, backoff_ms: n })}
                    onValidityChange={catatValiditas('backoff')}
                    min={0}
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono text-xs focus:outline-none focus:border-accent transition-colors"
                  />
                </div>
                <div>
                  <label htmlFor="edit-rule-priority" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                    {t('perutean.prioritasEvaluasi')}
                  </label>
                  <InputBilangan
                    id="edit-rule-priority"
                    ariaLabel={t('perutean.prioritasEvaluasi')}
                    value={editRuleForm.priority}
                    onChange={(n) => setEditRuleForm({ ...editRuleForm, priority: n })}
                    onValidityChange={catatValiditas('prioritas')}
                    min={0}
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono text-xs focus:outline-none focus:border-accent transition-colors"
                  />
                </div>
                <div>
                  <label htmlFor="edit-rule-threshold" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                    {t('perutean.ambangPemutusSirkuit')}
                  </label>
                  <InputBilangan
                    id="edit-rule-threshold"
                    ariaLabel={t('perutean.ambangPemutusSirkuit')}
                    value={editRuleForm.failure_threshold}
                    onChange={(n) => setEditRuleForm({ ...editRuleForm, failure_threshold: n })}
                    onValidityChange={catatValiditas('ambang')}
                    min={1}
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono text-xs focus:outline-none focus:border-accent transition-colors"
                  />
                </div>
              </div>
            )}
          </div>
          </fieldset>
        </form>
      </div>
    </Drawer>
  );
};
