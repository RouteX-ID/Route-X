import React from 'react';
import { Button } from '../common/Button';
import { Drawer } from '../common/Drawer';
import { Eye, EyeOff } from 'lucide-react';
import { Select } from '../common/Select';
import { GalatField } from '../common/GalatField';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { GalatTampil } from './galat';

export interface FormPenggunaBaru {
  email: string;
  name: string;
  password: string;
  role: 'admin' | 'user';
}

// B-1904 R7 Users tahap 2: drawer buat pengguna diekstrak utuh
// dari pages/Users.tsx (JSX pindah apa adanya). Handler dan state
// tetap di induk; komponen ini hanya tampilan. i18n: anak
// memanggil useBahasa() sendiri (pola TabelPengguna tahap 1).
export interface DrawerBuatPenggunaProps {
  isCreateOpen: boolean;
  mintaTutupBuat: (tutup: () => void) => Promise<void>;
  tutupBuat: () => void;
  membuatPengguna: boolean;
  handleCreate: (e: React.FormEvent) => Promise<void>;
  newUser: FormPenggunaBaru;
  setNewUser: React.Dispatch<React.SetStateAction<FormPenggunaBaru>>;
  galatEmailBaru: GalatTampil | null;
  setGalatEmailBaru: React.Dispatch<React.SetStateAction<GalatTampil | null>>;
  galatNamaBaru: GalatTampil | null;
  setGalatNamaBaru: React.Dispatch<React.SetStateAction<GalatTampil | null>>;
  galatSandiBaru: GalatTampil | null;
  setGalatSandiBaru: React.Dispatch<React.SetStateAction<GalatTampil | null>>;
  showNewUserPassword: boolean;
  setShowNewUserPassword: React.Dispatch<React.SetStateAction<boolean>>;
  teksGalat: (g: GalatTampil) => string;
}

export const DrawerBuatPengguna: React.FC<DrawerBuatPenggunaProps> = ({
  isCreateOpen,
  mintaTutupBuat,
  tutupBuat,
  membuatPengguna,
  handleCreate,
  newUser,
  setNewUser,
  galatEmailBaru,
  setGalatEmailBaru,
  galatNamaBaru,
  setGalatNamaBaru,
  galatSandiBaru,
  setGalatSandiBaru,
  showNewUserPassword,
  setShowNewUserPassword,
  teksGalat,
}) => {
  const { t } = useBahasa();

  return (
      <Drawer
        isOpen={isCreateOpen}
        onClose={() => void mintaTutupBuat(tutupBuat)}
        title={t('pengguna.tambah')}
        footer={
          <>
            <Button variant="ghost" onClick={() => void mintaTutupBuat(tutupBuat)}>
              {t('umum.batal')}
            </Button>
            <Button variant="primary" type="submit" form="create-user-form" disabled={membuatPengguna} isLoading={membuatPengguna}>
              {t('pengguna.simpanPengguna')}
            </Button>
          </>
        }
      >
        <form id="create-user-form" noValidate onSubmit={handleCreate} className="space-y-4 text-xs">
          <div>
            <label htmlFor="new-user-email" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('pengguna.labelEmail')}</label>
            <input
              id="new-user-email"
              type="email"
              required
              autoComplete="off"
              value={newUser.email}
              onChange={(e) => {
                setNewUser({ ...newUser, email: e.target.value });
                if (galatEmailBaru) setGalatEmailBaru(null);
              }}
              aria-invalid={galatEmailBaru ? true : undefined}
              aria-describedby={galatEmailBaru ? 'new-user-email-galat' : undefined}
              className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
            />
            {galatEmailBaru && (
              <GalatField id="new-user-email-galat" className="text-label text-status-error mt-1.5">
                {teksGalat(galatEmailBaru)}
              </GalatField>
            )}
          </div>
          <div>
            <label htmlFor="new-user-name" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('pengguna.labelNamaTampilan')}</label>
            <input
              id="new-user-name"
              type="text"
              required
              autoComplete="off"
              value={newUser.name}
              onChange={(e) => {
                setNewUser({ ...newUser, name: e.target.value });
                if (galatNamaBaru) setGalatNamaBaru(null);
              }}
              aria-invalid={galatNamaBaru ? true : undefined}
              aria-describedby={galatNamaBaru ? 'new-user-name-galat' : undefined}
              className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
            />
            {galatNamaBaru && (
              <GalatField id="new-user-name-galat" className="text-label text-status-error mt-1.5">
                {teksGalat(galatNamaBaru)}
              </GalatField>
            )}
          </div>
          <div>
            <label htmlFor="new-user-password" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('pengguna.labelKataSandiAwal')}</label>
            <div className="relative">
              <input
                id="new-user-password"
                type={showNewUserPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={newUser.password}
                onChange={(e) => {
                  setNewUser({ ...newUser, password: e.target.value });
                  if (galatSandiBaru) setGalatSandiBaru(null);
                }}
                aria-invalid={galatSandiBaru ? true : undefined}
                aria-describedby={galatSandiBaru ? 'new-user-password-galat' : undefined}
                // Ronde 1 Neon PR #83: pr-14 ponsel agar hitbox tombol
                // mata (44px + right-2 = 52px) tidak menimpa area teks;
                // desktop tetap pr-10 (tombol 28px + right-2 = 36px).
                className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] pr-14 sm:pr-10 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={() => setShowNewUserPassword(!showNewUserPassword)}
                aria-pressed={showNewUserPassword}
                // B-1864: samakan ke pola keluarga B-1833 (44px ponsel /
                // 28px desktop); right-2 + p-1.5 dipertahankan — area
                // sentuh membesar, ikon 16px tetap terpusat.
                className="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-white p-1.5 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 inline-flex items-center justify-center cursor-pointer"
                aria-label={showNewUserPassword ? t('pengguna.sembunyikanKataSandi') : t('pengguna.lihatKataSandi')}
              >
                {showNewUserPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
            {galatSandiBaru && (
              <GalatField id="new-user-password-galat" className="text-label text-status-error mt-1.5">
                {teksGalat(galatSandiBaru)}
              </GalatField>
            )}
            <p className="text-label text-text-muted mt-1.5">
              {t('pengguna.petunjukSandiAwal')}
            </p>
          </div>
          <div>
            <Select
              id="new-user-role"
              label={t('pengguna.labelPeran')}
              value={newUser.role}
              onChange={(val) => setNewUser({ ...newUser, role: val as 'admin' | 'user' })}
              options={[
                { value: 'user', label: t('pengguna.opsiBiasa') },
                { value: 'admin', label: t('pengguna.opsiAdmin') },
              ]}
            />
            <p className="text-label text-text-muted mt-1.5">
              {t('pengguna.petunjukPeran')}
            </p>
          </div>
        </form>
      </Drawer>
  );
};
