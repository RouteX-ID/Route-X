import React, { useContext, useEffect, useRef, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import type { Provider } from '../../types';
import type { api as apiClient } from '../../api/client';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { GalatField } from '../common/GalatField';
import { Select } from '../common/Select';
import { Plus } from 'lucide-react';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { pesanGalatMentah } from '../../utils/error';
import { segarkanKatalogPemetaan } from '../models/useKatalogModel';
import { identitasSesiKini, useIdentitasSesi } from '../../lib/identitasSesi';
import { penerimaRekonsiliasiAktif } from '../../lib/penerimaRekonsiliasiPenyedia';
import { umumkanMutasiPemetaanKePerutean } from '../../lib/penerimaMutasiHalaman';
import { useEntitasTerhapus } from '../../lib/entitasTerhapus';
import {
  kunciPendingOperasi,
  pendingOperasiBerjalan,
  usePendingOperasiModul,
} from '../../lib/pendingOperasiModul';

export interface AddModelModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedProvider: Provider | null;
  // Review Blacksmith PR h-black01#1 ronde 3 temuan 5:
  // opsional — halaman katalog Model & Harga tidak
  // memiliki rincian drawer penyedia; penyegaran
  // katalog terarah di bawah sudah mencakup baris +
  // hitungannya, dan meneruskan penyegaran global
  // katalog sebagai callback ini membatalkan pemetaan
  // + harga penyedia lain.
  loadProviderDetails?: (providerId: string) => Promise<void>;
  toast: {
    success: (msg: string, title?: string) => void;
    error: (msg: string, title?: string) => void;
    info?: (msg: string) => void;
  };
  api: typeof apiClient;
  // Refaktor UI/UX Des 2026: pintu masuk kedua dari katalog Model &
  // Harga, yang tidak berada dalam konteks satu penyedia. Bila daftar
  // ini diberikan dan selectedProvider null, modal menampilkan pemilih
  // penyedia (Select) di atas ID model; laci Penyedia tetap memakai
  // selectedProvider seperti sebelumnya.
  pilihanPenyedia?: Provider[];
}

export const AddModelModal: React.FC<AddModelModalProps> = ({
  isOpen,
  onClose,
  selectedProvider,
  loadProviderDetails,
  toast,
  api,
  pilihanPenyedia,
}) => {
  const { t } = useBahasa();
  // CodeRabbit PR #282: tambah model mengubah jumlah model kartu
  // penyedia (query kanonis katalog) — invalidasi sesudah sukses.
  // Konteks opsional agar spec unit tanpa provider tetap sah.
  const queryClient = useContext(QueryClientContext);
  const [newModelName, setNewModelName] = useState('');
  const [idPenyediaPilihan, setIdPenyediaPilihan] = useState('');
  const [galatPenyedia, setGalatPenyedia] = useState(false);
  const modePilihPenyedia = !selectedProvider && pilihanPenyedia !== undefined;
  const penyediaTujuan =
    selectedProvider ?? pilihanPenyedia?.find((p) => p.id === idPenyediaPilihan) ?? null;
  // B-949: galat nama model wajib tampil inline terasosiasi ke
  // field-nya (GalatField pola B-812); toast dipertahankan (B-926).
  // Keadaan boolean (bukan string terjemahan) agar pesan yang
  // sedang tampil ikut saklar bahasa (pola PR-I2).
  const [galatNamaModel, setGalatNamaModel] = useState(false);
  const [isSavingModel, setIsSavingModel] = useState(false);
  // Sapuan CodeRabbit PR #282 (review 6444390123): sesi pembukaan
  // modal — komponen ini tetap terpasang di halaman selagi modal
  // tertutup, jadi simpan yang selesai sesudah operator menutup
  // modal lalu membukanya lagi (mis. untuk provider lain) tidak
  // boleh menghapus draf sesi baru atau menutup modalnya.
  // Penyelesaian hanya membersihkan + menutup sesi yang sama;
  // toast + invalidasi tetap disampaikan ke pemrakarsa.
  const sesiModalRef = useRef(0);
  const modalTerbukaRef = useRef(false);
  // Ronde 11 temuan 9: draf nama model terikat ID
  // penyedia pemiliknya — batal di A lalu buka di B
  // tidak membawa nama/galat A. Pembukaan ulang
  // penyedia yang sama mempertahankan draf; mode
  // pemilih katalog (selectedProvider null) tidak
  // diubah perilakunya.
  const idPemilikDrafRef = useRef<string | null>(null);
  useEffect(() => {
    if (isOpen && !modalTerbukaRef.current) {
      sesiModalRef.current += 1;
      // Ronde 6 temuan 2: indikator simpan sesi modal
      // baru tidak mewarisi simpan sesi sebelumnya.
      setIsSavingModel(false);
      if (
        selectedProvider &&
        idPemilikDrafRef.current !== null &&
        idPemilikDrafRef.current !== selectedProvider.id
      ) {
        setNewModelName('');
        setGalatNamaModel(false);
      }
      if (selectedProvider) {
        idPemilikDrafRef.current = selectedProvider.id;
      }
    } else if (
      isOpen &&
      selectedProvider &&
      idPemilikDrafRef.current !== null &&
      idPemilikDrafRef.current !== selectedProvider.id
    ) {
      // Penyedia berganti selagi modal terbuka.
      sesiModalRef.current += 1;
      setIsSavingModel(false);
      setNewModelName('');
      setGalatNamaModel(false);
      idPemilikDrafRef.current = selectedProvider.id;
    }
    modalTerbukaRef.current = isOpen;
  }, [isOpen, selectedProvider]);
  // Sapuan ronde 11 temuan 2/9: identitas sesi berganti
  // (komponen mandiri di luar key halaman) membuang draf
  // nama/pilihan penyedia sesi lama walau ID penyedia
  // sama; penyelesaian simpan lama tidak menutup modal
  // sesi pengganti (generasi naik).
  const sesiKiniModal = useIdentitasSesi();
  const sesiSebelumnyaModalRef = useRef(sesiKiniModal);
  useEffect(() => {
    if (sesiSebelumnyaModalRef.current === sesiKiniModal) return;
    sesiSebelumnyaModalRef.current = sesiKiniModal;
    sesiModalRef.current += 1;
    // Ronde 12 temuan 12: pemilik draf berikutnya adalah
    // penyedia yang kini tampil — pergantian penyedia
    // sesudah reset sesi tetap membersihkan nama lama.
    idPemilikDrafRef.current = selectedProvider?.id ?? null;
    setNewModelName('');
    setIdPenyediaPilihan('');
    setGalatNamaModel(false);
    setGalatPenyedia(false);
    setIsSavingModel(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesiKiniModal, selectedProvider?.id]);
  // Ronde 6 temuan 6: penjaga DELETE di pemilik
  // mutasi — katalog memilih penyedia yang DELETE-nya
  // berjalan tidak boleh menambah model ke sana.
  const pendingHapus = usePendingOperasiModul();
  // Ronde 7 temuan 6: POST identik yang masih berjalan
  // (sesi modal sebelumnya) menonaktifkan Simpan untuk
  // target+nama yang sama persis.
  const tambahIdentikBerjalan =
    penyediaTujuan != null &&
    newModelName.trim() !== '' &&
    pendingHapus.kunci.has(
      kunciPendingOperasi(
        'tambahModel',
        identitasSesiKini(),
        penyediaTujuan.id,
        newModelName.trim(),
      ),
    );
  const tujuanSedangDihapus =
    penyediaTujuan != null &&
    pendingHapus.kunci.has(
      kunciPendingOperasi(
        'hapusPenyedia',
        identitasSesiKini(),
        penyediaTujuan.id,
      ),
    );

  // B-1234 (Putaran Bersih UI/UX #27): daftarkan kekotoran modal ke
  // penjaga navigasi global selama modal terbuka. Satu-satunya field
  // input modal ini adalah newModelName (galat + keadaan simpan bukan
  // draf), jadi kotor = nama model tak-kosong.
  useDaftarkanPemeriksaKotor(isOpen, newModelName !== '');

  // Review Blacksmith PR h-black01#1 ronde 4 temuan 2:
  // penyedia tujuan modal ini (selectedProvider di laci
  // Penyedia, pilihan Select di katalog) yang DELETE-nya
  // terkonfirmasi sukses menutup modal + membersihkan
  // drafnya — modal tidak bertahan dengan tujuan null/
  // basi dan draf penyedia terhapus tidak terbawa saat
  // modal dibuka lagi untuk penyedia lain. Komponen ini
  // tetap terpasang selagi tertutup, jadi pembersihan
  // draf wajib eksplisit di sini.
  useEntitasTerhapus('penyedia', (id) => {
    if (selectedProvider?.id !== id && idPenyediaPilihan !== id) return;
    sesiModalRef.current += 1;
    idPemilikDrafRef.current = null;
    setNewModelName('');
    setIdPenyediaPilihan('');
    setGalatNamaModel(false);
    setGalatPenyedia(false);
    if (isOpen) onClose();
  });

  const handleAddModelManual = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (isSavingModel) return;
    // Refaktor UI/UX Des 2026: mode pemilih penyedia (katalog) —
    // penyedia wajib dipilih; galatnya inline seperti nama model.
    if (modePilihPenyedia && !penyediaTujuan) {
      setGalatPenyedia(true);
      toast.error(t('model.penyediaWajib'), t('penyedia.dataModelTidakLengkap'));
      return;
    }
    if (!penyediaTujuan) return;
    if (
      pendingOperasiBerjalan(
        kunciPendingOperasi(
          'hapusPenyedia',
          identitasSesiKini(),
          penyediaTujuan.id,
        ),
      )
    ) {
      return;
    }
    setGalatPenyedia(false);
    const trimmed = newModelName.trim();
    if (!trimmed) {
      setGalatNamaModel(true);
      toast.error(t('penyedia.namaModelWajib'), t('penyedia.dataModelTidakLengkap'));
      return;
    }
    setGalatNamaModel(false);

    // Ronde 7 temuan 6: dedup jaringan terpisah dari
    // indikator formulir — Batal + buka lagi mereset
    // indikator sesi baru, tetapi POST tambah model
    // identik (penyedia+nama sama) tidak diterbitkan
    // kedua selagi POST pertama berjalan. Target/nama
    // lain tetap bisa disimpan.
    const kunciTambah = kunciPendingOperasi(
      'tambahModel',
      identitasSesiKini(),
      penyediaTujuan.id,
      trimmed,
    );
    if (!pendingHapus.mulai(kunciTambah)) return;
    setIsSavingModel(true);
    const sesiSimpan = sesiModalRef.current;
    // Review Blacksmith PR h-black01#1 ronde 3 temuan 3:
    // tangkap sesi asal + penyedia tujuan SEBELUM POST —
    // penyelesaian yang tiba sesudah halaman Penyedia
    // remount (modal ditutup, pindah halaman, kembali,
    // drawer dibuka lagi) wajib menyegarkan rincian
    // halaman yang kini tampil lewat penerima aktifnya,
    // bukan loadProviderDetails instance lama. sesiModalRef
    // di atas tetap menjaga draf modal berikutnya;
    // keduanya menyelesaikan masalah yang berbeda.
    const sesiAsal = identitasSesiKini();
    const providerId = penyediaTujuan.id;
    const segarkanSesudahMutasi = async () => {
      // Sapuan ronde 10 temuan 5: sesi pengganti tidak
      // menerima rekonsiliasi/toast penyelesaian lama.
      if (identitasSesiKini() !== sesiAsal) return;
      umumkanMutasiPemetaanKePerutean(sesiAsal);
      const penerima = penerimaRekonsiliasiAktif(sesiAsal, providerId);
      await Promise.all([
        queryClient
          ? segarkanKatalogPemetaan(queryClient, providerId)
          : undefined,
        penerima?.muatUlangRincian(providerId) ??
          loadProviderDetails?.(providerId),
      ]);
    };
    try {
      try {
        await api.providers.addModel(providerId, trimmed);
      } finally {
        pendingHapus.selesai(kunciTambah);
      }
      if (identitasSesiKini() === sesiAsal) {
        toast.success(t('penyedia.modelDidaftarkan', { nama: trimmed }), t('penyedia.modelDitambahkan'));
      }
      if (modalTerbukaRef.current && sesiModalRef.current === sesiSimpan && identitasSesiKini() === sesiAsal) {
        setNewModelName('');
        setIdPenyediaPilihan('');
        onClose();
      }
      // Review 6447791558: invalidasi katalog dimulai segera
      // sesudah mutasi, reload rincian paralel dengannya —
      // tidak menunggu refetch katalog selesai. Ronde 2
      // temuan 3: kanonis + pemetaan penyedia tujuan.
      await segarkanSesudahMutasi();
    } catch (err: unknown) {
      const errMsg = pesanGalatMentah(err);
      if (identitasSesiKini() === sesiAsal) {
        toast.error(t('penyedia.gagalTambahModel', { pesan: errMsg }));
      }
      // Sapuan review 6447791558: tambah model yang gagal bisa
      // terapan di server — katalog + rincian dimuat ulang,
      // lewat penerima aktif yang sama (galat ambigu).
      await segarkanSesudahMutasi();
    } finally {
      // Sapuan ronde 5 temuan 4: finally sesi lama tidak
      // mematikan indikator simpan sesi modal berikutnya.
      if (sesiModalRef.current === sesiSimpan) setIsSavingModel(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        modePilihPenyedia
          ? t('model.tambahModel')
          : t('penyedia.tambahModelManualJudul', { nama: selectedProvider?.display_name || selectedProvider?.name || '' })
      }
      footer={
        <>
          {tambahIdentikBerjalan && !isSavingModel && (
            <p role="status" className="text-label text-text-muted mr-auto">
              {t('penyedia.operasiSedangBerjalan')}
            </p>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t('penyedia.batal')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            form="add-model-manual-form"
            isLoading={isSavingModel}
            disabled={tujuanSedangDihapus || tambahIdentikBerjalan}
            icon={<Plus className="w-4 h-4" />}
          >
            {t('penyedia.simpanModel')}
          </Button>
        </>
      }
    >
      <form id="add-model-manual-form" noValidate onSubmit={handleAddModelManual} className="space-y-4 text-xs">
        {modePilihPenyedia && (
          <Select
            disabled={isSavingModel}
            label={t('model.pilihPenyedia')}
            required
            value={idPenyediaPilihan}
            onChange={(v) => {
              setIdPenyediaPilihan(v);
              setGalatPenyedia(false);
            }}
            placeholder={t('model.pilihPenyediaPlaceholder')}
            options={(pilihanPenyedia ?? []).map((p) => ({
              value: p.id,
              label: p.display_name || p.name,
              description: p.kind,
              disabled: pendingHapus.kunci.has(
                kunciPendingOperasi(
                  'hapusPenyedia',
                  identitasSesiKini(),
                  p.id,
                ),
              ),
            }))}
            error={galatPenyedia ? t('model.penyediaWajib') : undefined}
          />
        )}
        <div>
          <label htmlFor="add-model-id" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('penyedia.idModelLabel')}</label>
          <input
            id="add-model-id"
            disabled={isSavingModel}
            type="text"
            name="model_name"
            aria-invalid={galatNamaModel ? true : undefined}
            aria-describedby={galatNamaModel ? 'add-model-id-hint add-model-id-galat' : 'add-model-id-hint'}
            required
            placeholder={t('penyedia.contohModelPlaceholder')}
            value={newModelName}
            onChange={(e) => {
              // Sapuan feedback review 6445528173: galat nama
              // kosong tidak menempel sesudah operator mengisi.
              if (galatNamaModel) setGalatNamaModel(false);
              setNewModelName(e.target.value);
            }}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
          />
          {galatNamaModel && (
            <GalatField id="add-model-id-galat" className="text-label text-status-error mt-1">
              {t('penyedia.namaModelWajib')}
            </GalatField>
          )}
          <p id="add-model-id-hint" className="text-label text-text-muted mt-1">{t('penyedia.petunjukModel')}</p>
        </div>
      </form>
    </Modal>
  );
};
