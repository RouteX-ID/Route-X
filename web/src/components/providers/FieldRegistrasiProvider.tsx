import React from 'react';
import { Globe, ChevronDown, ChevronUp } from 'lucide-react';
import type { Provider, EgressPool } from '../../types';
import { Select } from '../common/Select';
import { GalatField } from '../common/GalatField';
import type { KnownProviderPreset } from './ProviderIcons';
import { slugNamaProvider, type GalatProviderBaru } from './providerMatching';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { useIdsPoolSedangDihapus } from '../../lib/pendingOperasiModul';

// Field registrasi + egress + pengaturan lanjutan (B-1904 R7
// CreateProviderModal tahap 3): JSX dipindah utuh dari
// CreateProviderModal.tsx; state dan handler tetap di induk,
// diteruskan sebagai props eksplisit. Ketiga blok tidak berurutan
// di formulir (tab autentikasi + centang sinkronisasi di antaranya
// tetap di induk), jadi satu komponen ini dirender tiga kali
// dengan diskriminator `bagian`. Mode tambah-pool vs buat-baru
// satu sumber kebenaran dari induk (isAddToPoolMode) — anak tidak
// menghitung ulang dari modalMode/targetExistingProvider.

export interface FormProviderBaru {
  name: string;
  display_name: string;
  kind: Provider['kind'];
  base_url: string;
  priority: number;
  weight: number;
  timeout_ms: number;
  egress_pool_id: string | undefined;
}

interface PropsFieldRegistrasi {
  isAddToPoolMode: boolean;
  currentPreset: KnownProviderPreset | null;
  newProv: FormProviderBaru;
  setNewProv: React.Dispatch<React.SetStateAction<FormProviderBaru>>;
  galatProvider: GalatProviderBaru | null;
}

export type FieldRegistrasiProviderProps = (
  | ({ bagian: 'registrasi' } & PropsFieldRegistrasi)
  | {
      bagian: 'egress';
      egressPools: EgressPool[];
      selectedEgressPoolId: string;
      setSelectedEgressPoolId: React.Dispatch<React.SetStateAction<string>>;
    }
  | ({ bagian: 'lanjutan'; showAdvanced: boolean; setShowAdvanced: React.Dispatch<React.SetStateAction<boolean>> } & PropsFieldRegistrasi)
) & {
  // Ronde 7 temuan 7: beku selama submit wisaya
  // berjalan — Select portal perlu disabled eksplisit
  // di luar fieldset induk.
  disabled?: boolean;
};

export const FieldRegistrasiProvider: React.FC<FieldRegistrasiProviderProps> = (props) => {
  const { t } = useBahasa();
  const idsPoolSedangDihapus = useIdsPoolSedangDihapus();

  if (props.bagian === 'egress') {
    const { egressPools, selectedEgressPoolId, setSelectedEgressPoolId } = props;
    // Jalur Keluar (Proksi Egress) — B-827: label kini terasosiasi
    // ke Select lewat htmlFor/id (pola CredentialsTab cred-egress);
    // sebelumnya label tanpa htmlFor dan Select tanpa id, satu-
    // satunya Select formulir tanpa asosiasi label.
    return (
      <div className="pt-2.5 border-t border-border/50">
        <label htmlFor="provider-egress" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5 flex items-center gap-1.5">
          <Globe className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
          {t('penyedia.jalurKeluarOpsional')}
        </label>
        <Select
          id="provider-egress"
          disabled={props.disabled}
          value={selectedEgressPoolId}
          onChange={(val) => setSelectedEgressPoolId(val)}
          placeholder={t('penyedia.ikutiPenyediaLangsung')}
          options={[
            { value: '', label: t('penyedia.ikutiPenyediaLangsung'), description: t('penyedia.ikutiPenyediaDeskripsiModal') },
            ...egressPools.map((ep) => ({
              value: ep.id,
                disabled: idsPoolSedangDihapus.has(ep.id),
              label: `${ep.name} (${ep.kind.toUpperCase()})`,
              description: t('penyedia.protokolRegion', { protokol: ep.kind, region: ep.region || t('penyedia.regionBawaan') }),
            })),
          ]}
        />
      </div>
    );
  }

  const { isAddToPoolMode, currentPreset, newProv, setNewProv, galatProvider } = props;

  if (props.bagian === 'lanjutan') {
    const { showAdvanced, setShowAdvanced } = props;
    // Pengaturan Lanjutan: Hanya di mode create_new
    return !isAddToPoolMode && currentPreset ? (
      <div className="pt-2 border-t border-border/60">
        <button
          type="button"
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="inline-flex items-center gap-1.5 text-xs text-text-muted hover:text-accent-text font-medium transition-colors py-1 cursor-pointer min-h-[44px] sm:min-h-[38px]"
          aria-label={showAdvanced ? t('penyedia.sembunyikanLanjutan') : t('penyedia.tampilkanLanjutan')}
          aria-expanded={showAdvanced}
        >
          {showAdvanced ? <ChevronUp className="w-3.5 h-3.5 shrink-0 text-accent-text" aria-hidden="true" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0 text-accent-text" aria-hidden="true" />}
          <span>{showAdvanced ? t('penyedia.sembunyikanLanjutan') : t('penyedia.pengaturanLanjutan')}</span>
        </button>
        {showAdvanced && (
          <div className="mt-3 p-3 sm:p-5 rounded-xl border border-border/80 bg-bg-surface-2/40 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5" htmlFor="adv-provider-name">{t('penyedia.idUnikLabel')}</label>
                <input
                  id="adv-provider-name"
                  type="text"
                  required
                  placeholder={t('penyedia.placeholderIdUnik')}
                  value={newProv.name}
                  onChange={(e) => setNewProv({ ...newProv, name: e.target.value })}
                  aria-invalid={galatProvider?.field === 'name' ? true : undefined}
                  aria-describedby={galatProvider?.field === 'name' ? 'adv-provider-name-galat' : undefined}
                  className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
                />
                {galatProvider?.field === 'name' && (
                  <GalatField id="adv-provider-name-galat" className="text-label text-status-error mt-1">
                    {t(galatProvider.kunci, galatProvider.nilai)}
                  </GalatField>
                )}
                {slugNamaProvider(newProv.name) !== '' && slugNamaProvider(newProv.name) !== newProv.name.trim() && (
                  <p className="text-label text-text-muted mt-1">
                    {t('penyedia.namaTeknisTersimpan')}{' '}
                    <span className="font-mono text-text-secondary">{slugNamaProvider(newProv.name)}</span>
                  </p>
                )}
              </div>
              <div>
                <label className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5" htmlFor="adv-provider-baseurl">{t('penyedia.urlDasarLabel')}</label>
                <input
                  id="adv-provider-baseurl"
                  type="text"
                  required
                  value={newProv.base_url}
                  onChange={(e) => setNewProv({ ...newProv, base_url: e.target.value })}
                  aria-invalid={galatProvider?.field === 'base_url' ? true : undefined}
                  aria-describedby={galatProvider?.field === 'base_url' ? 'adv-provider-baseurl-galat' : undefined}
                  className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
                />
                {galatProvider?.field === 'base_url' && (
                  <GalatField id="adv-provider-baseurl-galat" className="text-label text-status-error mt-1">
                    {t(galatProvider.kunci, galatProvider.nilai)}
                  </GalatField>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    ) : null;
  }

  // FIELD REGISTRASI LENGKAP: Hanya tampil jika mode create_new
  return isAddToPoolMode ? null : (
      <>
        {!currentPreset ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5" htmlFor="provider-unique-id">{t('penyedia.idUnikLabel')}</label>
                <input
                  id="provider-unique-id"
                  type="text"
                  required
                  placeholder={t('penyedia.placeholderIdUnik')}
                  value={newProv.name}
                  onChange={(e) => setNewProv({ ...newProv, name: e.target.value })}
                  aria-invalid={galatProvider?.field === 'name' ? true : undefined}
                  aria-describedby={galatProvider?.field === 'name' ? 'provider-unique-id-galat' : undefined}
                  className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
                />
                {galatProvider?.field === 'name' && (
                  <GalatField id="provider-unique-id-galat" className="text-label text-status-error mt-1">
                    {t(galatProvider.kunci, galatProvider.nilai)}
                  </GalatField>
                )}
                {slugNamaProvider(newProv.name) !== '' && slugNamaProvider(newProv.name) !== newProv.name.trim() && (
                  <p className="text-label text-text-muted mt-1">
                    {t('penyedia.namaTeknisTersimpan')}{' '}
                    <span className="font-mono text-text-secondary">{slugNamaProvider(newProv.name)}</span>
                  </p>
                )}
              </div>
              <div>
                <label className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5" htmlFor="provider-display-name">{t('penyedia.namaTampilanWajibLabel')}</label>
                <input
                  id="provider-display-name"
                  type="text"
                  required
                  placeholder={t('penyedia.placeholderNamaPenyedia')}
                  value={newProv.display_name}
                  onChange={(e) => setNewProv({ ...newProv, display_name: e.target.value })}
                  aria-invalid={galatProvider?.field === 'display_name' ? true : undefined}
                  aria-describedby={galatProvider?.field === 'display_name' ? 'provider-display-name-galat' : undefined}
                  className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
                />
                {galatProvider?.field === 'display_name' && (
                  <GalatField id="provider-display-name-galat" className="text-label text-status-error mt-1">
                    {t(galatProvider.kunci, galatProvider.nilai)}
                  </GalatField>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="col-span-1">
                <Select
                  label={t('penyedia.jenisLabel')}
                  disabled={props.disabled}
                  value={newProv.kind}
                  onChange={(val) => setNewProv({ ...newProv, kind: val })}
                  options={[
                    { value: 'openai', label: 'OpenAI', description: t('penyedia.opsiOpenaiDeskripsi') },
                    { value: 'anthropic', label: 'Anthropic', description: t('penyedia.opsiAnthropicDeskripsi') },
                    { value: 'google', label: 'Google Gemini', description: t('penyedia.opsiGoogleDeskripsi') },
                    { value: 'openai_compatible', label: t('penyedia.kompatibelOpenai'), description: t('penyedia.opsiKompatibelDeskripsi') },
                    { value: 'custom', label: t('penyedia.mesinKustom'), description: t('penyedia.opsiKustomDeskripsi') },
                  ]}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1" htmlFor="provider-base-url">{t('penyedia.urlDasarLabel')}</label>
                <input
                  id="provider-base-url"
                  type="text"
                  required
                  value={newProv.base_url}
                  onChange={(e) => setNewProv({ ...newProv, base_url: e.target.value })}
                  aria-invalid={galatProvider?.field === 'base_url' ? true : undefined}
                  aria-describedby={galatProvider?.field === 'base_url' ? 'provider-base-url-galat' : undefined}
                  className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
                />
                {galatProvider?.field === 'base_url' && (
                  <GalatField id="provider-base-url-galat" className="text-label text-status-error mt-1">
                    {t(galatProvider.kunci, galatProvider.nilai)}
                  </GalatField>
                )}
              </div>
            </div>
          </>
        ) : (
          <div>
            <label className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5" htmlFor="provider-preset-label">{t('penyedia.namaLabelRouteX')}</label>
            <input
              id="provider-preset-label"
              type="text"
              required
              placeholder={currentPreset.displayName}
              value={newProv.display_name}
              onChange={(e) => setNewProv({ ...newProv, display_name: e.target.value })}
              aria-invalid={galatProvider?.field === 'display_name' ? true : undefined}
              aria-describedby={galatProvider?.field === 'display_name' ? 'provider-preset-label-galat' : undefined}
              className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary text-xs focus:outline-none focus:border-accent"
            />
            {galatProvider?.field === 'display_name' && (
              <GalatField id="provider-preset-label-galat" className="text-label text-status-error mt-1">
                {t(galatProvider.kunci, galatProvider.nilai)}
              </GalatField>
            )}
          </div>
        )}
      </>
  );
};
