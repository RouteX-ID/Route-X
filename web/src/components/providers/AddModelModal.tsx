import React, { useState } from 'react';
import type { Provider } from '../../types';
import type { api as apiClient } from '../../api/client';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { GalatField } from '../common/GalatField';
import { Plus } from 'lucide-react';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { pesanGalatMentah } from '../../utils/error';

export interface AddModelModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedProvider: Provider | null;
  loadProviderDetails: (providerId: string) => Promise<void>;
  toast: {
    success: (msg: string, title?: string) => void;
    error: (msg: string, title?: string) => void;
    info?: (msg: string) => void;
  };
  api: typeof apiClient;
}

export const AddModelModal: React.FC<AddModelModalProps> = ({
  isOpen,
  onClose,
  selectedProvider,
  loadProviderDetails,
  toast,
  api,
}) => {
  const { t } = useBahasa();
  const [newModelName, setNewModelName] = useState('');
  // B-949: galat nama model wajib tampil inline terasosiasi ke
  // field-nya (GalatField pola B-812); toast dipertahankan (B-926).
  // Keadaan boolean (bukan string terjemahan) agar pesan yang
  // sedang tampil ikut saklar bahasa (pola PR-I2).
  const [galatNamaModel, setGalatNamaModel] = useState(false);
  const [isSavingModel, setIsSavingModel] = useState(false);

  // B-1234 (Putaran Bersih UI/UX #27): daftarkan kekotoran modal ke
  // penjaga navigasi global selama modal terbuka. Satu-satunya field
  // input modal ini adalah newModelName (galat + keadaan simpan bukan
  // draf), jadi kotor = nama model tak-kosong.
  useDaftarkanPemeriksaKotor(isOpen, newModelName !== '');

  const handleAddModelManual = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (isSavingModel) return;
    if (!selectedProvider) return;
    const trimmed = newModelName.trim();
    if (!trimmed) {
      setGalatNamaModel(true);
      toast.error(t('penyedia.namaModelWajib'), t('penyedia.dataModelTidakLengkap'));
      return;
    }
    setGalatNamaModel(false);

    setIsSavingModel(true);
    try {
      await api.providers.addModel(selectedProvider.id, trimmed);
      toast.success(t('penyedia.modelDidaftarkan', { nama: trimmed }), t('penyedia.modelDitambahkan'));
      setNewModelName('');
      onClose();
      await loadProviderDetails(selectedProvider.id);
      // Tanpa invalidasi ['models']: tidak ada konsumen TanStack
      // Query untuk daftar model global sejak konsolidasi Client
      // (lihat catatan FE-22 di Providers.tsx handleSyncModels).
    } catch (err: unknown) {
      const errMsg = pesanGalatMentah(err);
      toast.error(t('penyedia.gagalTambahModel', { pesan: errMsg }));
    } finally {
      setIsSavingModel(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('penyedia.tambahModelManualJudul', { nama: selectedProvider?.display_name || selectedProvider?.name || '' })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('penyedia.batal')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            form="add-model-manual-form"
            isLoading={isSavingModel}
            icon={<Plus className="w-4 h-4" />}
          >
            {t('penyedia.simpanModel')}
          </Button>
        </>
      }
    >
      <form id="add-model-manual-form" noValidate onSubmit={handleAddModelManual} className="space-y-4 text-xs">
        <div>
          <label htmlFor="add-model-id" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('penyedia.idModelLabel')}</label>
          <input
            id="add-model-id"
            type="text"
            name="model_name"
            aria-invalid={galatNamaModel ? true : undefined}
            aria-describedby={galatNamaModel ? 'add-model-id-hint add-model-id-galat' : 'add-model-id-hint'}
            required
            placeholder={t('penyedia.contohModelPlaceholder')}
            value={newModelName}
            onChange={(e) => setNewModelName(e.target.value)}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
          />
          {galatNamaModel && (
            <GalatField id="add-model-id-galat" className="text-[11px] text-status-error mt-1">
              {t('penyedia.namaModelWajib')}
            </GalatField>
          )}
          <p id="add-model-id-hint" className="text-[11px] text-text-muted mt-1">{t('penyedia.petunjukModel')}</p>
        </div>
      </form>
    </Modal>
  );
};
