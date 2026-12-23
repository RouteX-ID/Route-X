import React, { useEffect, useRef, useState } from 'react';
import type { Provider, EgressPool } from '../../types';
import type { api as apiClient } from '../../api/client';
import { Button } from '../common/Button';
import { GalatField } from '../common/GalatField';
import { Toggle } from '../common/Toggle';
import { InputBilangan } from '../common/InputBilangan';
import { Tooltip } from '../common/Tooltip';
import { Globe, Trash2, Check, AlertTriangle } from 'lucide-react';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import { galatTanpaPerubahan, pesanGalatMentah } from '../../utils/error';
import { identitasSesiKini, useIdentitasSesi } from '../../lib/identitasSesi';
import {
  kunciPendingOperasi,
  useIdsPoolSedangDihapus,
  usePendingOperasiModul,
} from '../../lib/pendingOperasiModul';
import {
  umumkanGalatKonfigurasi,
  umumkanKonfigurasiAktif,
} from '../../lib/penerimaKonfigurasiPenyedia';
import {
  endpointAzureBerparameter,
  galatUrlDasar,
} from './providerMatching';
import { normalisasiHostUrl } from './ProviderIcons';

export interface SettingsTabProps {
  selectedProvider: Provider | null;
  isManualProvider: boolean;
  egressPools: EgressPool[];
  // B-682 (Fase 34): sumber egressPools sedang gagal dimuat
  // (basi atau belum terukur) — klik kartu jalur egress adalah
  // TULIS LANGSUNG (providers.update seketika), jadi selama
  // sumbernya gagal seluruh kartu jalur egress dinonaktifkan,
  // sejajar gerbang B-488 pada modal buat provider.
  poolsTerkunci?: boolean;
  // B-987: preset jalur egress yang sedang dipilih (PUT berjalan)
  // — id pool, atau 'direct' untuk Direct (Tanpa Proxy);
  // diteruskan induk (Providers). Selama ada preset pending
  // seluruh ubin ber-aria-disabled dan diam (klik + keyboard),
  // mengikuti pola penjaga per-item.
  selectingProxyPresetId?: string | null;
  handleSelectProxyPreset: (poolId: string | null, poolName: string) => void | Promise<void>;
  handleDeleteProvider: (provider: Provider) => void | Promise<void>;
  // B-1072 (Putaran #20 K-02): provider yang sedang dihapus
  // (konfirmasi/DELETE berjalan) — diteruskan induk (Providers)
  // yang memiliki handler-nya; tombol Hapus penyedia nonaktif
  // selama pending, mengikuti pola selectingProxyPresetId.
  deletingProviderIds?: ReadonlySet<string>;
  loadData: () => Promise<void>;
  toast: {
    success: (msg: string, title?: string) => void;
    error: (msg: string, title?: string) => void;
    info?: (msg: string) => void;
  };
  api: typeof apiClient;
  // B-1053 (Putaran #19 K-12): laporan keadaan kotor form
  // konfigurasi ke induk (Providers) — drawer yang menaungi tab
  // ini memakai laporan ini untuk penjaga tutupnya, karena tab
  // tidak memiliki kendali tutup sendiri.
  onKotorChange?: (kotor: boolean) => void;
  // Ronde 8 temuan 1: field konfigurasi terkonfirmasi
  // (simpan form / sakelar system_as_user) diterbitkan ke
  // penerima halaman aktif sesi asal lewat registry modul
  // penerimaKonfigurasiPenyedia, bukan callback instance
  // halaman pemrakarsa — penyelesaian sesudah remount
  // penuh tetap sampai ke formulir halaman baru.
  // Review Blacksmith PR h-black01#1 ronde 2 temuan 1:
  // penolakan no_changes membuktikan permintaan ini tidak
  // menulis, BUKAN snapshot lokal sama dengan server —
  // konsol lain bisa sudah menerapkan nilai yang diminta.
  // Segarkan daftar penyedia saja (bukan loadData penuh
  // yang ikut memuat ulang pool egress) agar tampilan +
  // perbandingan sidik membaca keadaan server sebenarnya.
  refetchProviders?: () => Promise<unknown>;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  selectedProvider,
  isManualProvider,
  egressPools,
  poolsTerkunci = false,
  selectingProxyPresetId = null,
  handleSelectProxyPreset,
  handleDeleteProvider,
  deletingProviderIds = new Set<string>(),
  loadData,
  toast,
  api,
  onKotorChange,
  refetchProviders,
}) => {
  const { t } = useBahasa();
  const [configForm, setConfigForm] = useState({
    display_name: selectedProvider?.display_name || '',
    base_url: selectedProvider?.base_url || '',
    // ?? bukan || (audit3 V-FF-02): prioritas 0 SAH di server (rentang
    // 0..100000) dan tidak boleh berubah menjadi 100 hanya karena falsy.
    priority: selectedProvider?.priority ?? 100,
    weight: selectedProvider?.weight ?? 100,
  });
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  // Sapuan review Blacksmith PR h-black01#1 ronde 5
  // temuan 4: generasi target tab — penyelesaian simpan
  // penyedia lama sesudah berpindah penyedia tidak menulis
  // galat inline form penyedia baru dan finally-nya tidak
  // mematikan indikator simpan penyedia baru.
  const generasiTargetRef = useRef(0);
  const targetSebelumnyaRef = useRef<string | undefined>(undefined);
  if (targetSebelumnyaRef.current !== selectedProvider?.id) {
    targetSebelumnyaRef.current = selectedProvider?.id;
    generasiTargetRef.current += 1;
  }
  // Sapuan ronde 6 temuan 2: indikator simpan penyedia
  // baru tidak mewarisi simpan penyedia lama (finally
  // lama terjaga generasi); dedup target yang sama
  // hidup di registry pending modul di bawah.
  const pendingSimpan = usePendingOperasiModul();
  const idsPoolSedangDihapus = useIdsPoolSedangDihapus();
  const kunciSimpanKonfigurasi = selectedProvider
    ? kunciPendingOperasi(
        'simpanKonfigurasiPenyedia',
        identitasSesiKini(),
        selectedProvider.id,
      )
    : null;
  const simpanKonfigurasiBerjalan =
    kunciSimpanKonfigurasi !== null &&
    pendingSimpan.kunci.has(kunciSimpanKonfigurasi);
  const kunciSystemAsUser = selectedProvider
    ? kunciPendingOperasi(
        'simpanSystemAsUser',
        identitasSesiKini(),
        selectedProvider.id,
      )
    : null;
  const systemAsUserBerjalan =
    kunciSystemAsUser !== null &&
    pendingSimpan.kunci.has(kunciSystemAsUser);
  // B-1267: sakelar mitigasi Antigravity adalah TULIS LANGSUNG
  // (providers.update seketika), sejajar kartu jalur egress di bawah —
  // bukan bagian form konfigurasi, karena form itu hanya tampil untuk
  // provider manual sedangkan provider Antigravity lahir dari OAuth.
  const [menyimpanSystemAsUser, setMenyimpanSystemAsUser] = useState(false);
  // B-1043 (Putaran #19): galat validasi klien per-field (pola
  // GalatField B-812, mencerminkan aturan field yang sama di
  // CreateProviderModal/providerMatching) + galat server yang kini
  // menetap inline di form, bukan hanya toast sesaat.
  // Galat validasi disimpan sebagai kunci kamus (+nilai), galat
  // simpan sebagai pesan mentah server — teks tampil dirakit saat
  // render agar ikut saklar bahasa (pola PR-I2).
  const [galatNamaTampilan, setGalatNamaTampilan] = useState<KunciBahasa | null>(null);
  const [galatBaseUrl, setGalatBaseUrl] = useState<{ kunci: KunciBahasa; url?: string } | null>(null);
  const [galatSimpan, setGalatSimpan] = useState<string | null>(null);
  // B-1805 (sapuan backlog): saluran validitas FE-21 — InputBilangan
  // Prioritas/Bobot melaporkan tak-sah lewat onValidityChange. Selama
  // himpunan ini tak kosong, simpan ditahan supaya simpan tidak memakai
  // nilai lama selagi kolom menampilkan galat.
  const [kolomTakSah, setKolomTakSah] = useState<ReadonlySet<string>>(new Set());
  // Ronde 8 temuan 3: cermin ref validitas terkini untuk
  // merge field tak-disentuh di bawah — kolom angka yang
  // sedang tidak sah adalah edit aktif operator (teksnya
  // hidup lokal di InputBilangan, nilai form tidak
  // berubah), bukan field tak-disentuh yang boleh ditimpa
  // nilai terkonfirmasi pendahulu. Ref agar perubahan
  // validitas sendiri tidak menjalankan ulang merge.
  const kolomTakSahRef = React.useRef(kolomTakSah);
  kolomTakSahRef.current = kolomTakSah;
  const catatValiditas = (nama: string) => (sah: boolean) => {
    setKolomTakSah((prev) => {
      if (sah === !prev.has(nama)) return prev;
      const next = new Set(prev);
      if (sah) next.delete(nama);
      else next.add(nama);
      return next;
    });
  };

  // B-987: ada preset jalur egress yang sedang dipilih (PUT
  // berjalan) — seluruh ubin preset diam (klik + keyboard) sampai
  // pemilihan itu selesai; keadaan visual ubin tidak berubah.
  // Ronde 8 temuan 11: sumber tampilan disamakan dengan
  // penjaga handler — remount mengosongkan prop per-instance
  // di atas selagi registry simpanPresetEgress masih menahan
  // PUT, jadi ubin diturunkan dari registry itu juga, bukan
  // tampak aktif tetapi klik/keyboard-nya ditolak senyap.
  const presetSedangDipilih =
    selectingProxyPresetId != null ||
    (selectedProvider != null &&
      pendingSimpan.kunci.has(
        kunciPendingOperasi(
          'simpanPresetEgress',
          identitasSesiKini(),
          selectedProvider.id,
        ),
      ));
  // Sapuan ronde 4 temuan 3: penyedia ini sedang dihapus —
  // seluruh aksi tulis tab ini (simpan form, sakelar
  // system_as_user, ubin preset egress) terkunci selama
  // DELETE berjalan, sejajar tombol Hapus penyedia.
  const sedangDihapus =
    selectedProvider != null &&
    deletingProviderIds.has(selectedProvider.id);

  // Form hanya diinisialisasi ulang saat provider yang DIPILIH berganti
  // (audit F7), bukan setiap identitas objek selectedProvider berubah
  // karena refetch — kalau tidak, edit yang belum disimpan selalu hilang
  // sebelum operator sempat menekan Simpan.
  const prevProviderIdRef = React.useRef<string | undefined>(undefined);
  // Ronde 7 temuan 2: potret dasar formulir sesi ini —
  // nilai saat formulir diinisialisasi/digabung terakhir.
  // Formulir yang dibuka ulang selagi PUT pendahulu
  // masih berjalan terinisialisasi nilai lama; saat PUT
  // itu terkonfirmasi, overlay memperbarui
  // selectedProvider (ID sama) dan field yang BELUM
  // diedit sesi ini wajib mengikuti nilai terkonfirmasi
  // itu — tanpa gabungan ini simpan nama saja mengirim
  // kembali URL lama. Field yang sudah diedit operator
  // tidak pernah ditimpa gabungan.
  const configFormRef = React.useRef(configForm);
  configFormRef.current = configForm;
  const potretDasarRef = React.useRef({
    display_name: selectedProvider?.display_name || '',
    base_url: selectedProvider?.base_url || '',
    priority: selectedProvider?.priority ?? 100,
    weight: selectedProvider?.weight ?? 100,
  });
  useEffect(() => {
    if (selectedProvider && prevProviderIdRef.current !== selectedProvider.id) {
      prevProviderIdRef.current = selectedProvider.id;
      potretDasarRef.current = {
        display_name: selectedProvider.display_name || '',
        base_url: selectedProvider.base_url || '',
        priority: selectedProvider.priority ?? 100,
        weight: selectedProvider.weight ?? 100,
      };
      setConfigForm({ ...potretDasarRef.current });
      // Neon R1 PR #63: validitas + galat dari provider lama tidak
      // boleh terbawa ke provider baru (tanpa unmount).
      setKolomTakSah(new Set());
      setGalatNamaTampilan(null);
      setGalatBaseUrl(null);
      setGalatSimpan(null);
      setIsSavingConfig(false);
      setMenyimpanSystemAsUser(false);
    } else if (selectedProvider) {
      // ID sama: gabungkan nilai terkonfirmasi terbaru
      // hanya ke field yang belum diedit sesi ini
      // (prev === potret dasar) atau yang sudah sama
      // dengan nilai terbaru (terkonfirmasi apa adanya);
      // potret dasar field itu ikut maju. Refetch biasa
      // tidak menginisialisasi ulang draf yang diedit.
      const terbaru = {
        display_name: selectedProvider.display_name || '',
        base_url: selectedProvider.base_url || '',
        priority: selectedProvider.priority ?? 100,
        weight: selectedProvider.weight ?? 100,
      };
      const dasar = potretDasarRef.current;
      const prev = configFormRef.current;
      const berikut = { ...prev };
      (Object.keys(terbaru) as Array<keyof typeof terbaru>).forEach(
        (kunci) => {
          // Ronde 8 temuan 3: draf angka tidak sah tidak
          // dihapus merge — teks kosong + galat + penahanan
          // submit bertahan sampai operator memperbaikinya;
          // potret dasar field itu tidak ikut maju.
          if (
            (kunci === 'weight' && kolomTakSahRef.current.has('bobot')) ||
            (kunci === 'priority' &&
              kolomTakSahRef.current.has('prioritas'))
          ) {
            return;
          }
          if (prev[kunci] === dasar[kunci] || prev[kunci] === terbaru[kunci]) {
            berikut[kunci] = terbaru[kunci] as never;
          }
        },
      );
      // Ronde 9 temuan 7: potret dasar SELURUH field maju
      // ke nilai server terbaru sesudah keputusan merge
      // memakai dasar sebelumnya — termasuk field angka
      // tak sah yang drafnya dipertahankan. Tanpa ini
      // koreksi operator kembali ke nilai awal (prev ===
      // dasar lama) dianggap belum disentuh pembaruan
      // berikutnya dan ditimpa nilai server.
      potretDasarRef.current = { ...terbaru };
      if (JSON.stringify(berikut) !== JSON.stringify(prev)) {
        setConfigForm(berikut);
      }
    }
  }, [selectedProvider]);

  // Sapuan ronde 11 temuan 2: identitas sesi berganti
  // (komponen mandiri di luar key halaman) menginisialisasi
  // ulang draf konfigurasi dari prop kini — suntingan sesi
  // lama tidak terbawa ke sesi pengganti walau ID penyedia
  // sama; merge field di atas lalu memajukan field belum
  // disentuh ke nilai sesi baru saat propnya tiba.
  const sesiKiniPengaturan = useIdentitasSesi();
  const sesiSebelumnyaPengaturanRef = useRef(sesiKiniPengaturan);
  useEffect(() => {
    if (sesiSebelumnyaPengaturanRef.current === sesiKiniPengaturan) return;
    sesiSebelumnyaPengaturanRef.current = sesiKiniPengaturan;
    generasiTargetRef.current += 1;
    potretDasarRef.current = {
      display_name: selectedProvider?.display_name || '',
      base_url: selectedProvider?.base_url || '',
      priority: selectedProvider?.priority ?? 100,
      weight: selectedProvider?.weight ?? 100,
    };
    setConfigForm({ ...potretDasarRef.current });
    setKolomTakSah(new Set());
    setGalatNamaTampilan(null);
    setGalatBaseUrl(null);
    setGalatSimpan(null);
    setIsSavingConfig(false);
    setMenyimpanSystemAsUser(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesiKiniPengaturan]);

  const handleSaveConfig = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (isSavingConfig || simpanKonfigurasiBerjalan) return;
    if (!selectedProvider) return;
    if (sedangDihapus) return;

    // B-1043: validasi klien sebelum PUT — nama tampilan dan base URL
    // kosong/tidak sah ditolak di sini dan submit tidak sah tidak
    // memanggil API sama sekali, sama seperti modal buat provider.
    const namaTampilan = configForm.display_name.trim();
    const baseUrl = configForm.base_url.trim();
    const galatNama: KunciBahasa | null = namaTampilan ? null : 'penyedia.namaTampilanWajib';
    // Ronde 11 temuan 1: validator URL bersama wisaya —
    // bentuk skema tanpa // yang ditolak wisaya tidak
    // dapat disimpan lewat Pengaturan.
    const galatUrlMentah = galatUrlDasar(baseUrl);
    const galatUrl: { kunci: KunciBahasa; url?: string } | null =
      galatUrlMentah
        ? { kunci: galatUrlMentah.kunci, url: galatUrlMentah.nilai?.url }
        : null;
    setGalatNamaTampilan(galatNama);
    setGalatBaseUrl(galatUrl);
    setGalatSimpan(null);
    if (galatNama || galatUrl) return;
    // B-1805: tahan simpan selama ada kolom angka tak sah — kolom
    // itu menampilkan galat tetapi nilainya tidak pernah sampai ke
    // state, jadi menyimpan sekarang akan menulis nilai lama yang
    // tidak lagi operator lihat.
    if (kolomTakSah.size > 0) {
      toast.error(
        t('penyedia.kolomAngkaTidakSah'),
        t('penyedia.dataKonfigurasiTidakLengkap')
      );
      return;
    }

    const provId = selectedProvider.id;
    const sesiAsalSimpan = identitasSesiKini();
    // Ronde 12 temuan 9: satu payload trim untuk
    // validasi, PUT, dan pengumuman overlay — nilai
    // mentah berspasi luar tidak terkirim/terumumkan.
    const payloadPenuh = {
      ...configForm,
      display_name: namaTampilan,
      base_url: normalisasiHostUrl(baseUrl),
    };
    // Ronde 18 temuan 1: hanya field berubah dari potret
    // drawer yang dikirim — edit nama tidak menulis
    // kembali URL lama di atas perubahan konsol lain.
    const potret = potretDasarRef.current;
    const payload: Partial<typeof payloadPenuh> = {};
    if (payloadPenuh.display_name !== potret.display_name.trim()) {
      payload.display_name = payloadPenuh.display_name;
    }
    // Ronde 20 temuan 2: perubahan URL ditentukan dari
    // input SEBELUM normalisasi — URL kapital yang tidak
    // disentuh bukan edit, jadi edit nama saja tidak
    // menulis kembali URL lama di atas perubahan konsol
    // lain. Koreksi eksplisit (input berubah, termasuk
    // hanya kapitalnya) tetap mengirim URL kanonis.
    if (baseUrl !== potret.base_url.trim()) {
      payload.base_url = payloadPenuh.base_url;
    }
    // Potret/form sesudah simpan: URL hanya dimajukan ke
    // bentuk kanonis bila benar-benar terkirim dan
    // terkonfirmasi; bila tidak terkirim, potret tetap
    // nilai mentah tersimpan.
    const formSesudah = {
      ...payloadPenuh,
      base_url: payload.base_url ?? baseUrl,
    };
    if (payloadPenuh.priority !== potret.priority) {
      payload.priority = payloadPenuh.priority;
    }
    if (payloadPenuh.weight !== potret.weight) {
      payload.weight = payloadPenuh.weight;
    }
    const kunciSimpan = kunciPendingOperasi(
      'simpanKonfigurasiPenyedia',
      sesiAsalSimpan,
      provId,
    );
    if (!pendingSimpan.mulai(kunciSimpan)) return;
    setIsSavingConfig(true);
    const generasi = generasiTargetRef.current;
    try {
      // Ronde 7 temuan 1: kunci dedup dilepas tepat
      // SATU kali, di finally permintaan tulisnya
      // sendiri — simpan ulang sah selagi GET
      // konfirmasi sesudahnya tertahan (overlay ronde
      // 1), dan penyelesaian lama tidak melepas kunci
      // simpan penerus yang sudah dimulai di antaranya
      // (registry Set tanpa pemilik). Indikator lokal
      // instance ini tetap berjalan sampai finally luar.
      try {
        await api.providers.update(provId, payload);
        // Ronde 8 temuan 1: field terkonfirmasi diterbitkan
        // ke penerima halaman aktif sesi asal (+ overlay
        // bersama) SEBELUM kunci dilepas — simpan berikutnya
        // dari formulir hasil remount tidak membaca URL lama
        // selagi GET konfirmasi tertahan. Hanya field form
        // ini yang termutasi, digabung penerima ke state
        // terbarunya.
        umumkanKonfigurasiAktif(sesiAsalSimpan, provId, payload);
        // Sesudah konfirmasi, form dinormalkan ke payload
        // yang sama (sesi+generasi target masih sama) —
        // input tidak lagi berspasi luar dan tidak kotor
        // terhadap overlay terkonfirmasi.
        if (
          identitasSesiKini() === sesiAsalSimpan &&
          generasiTargetRef.current === generasi
        ) {
          potretDasarRef.current = { ...formSesudah };
          setConfigForm({ ...formSesudah });
        }
      } catch (errSimpan) {
        // no_changes: nilai form sudah terkonfirmasi di
        // server — terbitkan sebelum kunci lepas juga
        // (rincian di catch luar).
        if (galatTanpaPerubahan(errSimpan)) {
          umumkanKonfigurasiAktif(sesiAsalSimpan, provId, payload);
          if (
            identitasSesiKini() === sesiAsalSimpan &&
            generasiTargetRef.current === generasi
          ) {
            potretDasarRef.current = { ...formSesudah };
            setConfigForm({ ...formSesudah });
          }
        }
        throw errSimpan;
      } finally {
        pendingSimpan.selesai(kunciSimpan);
      }
      // Sapuan ronde 9 temuan 1: penyelesaian sesi lama
      // tidak menotifikasi/menyegarkan sesi pengganti
      // (field terkonfirmasi sudah diterbitkan ber kunci
      // sesi asal di atas).
      if (identitasSesiKini() === sesiAsalSimpan) {
        toast.success(t('penyedia.konfigurasiDiperbaruiPesan'), t('penyedia.konfigurasiDiperbarui'));
        await loadData();
      }
    } catch (err: unknown) {
      // Review Blacksmith PR h-black01#1 ronde 1 temuan 3 +
      // ronde 2 temuan 1: 400 no_changes adalah penolakan
      // definitif — permintaan ini tidak menerapkan apa pun,
      // tetapi nilai form bisa saja sudah diterapkan konsol
      // lain selagi snapshot lokal masih lama. Jangan
      // invalidasi bukti membabi buta dan jangan pula
      // mempertahankannya membabi buta: segarkan daftar
      // penyedia saja, perbandingan sidik halaman yang
      // menentukan invalidasi (sama = bukti tetap sah, beda
      // = konfigurasi server memang berubah). Galat ambigu
      // (timeout/jaringan) tetap rekonsiliasi seperti
      // sebelumnya. Review ronde 3 temuan 1: nilai form
      // yang ditolak no_changes adalah nilai yang SUDAH
      // terkonfirmasi di server — catat sebagai sidik
      // SEBELUM refetch, sejajar sakelar system_as_user
      // di bawah. Refetch yang gagal mempertahankan data
      // daftar lama (URL A), jadi tanpa pencatatan ini
      // sidik tetap URL lama dan bukti inferensinya
      // tampil sebagai bukti endpoint kini. Nilai yang
      // memang sama tidak menggugurkan bukti:
      // catatPerubahanKonfigurasi membandingkan sidiknya.
      // Ronde 10 temuan 5: penyelesaian galat sesi lama
      // tidak merefetch/toast/galatan inline sesi
      // pengganti (field terkonfirmasi no_changes sudah
      // diterbitkan ber kunci sesi asal di atas).
      if (identitasSesiKini() !== sesiAsalSimpan) return;
      if (galatTanpaPerubahan(err)) {
        await refetchProviders?.();
        if (identitasSesiKini() !== sesiAsalSimpan) return;
      } else {
        // Galat ambigu: invalidasi hasil uji di halaman
        // aktif sesi asal + muat ulang konfigurasi
        // sebenarnya (sapuan ronde 8 temuan 1/7).
        umumkanGalatKonfigurasi(sesiAsalSimpan, provId, payload);
        void loadData();
      }
      const errMsg = pesanGalatMentah(err);
      // B-1043: galat server menetap inline di form (role="alert"
      // lewat GalatField); toast dipertahankan sebagai pengumuman.
      if (generasiTargetRef.current === generasi) setGalatSimpan(errMsg);
      toast.error(t('penyedia.gagalSimpanKonfigurasi', { pesan: errMsg }));
    } finally {
      if (generasiTargetRef.current === generasi) setIsSavingConfig(false);
    }
  };

  const handleToggleSystemAsUser = async () => {
    if (
      !selectedProvider ||
      menyimpanSystemAsUser ||
      systemAsUserBerjalan ||
      sedangDihapus
    ) {
      return;
    }
    const berikut = !(selectedProvider.system_as_user ?? false);
    const provId = selectedProvider.id;
    const sesiAsalSimpan = identitasSesiKini();
    const kunciSimpan = kunciPendingOperasi(
      'simpanSystemAsUser',
      sesiAsalSimpan,
      provId,
    );
    if (!pendingSimpan.mulai(kunciSimpan)) return;
    const generasi = generasiTargetRef.current;
    setMenyimpanSystemAsUser(true);
    try {
      // Ronde 7 temuan 1: satu pelepasan di finally
      // PUT-nya sendiri, pola simpan konfigurasi.
      try {
        await api.providers.update(provId, { system_as_user: berikut });
        // Ronde 8 temuan 1 (sapuan): terbitkan ke penerima
        // halaman aktif sesi asal sebelum kunci lepas.
        umumkanKonfigurasiAktif(sesiAsalSimpan, provId, {
          system_as_user: berikut,
        });
      } catch (errSimpan) {
        if (galatTanpaPerubahan(errSimpan)) {
          umumkanKonfigurasiAktif(sesiAsalSimpan, provId, {
            system_as_user: berikut,
          });
        }
        throw errSimpan;
      } finally {
        pendingSimpan.selesai(kunciSimpan);
      }
      if (identitasSesiKini() === sesiAsalSimpan) {
        toast.success(
          berikut
            ? t('penyedia.mitigasiDiaktifkan')
            : t('penyedia.mitigasiDimatikan'),
          t('penyedia.mitigasiDiubah')
        );
        await loadData();
      }
    } catch (err: unknown) {
      // Review ronde 2 temuan 1: nilai tujuan sakelar selalu
      // berlawanan snapshot lokal, jadi no_changes di sini
      // membuktikan server SUDAH bernilai tujuan itu (konsol
      // lain membaliknya lebih dulu) — snapshot lokal basi.
      // Catat nilai terkonfirmasi server sebagai sidik
      // (menginvalidasi bukti uji konfigurasi lama) dan
      // segarkan daftar penyedia saja; klik berikutnya lalu
      // mengirim nilai lawan yang benar, bukan mengulang
      // nilai yang sama. Galat ambigu tetap rekonsiliasi.
      // Ronde 10 temuan 5: penyelesaian galat sesi lama
      // tidak merefetch/toast/galatan inline sesi
      // pengganti (field terkonfirmasi no_changes sudah
      // diterbitkan ber kunci sesi asal di atas).
      if (identitasSesiKini() !== sesiAsalSimpan) return;
      if (galatTanpaPerubahan(err)) {
        await refetchProviders?.();
        if (identitasSesiKini() !== sesiAsalSimpan) return;
      } else {
        umumkanGalatKonfigurasi(sesiAsalSimpan, provId);
        void loadData();
      }
      const errMsg = pesanGalatMentah(err);
      toast.error(t('penyedia.gagalUbahMitigasi', { pesan: errMsg }));
    } finally {
      if (generasiTargetRef.current === generasi) {
        setMenyimpanSystemAsUser(false);
      }
    }
  };

  // B-1053: form kotor bila berbeda dari nilai provider terpilih
  // (pembanding yang sama dengan inisialisasi form di atas).
  const formKotor =
    selectedProvider !== null &&
    (configForm.display_name !== (selectedProvider.display_name || '') ||
      configForm.base_url !== (selectedProvider.base_url || '') ||
      configForm.priority !== (selectedProvider.priority ?? 100) ||
      configForm.weight !== (selectedProvider.weight ?? 100) ||
      // B-1805: kolom angka tak sah tidak mengubah state form
      // (onChange tidak dipanggil), jadi tanpa ini menutup drawer
      // membuang suntingan tanpa konfirmasi.
      kolomTakSah.size > 0);
  useEffect(() => {
    onKotorChange?.(formKotor);
  }, [formKotor, onKotorChange]);

  return (
    <div className="space-y-4">
      {/* Ronde 14 temuan 5: reklasifikasi manual->preset
          selagi draf kotor tidak menyembunyikan formulir;
          klasifikasi baru berlaku sesudah simpan/batal
          (formKotor kembali false). */}
      {(isManualProvider ||
        // Ronde 21 temuan 3: endpoint Azure berparameter
        // selalu punya editor URL walau mereknya preset.
        endpointAzureBerparameter(selectedProvider) ||
        formKotor ||
        // Ronde 15 temuan 7 + ronde 17 temuan 10: skema
        // ATAU hostname kapital perlu form koreksi walau
        // bersih. Skema dan host diperiksa terpisah agar
        // flag i tidak ikut mencocokkan huruf kecil.
        (() => {
          const cocok = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)/.exec(
            selectedProvider?.base_url ?? '',
          );
          return Boolean(
            cocok &&
              (cocok[1] !== cocok[1].toLowerCase() ||
                cocok[2] !== cocok[2].toLowerCase()),
          );
        })()) && (
        <form noValidate onSubmit={handleSaveConfig} className="space-y-3">
          {/* Ronde 11 temuan 8: kontrol pembentuk payload
              beku selama simpan instance ini — koreksi
              kembali ke nilai awal selagi PUT tertahan
              dulu dianggap field belum disentuh merge
              overlay dan ditimpa nilai terkonfirmasi.
              Simpan instance lain (simpanKonfigurasiBerjalan)
              tidak membekukan draf drawer penerus. */}
          <fieldset
            disabled={isSavingConfig}
            className="grid min-w-0 grid-cols-1 sm:grid-cols-2 gap-3 border-0 p-0 m-0"
          >
            <div>
              <label htmlFor="provider-settings-display-name" className="block text-label uppercase tracking-[0.09em] text-text-muted font-semibold mb-1.5">{t('penyedia.namaTampilan')}</label>
              <input
                id="provider-settings-display-name"
                type="text"
                value={configForm.display_name}
                onChange={(e) => {
                  setConfigForm({ ...configForm, display_name: e.target.value });
                  if (galatNamaTampilan) setGalatNamaTampilan(null);
                }}
                aria-invalid={galatNamaTampilan ? true : undefined}
                aria-describedby={galatNamaTampilan ? 'provider-settings-display-name-galat' : undefined}
                className="w-full px-2.5 py-1.5 min-h-[44px] sm:min-h-[38px] text-xs bg-bg-surface border border-border rounded-lg text-text-primary outline-none focus:border-accent"
              />
              {galatNamaTampilan && (
                <GalatField id="provider-settings-display-name-galat" className="text-label text-status-error mt-1">
                  {t(galatNamaTampilan)}
                </GalatField>
              )}
            </div>
            <div>
              <label htmlFor="provider-settings-base-url" className="block text-label uppercase tracking-[0.09em] text-text-muted font-semibold mb-1.5">{t('penyedia.urlDasarEndpoint')}</label>
              <input
                id="provider-settings-base-url"
                type="text"
                value={configForm.base_url}
                onChange={(e) => {
                  setConfigForm({ ...configForm, base_url: e.target.value });
                  if (galatBaseUrl) setGalatBaseUrl(null);
                }}
                aria-invalid={galatBaseUrl ? true : undefined}
                aria-describedby={galatBaseUrl ? 'provider-settings-base-url-galat' : undefined}
                className="w-full px-2.5 py-1.5 min-h-[44px] sm:min-h-[38px] text-xs bg-bg-surface border border-border rounded-lg text-text-primary font-mono outline-none focus:border-accent"
              />
              {galatBaseUrl && (
                <GalatField id="provider-settings-base-url-galat" className="text-label text-status-error mt-1">
                  {t(galatBaseUrl.kunci, { url: galatBaseUrl.url ?? '' })}
                </GalatField>
              )}
            </div>
            <div>
              <label htmlFor="provider-settings-priority" className="block text-label uppercase tracking-[0.09em] text-text-muted font-semibold mb-1.5">{t('penyedia.prioritasPerutean')}</label>
              <InputBilangan
                key={`prioritas-${selectedProvider?.id}-${sesiKiniPengaturan ?? 'tanpa-sesi'}`}
                id="provider-settings-priority"
                ariaLabel={t('penyedia.prioritasPerutean')}
                value={configForm.priority}
                onChange={(n) => setConfigForm({ ...configForm, priority: n })}
                min={0}
                max={100000}
                onValidityChange={catatValiditas('prioritas')}
                className="w-full px-2.5 py-1.5 min-h-[44px] sm:min-h-[38px] text-xs bg-bg-surface border border-border rounded-lg text-text-primary font-mono outline-none focus:border-accent"
              />
            </div>
            <div>
              <label htmlFor="provider-settings-weight" className="block text-label uppercase tracking-[0.09em] text-text-muted font-semibold mb-1.5">{t('penyedia.bobotPenyeimbang')}</label>
              <InputBilangan
                key={`bobot-${selectedProvider?.id}-${sesiKiniPengaturan ?? 'tanpa-sesi'}`}
                id="provider-settings-weight"
                ariaLabel={t('penyedia.bobotPenyeimbang')}
                value={configForm.weight}
                onChange={(n) => setConfigForm({ ...configForm, weight: n })}
                min={1}
                onValidityChange={catatValiditas('bobot')}
                className="w-full px-2.5 py-1.5 min-h-[44px] sm:min-h-[38px] text-xs bg-bg-surface border border-border rounded-lg text-text-primary font-mono outline-none focus:border-accent"
              />
            </div>
          </fieldset>
          {galatSimpan && (
            <GalatField id="provider-settings-simpan-galat" className="text-label text-status-error">
              {t('penyedia.gagalSimpanKonfigurasi', { pesan: galatSimpan })}
            </GalatField>
          )}
          <div className="flex justify-end pt-1">
            <Button type="submit" variant="primary" size="sm" isLoading={isSavingConfig || simpanKonfigurasiBerjalan} disabled={sedangDihapus} icon={<Check className="w-3.5 h-3.5" />}>
              {t('penyedia.simpanKonfigurasi')}
            </Button>
          </div>
        </form>
      )}

      {selectedProvider?.kind === 'google' && (
        <div>
          <span className="block text-label uppercase tracking-[0.09em] text-text-muted font-semibold mb-2">{t('penyedia.mitigasiAntigravity')}</span>
          <div className="px-2.5 py-2 rounded-lg border border-border bg-bg-surface-2/40 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className="font-bold text-text-primary">{t('penyedia.systemPromptSebagaiUser')}</span>
              <p className="text-label text-text-muted mt-0.5">
                {t('penyedia.mitigasiDeskripsi')}
              </p>
            </div>
            <Toggle
              checked={selectedProvider.system_as_user ?? false}
              onToggle={handleToggleSystemAsUser}
              disabled={menyimpanSystemAsUser || systemAsUserBerjalan || sedangDihapus}
              ariaLabel={t('penyedia.systemPromptAria')}
            />
          </div>
        </div>
      )}

      <div>
        <span className="block text-label uppercase tracking-[0.09em] text-text-muted font-semibold mb-2">{t('penyedia.jalurEgressKeluar')}</span>
        {/* B-1074: redaman ubin terkunci TIDAK lagi opacity-60 pada
            akar ubin — grup opacity itu ikut meredupkan lencana
            "Aktif" (putih atas aksen) ke 3,35:1. Redaman kini hanya
            pada span kiri (ikon + nama pool; nama tetap 5,69:1 /
            5,79:1), lencana di luar grup opacity: putih penuh atas
            aksen penuh 4,78:1. Ubin tetap terkunci: cursor-not-allowed
            + aria-disabled + tabIndex -1; kode terpilih (border +
            tint aksen) tidak berubah. Dikunci kontras-token.spec.ts. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          <div
            role="button"
            tabIndex={poolsTerkunci || presetSedangDipilih || sedangDihapus ? -1 : 0}
            aria-pressed={!selectedProvider?.egress_pool_id}
            onClick={() => {
              if (!poolsTerkunci && !presetSedangDipilih && !sedangDihapus) void handleSelectProxyPreset(null, t('penyedia.langsungTanpaProksi'));
            }}
            onKeyDown={(e) => {
              // B-879: jalur keyboard memanggil handler yang sama
              // persis dengan klik; ubin terkunci tetap diam.
              // B-987: ubin yang sedang memilih preset juga diam —
              // Enter/Spasi tidak boleh mengirim PUT kedua.
              if (poolsTerkunci || presetSedangDipilih || sedangDihapus) return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                void handleSelectProxyPreset(null, t('penyedia.langsungTanpaProksi'));
              }
            }}
            aria-disabled={poolsTerkunci || presetSedangDipilih || sedangDihapus || undefined}
            className={`p-3 min-h-[44px] rounded-lg border transition-all flex items-center justify-between gap-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
              poolsTerkunci
                ? 'cursor-not-allowed'
                : 'cursor-pointer'
            } ${
              !selectedProvider?.egress_pool_id
                ? 'border-accent bg-accent/10 shadow-sm'
                : 'border-border bg-bg-surface-2/40 hover:border-border/80'
            }`}
          >
            <span className={`flex items-center gap-1.5 min-w-0 ${poolsTerkunci ? 'opacity-60' : ''}`}>
              <Globe className="w-3.5 h-3.5 text-accent-text flex-shrink-0" />
              {/* B-1673: tanpa truncate — label ubin egress
                  terpotong "Direct (..." di grid drawer 560px;
                  kini membungkus dua baris bila sempit. */}
              <span className="font-bold text-text-primary leading-tight">{t('penyedia.langsungDirect')}</span>
            </span>
            {!selectedProvider?.egress_pool_id && (
              <span className="px-1.5 py-0.5 text-label rounded bg-accent text-white font-bold flex-shrink-0">{t('penyedia.aktif')}</span>
            )}
          </div>
          {egressPools.map((pool) => {
            const isSelected = selectedProvider?.egress_pool_id === pool.id;
            const poolSedangDihapus = idsPoolSedangDihapus.has(pool.id);
            return (
              <div
                key={pool.id}
                role="button"
                tabIndex={poolsTerkunci || presetSedangDipilih || sedangDihapus || poolSedangDihapus ? -1 : 0}
                aria-pressed={isSelected}
                onClick={() => {
                  if (!poolsTerkunci && !presetSedangDipilih && !sedangDihapus && !poolSedangDihapus) void handleSelectProxyPreset(pool.id, pool.name);
                }}
                onKeyDown={(e) => {
                  // B-879: jalur keyboard memanggil handler yang sama
                  // persis dengan klik; ubin terkunci tetap diam.
                  // B-987: ubin yang sedang memilih preset juga diam —
                  // Enter/Spasi tidak boleh mengirim PUT kedua.
                  if (poolsTerkunci || presetSedangDipilih || sedangDihapus || poolSedangDihapus) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void handleSelectProxyPreset(pool.id, pool.name);
                  }
                }}
                aria-disabled={poolsTerkunci || presetSedangDipilih || sedangDihapus || poolSedangDihapus || undefined}
                className={`p-3 min-h-[44px] rounded-lg border transition-all flex items-center justify-between gap-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
                  poolsTerkunci
                    ? 'cursor-not-allowed'
                    : 'cursor-pointer'
                } ${
                  isSelected
                    ? 'border-accent bg-accent/10 shadow-sm'
                    : 'border-border bg-bg-surface-2/40 hover:border-border/80'
                }`}
              >
                <span className={`flex items-center gap-1.5 min-w-0 ${poolsTerkunci ? 'opacity-60' : ''}`}>
                  <Globe className="w-3.5 h-3.5 text-accent-text flex-shrink-0" />
                  <span className="font-bold text-text-primary truncate">{pool.name}</span>
                </span>
                {isSelected && (
                  <span className="px-1.5 py-0.5 text-label rounded bg-accent text-white font-bold flex-shrink-0">{t('penyedia.aktif')}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="pt-3 border-t border-border">
        <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 flex items-center justify-between gap-2">
          <span className="text-label text-red-400 font-bold flex items-center gap-1.5 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
            <span className="truncate">{t('penyedia.hapusPermanenCatatan')}</span>
          </span>
          <Tooltip content={t('penyedia.hapusPenyediaPermanen')} position="left">
            <button
              type="button"
              onClick={() => selectedProvider && handleDeleteProvider(selectedProvider)}
              disabled={deletingProviderIds.has(selectedProvider?.id ?? '')}
              aria-label={t('penyedia.hapusPenyediaAria')}
              className="p-1.5 min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] inline-flex items-center justify-center rounded-md bg-red-500/15 text-red-400 border border-red-500/30 hover:bg-red-500/25 transition-colors cursor-pointer flex-shrink-0 focus:outline-none focus-visible:ring-1 focus-visible:ring-red-500 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
      </div>
    </div>
  );
};
