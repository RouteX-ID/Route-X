import React, { useEffect, useState } from 'react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { AlertCircle, ShieldCheck, Trash2 } from 'lucide-react';
import type { ResetDataModalProps } from './types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

// Modal konfirmasi fitur Reset Data (B-1676). Pengaman utamanya adalah
// ketik-ulang harfiah "RESET": tombol eksekusi nonaktif sampai teks
// masukan persis sama, jadi klik yang tidak disengaja tidak bisa
// menghapus apa pun. Server tetap memvalidasi ulang konfirmasi yang
// sama — keadaan UI di sini bukan satu-satunya penjaga.
export const ResetDataModal: React.FC<ResetDataModalProps> = ({
  isOpen,
  scope,
  isResetting,
  onClose,
  onConfirmReset,
}) => {
  const { t } = useBahasa();
  const [konfirmasi, setKonfirmasi] = useState('');

  // Setiap modal dibuka (atau lingkup berganti), kolom konfirmasi
  // mulai dari kosong — ketik-ulang tidak boleh diwarisi dari
  // percobaan sebelumnya.
  useEffect(() => {
    if (isOpen) setKonfirmasi('');
  }, [isOpen, scope]);

  const pabrik = scope === 'pabrik';
  const cocok = konfirmasi === 'RESET';

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isResetting) onClose();
      }}
      title={pabrik ? t('pengaturan.konfirmasiResetPabrik') : t('pengaturan.konfirmasiResetOperasional')}
      footer={
        <div className="flex items-center justify-end gap-3 w-full">
          <Button
            variant="secondary"
            size="sm"
            disabled={isResetting}
            onClick={onClose}
          >
            {t('umum.batal')}
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={!cocok}
            isLoading={isResetting}
            onClick={onConfirmReset}
            icon={<Trash2 className="w-4 h-4" />}
          >
            {isResetting
              ? t('pengaturan.meresetData')
              : pabrik
                ? t('pengaturan.yaResetPabrikSekarang')
                : t('pengaturan.yaResetOperasional')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="p-3 sm:p-5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <span className="font-bold block text-text-primary text-sm">{t('pengaturan.tidakBisaDibatalkan')}</span>
            {/* Salinan ringkas di layar kompak (temuan tinjauan PR #23
                putaran 10): salinan panjang membuat kolom RESET jatuh
                di bawah lipatan pada ponsel 390×844 — versi ringkas
                menjaga label + kolom tampil di atas lipatan. */}
            <p className="hidden text-xs text-red-300/90 leading-relaxed sm:block">
              {pabrik
                ? t('pengaturan.resetPabrikDampak')
                : t('pengaturan.resetOperasionalDampak')}
            </p>
            <p className="text-xs text-red-300/90 leading-relaxed sm:hidden">
              {pabrik
                ? t('pengaturan.resetPabrikDampakRingkas')
                : t('pengaturan.resetOperasionalDampakRingkas')}
            </p>
          </div>
        </div>

        <div className="p-3 sm:p-5 bg-bg-surface-1/40 rounded-lg border border-border flex items-start gap-3">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <p className="hidden text-text-secondary leading-relaxed sm:block">
            {t('pengaturan.cadanganPraResetRincian')}
          </p>
          <p className="text-text-secondary leading-relaxed sm:hidden">
            {t('pengaturan.cadanganPraResetRingkas')}
          </p>
        </div>

        <div>
          <label htmlFor="reset-konfirmasi" className="block text-[11px] font-medium text-text-muted mb-1">
            {t('pengaturan.ketikUntukKonfirmasiAwal')}<span className="font-mono font-bold text-text-primary">RESET</span>{t('pengaturan.ketikUntukKonfirmasiAkhir')}
          </label>
          <input
            id="reset-konfirmasi"
            type="text"
            value={konfirmasi}
            onChange={(e) => setKonfirmasi(e.target.value)}
            disabled={isResetting}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="RESET"
            className="w-full min-h-[44px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-base sm:text-sm text-text-primary font-mono focus:outline-none focus:border-accent disabled:opacity-50"
          />
        </div>
      </div>
    </Modal>
  );
};
