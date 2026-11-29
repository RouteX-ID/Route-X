import React from 'react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { GalatField } from '../common/GalatField';
import { Save } from 'lucide-react';
import type { CreateSettingModalProps } from './types';

export const CreateSettingModal: React.FC<CreateSettingModalProps> = ({
  isOpen,
  isCreating,
  newSetting,
  galatKunci,
  galatNilai,
  onClose,
  onChange,
  onSubmit,
}) => {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Tambah Parameter Runtime"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Batal
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="create-setting-form"
            isLoading={isCreating}
            icon={<Save className="w-3.5 h-3.5" />}
          >
            Simpan Parameter
          </Button>
        </div>
      }
    >
      <form id="create-setting-form" noValidate onSubmit={onSubmit} className="space-y-4 text-xs">
        <div>
          <label htmlFor="setting-key" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">
            Kunci Parameter (Key) *
          </label>
          <input
            id="setting-key"
            type="text"
            aria-invalid={galatKunci ? true : undefined}
            aria-describedby={galatKunci ? 'setting-key-hint setting-key-galat' : 'setting-key-hint'}
            required
            placeholder="catatan:jadwal-pemeliharaan"
            value={newSetting.key}
            onChange={(e) => onChange('key', e.target.value)}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
          />
          {galatKunci && (
            <GalatField id="setting-key-galat" className="text-[11px] text-status-error mt-1">
              {galatKunci}
            </GalatField>
          )}
          <span id="setting-key-hint" className="text-[11px] text-text-muted mt-1 block">
            Gunakan huruf kecil, angka, dan titik/titik dua sebagai pemisah namespace.
          </span>
        </div>

        <div>
          <label htmlFor="setting-description" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">
            Deskripsi Singkat (Opsional)
          </label>
          <input
            id="setting-description"
            type="text"
            placeholder="Fungsi atau tujuan parameter…"
            value={newSetting.description}
            onChange={(e) => onChange('description', e.target.value)}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
          />
        </div>

        <div>
          <label htmlFor="setting-value" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">
            Nilai Parameter (Value) *
          </label>
          <textarea
            id="setting-value"
            rows={4}
            required
            aria-invalid={galatNilai ? true : undefined}
            aria-describedby={galatNilai ? 'setting-value-galat' : undefined}
            placeholder="Masukkan teks biasa, angka, boolean, atau format JSON…"
            value={newSetting.value}
            onChange={(e) => onChange('value', e.target.value)}
            className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
          />
          {galatNilai && (
            <GalatField id="setting-value-galat" className="text-[11px] text-status-error mt-1">
              {galatNilai}
            </GalatField>
          )}
        </div>
      </form>
    </Modal>
  );
};
