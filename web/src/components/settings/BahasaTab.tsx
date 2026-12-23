import React from 'react';
import { Languages } from 'lucide-react';
import { Select } from '../common/Select';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { Bahasa } from '../../lib/bahasa/inti';

// Tab kelima Pengaturan (PR-I1, keputusan Arpay 14 Des 2026):
// saklar bahasa antarmuka. Berlaku seketika tanpa reload, tersimpan
// di localStorage peramban ini (routex_bahasa), bawaan Indonesia.
// Isi halaman yang belum termigrasi tetap Indonesia sampai tahap
// i18n berikutnya — dinyatakan jujur di teks deskripsi.
export const BahasaTab: React.FC = () => {
  const { bahasa, aturBahasa, t } = useBahasa();
  return (
    <div className="max-w-[660px] bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
      <div className="flex items-center gap-2">
        <Languages className="w-4 h-4 shrink-0 text-text-muted" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-text-primary">
          {t('pengaturan.bahasaJudul')}
        </h2>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-text-secondary max-w-xl">
        {t('pengaturan.bahasaDeskripsi')}
      </p>
      <div className="mt-4 max-w-xs">
        <label
          htmlFor="pengaturan-bahasa"
          className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5"
        >
          {t('pengaturan.bahasaLabel')}
        </label>
        <Select
          id="pengaturan-bahasa"
          value={bahasa}
          onChange={(nilai) => aturBahasa(nilai as Bahasa)}
          options={[
            { value: 'id', label: t('pengaturan.bahasaIndonesia') },
            { value: 'en', label: t('pengaturan.bahasaInggris') },
          ]}
        />
      </div>
    </div>
  );
};
