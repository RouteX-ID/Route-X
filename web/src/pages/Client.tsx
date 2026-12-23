import React, { useId, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/common/PageHeader';
import { QueryError } from '../components/common/QueryError';
import { useToast } from '../context/ToastContext';
import { getErrorMessage, pesanGalatMentah } from '../utils/error';
import { parseJumlahUsd } from '../utils/money';
import { usePenjagaPerubahan } from '../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../lib/useDaftarkanPemeriksaKotor';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';
import type { APIKey } from '../types';
import { CLIExportModal } from '../components/cli/CLIExportModal';
import {
  CreateAPIKeyDrawer,
  APIKeyRevealModal,
  APIKeyScopeDrawer,
} from '../components/apikeys';
import {
  ModalUbahKlien,
  formUbahDariKunci,
  type FormUbah,
} from '../components/client/ModalUbahKlien';
import { DaftarKunciKlien } from '../components/client/DaftarKunciKlien';
import { RingkasanKunci } from '../components/client/RingkasanKunci';
import { SeksiHubungkanPerangkat } from '../components/client/SeksiHubungkanPerangkat';
import { useKelolaKunciKlien } from '../lib/useKelolaKunciKlien';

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
// halaman dipatok 44px di semua lebar (mengalahkan sm:pointer-fine:min-h-[38px]
// bawaan Button khusus halaman ini); teks peringatan wizard dipecah
// konsekuensi + tindakan.
// Konsolidasi Client (6 Des 2026): status kunci 4 keadaan,
// ringkasan batas, dan catatan dorman kini hidup di lib/statusKunci
// — satu sumber kebenaran yang dipakai halaman ini dan APIKeyCard.
// Peringatan kedaluwarsa dini hidup sebagai lencana "Sisa N hari"
// di APIKeyCard (helper prosa lamanya dihapus ronde 1).

export const Client: React.FC = () => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();
  // B-1654(c): id stabil untuk asosiasi label wizard + petunjuk
  // kedaluwarsa (aria-describedby kedua input).
  const idPilihKunciLama = useId();
  const idPetunjukKedaluwarsa = useId();
  // B-1904 R7 Client tahap 4: muat data + aksi kartu + cakupan +
  // wizard hidup di useKelolaKunciKlien; yang tetap di induk hanya
  // drawer buat kunci, modal ubah, modal ekspor, dan JSX halaman.
  const {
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
    gantiModeKunci,
    namaPerangkat,
    setNamaPerangkat,
    tambahModelsRead,
    setTambahModelsRead,
    membuatKunci,
    idKunciLama,
    tempelRaw,
    kunciTerpilih,
    copiedKey,
    deletingKeyIds,
    rotatingKeyIds,
    togglingKeyIds,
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
  } = useKelolaKunciKlien();

  // Konsolidasi Client: drawer pembuatan kunci kanonik
  // (CreateAPIKeyDrawer) + modal tampil kunci mentah.
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);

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

      if (!res.raw_key) {
        // Kunci tercipta tetapi server tidak mengirim nilainya: jangan
        // klaim sukses polos, nilainya tidak akan pernah tampil lagi.
        toast.warn(t('client.kunciTanpaNilaiPesan'), t('client.kunciDibuatSebagianJudul'));
      }
      if (budgetWarning) {
        toast.warn(
          t('client.kunciDibuatAnggaranGagalPesan', { pesan: budgetWarning }),
          t('client.kunciDibuatSebagianJudul'),
        );
      } else if (res.raw_key) {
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
    if (!formUbah.nama.trim()) {
      toast.error(t('client.namaKunciWajib'), t('client.isianTidakSahJudul'));
      return;
    }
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
      toast.error(pesanGalatMentah(err), t('client.isianTidakSahJudul'));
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
        t('client.gagalMenyimpanPerubahanPesan', { pesan: pesanGalatMentah(err) }),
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
              className="min-h-[44px] sm:pointer-fine:min-h-[38px] min-w-[44px] sm:pointer-fine:min-w-[38px]"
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
              className="gap-1.5 min-h-[44px] sm:pointer-fine:min-h-[38px]"
              aria-haspopup="dialog"
              onClick={() => setWizardTerbuka(true)}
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
      {/* UI13: penanda belum-sinkron menetap sampai pembacaan
          daftar berhasil; tombolnya hanya membaca ulang, tidak
          pernah mengulang mutasi yang sudah tersimpan. */}
      {daftarBelumSinkron && (
        <div
          role="alert"
          className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3 flex flex-wrap items-center gap-2"
        >
          <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
          <span className="flex-1 min-w-0">
            {t('client.daftarBelumSinkronPesan', {
              pesan: getErrorMessage(daftarBelumSinkron.galat),
            })}
          </span>
          <button
            type="button"
            onClick={() => void muatDaftarKunci()}
            className="underline cursor-pointer inline-flex items-center min-h-[44px] sm:pointer-fine:min-h-[28px] px-1 shrink-0"
          >
            {t('umum.cobaLagi')}
          </button>
        </div>
      )}
      {sumberGagal.filter((x) => x !== 'client.sumberAnggaran').length > 0 && !loadError && (
        <div
          role="status"
          aria-live="polite"
          className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3 flex items-center gap-2"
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

        <SeksiHubungkanPerangkat
          isOpen={wizardTerbuka}
          onClose={() => setWizardTerbuka(false)}
          modeKunci={modeKunci}
          gantiModeKunci={gantiModeKunci}
          namaPerangkat={namaPerangkat}
          setNamaPerangkat={setNamaPerangkat}
          membuatKunci={membuatKunci}
          handleBuatKunci={handleBuatKunci}
          tambahModelsRead={tambahModelsRead}
          setTambahModelsRead={setTambahModelsRead}
          idPilihKunciLama={idPilihKunciLama}
          idKunciLama={idKunciLama}
          pilihKunciLama={pilihKunciLama}
          kunciAktif={kunciAktif}
          kunciTerpilih={kunciTerpilih}
          tempelRaw={tempelRaw}
          ubahTempelRaw={ubahTempelRaw}
          setIsExportModalOpen={setIsExportModalOpen}
          perintahSatuBaris={perintahSatuBaris}
          handleCopy={handleCopy}
          copiedKey={copiedKey}
          publicBaseURL={publicBaseURL}
          toolsLoading={toolsLoading}
          tools={tools}
          models={models}
          rawDipakai={rawDipakai}
        />

      {(keys.length > 0 || loading || loadError) && (
        <RingkasanKunci
          keys={keys}
          terukur={keys.length > 0 && !loadError}
          terpotong={keysTerpotong}
          menyegarkan={loading}
        />
      )}

      <DaftarKunciKlien
        keys={keys}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        setJumlahTampil={setJumlahTampil}
        loadError={loadError}
        kunciTampil={kunciTampil}
        filteredKeys={filteredKeys}
        keysTerpotong={keysTerpotong}
        modelsTerpotong={modelsTerpotong}
        budgetsTerpotong={budgetsTerpotong}
        budgetsGagal={budgetsGagal}
        loading={loading}
        setIsCreateOpen={setIsCreateOpen}
        handleOpenAllowed={handleOpenAllowed}
        handlePutar={handlePutar}
        handleSakelar={handleSakelar}
        handleCabut={handleCabut}
        bukaUbah={bukaUbah}
        bukaPaketSetup={bukaPaketSetup}
        budgetByKeyId={budgetByKeyId}
        pemakaian={pemakaian}
        pemakaianTermuat={pemakaianTermuat}
        togglingKeyIds={togglingKeyIds}
        rotatingKeyIds={rotatingKeyIds}
        deletingKeyIds={deletingKeyIds}
      />

      <ModalUbahKlien
        kunciUbah={kunciUbah}
        formUbah={formUbah}
        menyimpanUbah={menyimpanUbah}
        mintaTutupUbah={async (tutup) => {
          // Selama simpan berjalan drawer tidak ditutup: sukses yang
          // terlambat akan menutup draf kunci lain.
          if (menyimpanUbah) return;
          await mintaTutupUbah(tutup);
        }}
        tutupUbah={tutupUbah}
        handleSimpanUbah={handleSimpanUbah}
        ubahField={ubahField}
        tglKedaluwarsa={tglKedaluwarsa}
        jamKedaluwarsa={jamKedaluwarsa}
        setTglKedaluwarsa={setTglKedaluwarsa}
        setJamKedaluwarsa={setJamKedaluwarsa}
        idPetunjukKedaluwarsa={idPetunjukKedaluwarsa}
      />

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
