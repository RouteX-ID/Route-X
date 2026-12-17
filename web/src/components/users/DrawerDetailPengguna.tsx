import React from 'react';
import type { User } from '../../types';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Drawer } from '../common/Drawer';
import { KeyRound, LogOut, Pencil, Eye, EyeOff, Shield } from 'lucide-react';
import { Select } from '../common/Select';
import { GalatField } from '../common/GalatField';
import { getErrorMessage } from '../../utils/error';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { GalatTampil } from './galat';

// B-1904 R7 Users tahap 3: drawer detail/kelola pengguna
// diekstrak utuh dari pages/Users.tsx (JSX pindah apa adanya).
// Handler dan state tetap di induk; komponen ini hanya tampilan.
// i18n: anak memanggil useBahasa() sendiri (pola tahap 1-2).
export interface DrawerDetailPenggunaProps {
  users: User[];
  detailUserId: string | null;
  detail: { roles: string[]; permissions: string[] } | null;
  detailError: { galat: unknown } | null;
  mintaTutupDetail: (tutup: () => void) => Promise<void>;
  tutupDetail: () => void;
  openDetail: (id: string) => Promise<void>;
  aksiTerkunci: boolean;
  peranDetail: 'admin' | 'user';
  setPeranDetail: React.Dispatch<React.SetStateAction<'admin' | 'user'>>;
  menyimpanPeran: boolean;
  handleSimpanPeran: () => void;
  renameName: string;
  setRenameName: React.Dispatch<React.SetStateAction<string>>;
  galatKelolaNama: GalatTampil | null;
  setGalatKelolaNama: React.Dispatch<React.SetStateAction<GalatTampil | null>>;
  menyimpanNama: boolean;
  handleSimpanNama: () => void;
  resetPw: { userId: string; temp: string } | null;
  setResetPw: React.Dispatch<React.SetStateAction<{ userId: string; temp: string } | null>>;
  showResetPassword: boolean;
  setShowResetPassword: React.Dispatch<React.SetStateAction<boolean>>;
  galatKelolaSandi: GalatTampil | null;
  setGalatKelolaSandi: React.Dispatch<React.SetStateAction<GalatTampil | null>>;
  meresetSandi: boolean;
  handleForceReset: (u: User) => Promise<void>;
  mencabutSesi: boolean;
  handleRevokeSessions: (u: User) => Promise<void>;
  teksGalat: (g: GalatTampil) => string;
}

export const DrawerDetailPengguna: React.FC<DrawerDetailPenggunaProps> = ({
  users,
  detailUserId,
  detail,
  detailError,
  mintaTutupDetail,
  tutupDetail,
  openDetail,
  aksiTerkunci,
  peranDetail,
  setPeranDetail,
  menyimpanPeran,
  handleSimpanPeran,
  renameName,
  setRenameName,
  galatKelolaNama,
  setGalatKelolaNama,
  menyimpanNama,
  handleSimpanNama,
  resetPw,
  setResetPw,
  showResetPassword,
  setShowResetPassword,
  galatKelolaSandi,
  setGalatKelolaSandi,
  meresetSandi,
  handleForceReset,
  mencabutSesi,
  handleRevokeSessions,
  teksGalat,
}) => {
  const { t } = useBahasa();

  return (
      <Drawer
        isOpen={detailUserId !== null}
        onClose={() => void mintaTutupDetail(tutupDetail)}
        title={t('pengguna.kelolaJudul')}
        lebar="lebar"
        footer={
          <Button variant="ghost" onClick={() => void mintaTutupDetail(tutupDetail)}>
            {t('umum.tutup')}
          </Button>
        }
      >
        {!detail && detailError ? (
          <div className="py-6 text-center space-y-3">
            <p role="alert" className="text-xs text-red-400">
              {t('pengguna.detailBelumDimuat', { pesan: getErrorMessage(detailError.galat) })}
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => detailUserId && void openDetail(detailUserId)}
            >
              {t('umum.cobaLagi')}
            </Button>
          </div>
        ) : !detail ? (
          <p className="text-xs text-text-muted py-6 text-center">{t('pengguna.memuatDetail')}</p>
        ) : (
          <div className="space-y-5 text-xs">
            {/* B-1063: email PENUH di drawer detail — di tabel desktop
                email terpotong dan drawer ini sebelumnya tidak
                merender email sama sekali, jadi pada lebar desktop
                tidak ada jalur membaca email utuh (pola permukaan
                detail B-963; kartu mobile sudah break-all). */}
            <div>
              <span className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">{t('pengguna.labelEmailPolos')}</span>
              <p className="font-mono text-xs text-text-primary break-all">
                {users.find((x) => x.id === detailUserId)?.email ?? '—'}
              </p>
            </div>

            <div className="flex items-center justify-between p-3 bg-bg-surface-2 border border-border rounded-nav">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-accent-text" />
                <span className="text-text-primary font-semibold">{t('pengguna.tingkatAkses')}</span>
              </div>
              {detail.roles.includes('Admin') ? (
                <Badge variant="lime" className="font-mono">{t('pengguna.administratorPenuh')}</Badge>
              ) : (
                <Badge variant="neutral" className="font-mono">{t('pengguna.penggunaBiasa')}</Badge>
              )}
            </div>

            <div>
              <span className="block text-label font-medium uppercase tracking-wider text-text-muted mb-2">{t('pengguna.ubahPeran')}</span>
              <div className="flex gap-2">
                <Select
                  aria-label={t('pengguna.peranAria')}
                  value={peranDetail}
                  onChange={(val) => setPeranDetail(val as 'admin' | 'user')}
                  options={[
                    { value: 'user', label: t('pengguna.opsiBiasa') },
                    { value: 'admin', label: t('pengguna.opsiAdmin') },
                  ]}
                  className="flex-1"
                />
                <Button
                  variant="secondary"
                  disabled={aksiTerkunci}
                  isLoading={menyimpanPeran}
                  onClick={handleSimpanPeran}
                >
                  {t('pengguna.simpanPeran')}
                </Button>
              </div>
              <p className="mt-1.5 text-label text-text-muted">{t('pengguna.petunjukUbahPeran')}</p>
            </div>

            <div className="pt-3 border-t border-border">
              <div className="flex items-center gap-1.5 text-text-muted text-label font-medium uppercase tracking-wider mb-2">
                <Pencil className="w-3.5 h-3.5 text-accent-text" />
                <span>{t('pengguna.ubahNamaTampilan')}</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  aria-label={t('pengguna.namaTampilanBaru')}
                  aria-required={true}
                  placeholder={t('pengguna.namaTampilanBaru')}
                  value={renameName}
                  onChange={(e) => {
                    setRenameName(e.target.value);
                    if (galatKelolaNama) setGalatKelolaNama(null);
                  }}
                  aria-invalid={galatKelolaNama ? true : undefined}
                  aria-describedby={galatKelolaNama ? 'kelola-nama-galat' : undefined}
                  // B-1708-A4 (ronde 1 Neon): input Kelola Pengguna ikut
                  // pola lantai formulir seperti 3 input Tambah Pengguna.
                  className="flex-1 px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
                />
                <Button
                  variant="secondary"
                  disabled={aksiTerkunci}
                  isLoading={menyimpanNama}
                  onClick={handleSimpanNama}
                >
                  {t('pengguna.simpanNama')}
                </Button>
              </div>
              {galatKelolaNama && (
                <GalatField id="kelola-nama-galat" className="text-label text-status-error mt-1.5">
                  {teksGalat(galatKelolaNama)}
                </GalatField>
              )}
            </div>

            <div className="pt-3 border-t border-border">
              <span className="block text-label font-medium uppercase tracking-wider text-text-muted mb-2">{t('pengguna.setelUlangPaksaLabel')}</span>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <input
                    type={showResetPassword ? 'text' : 'password'}
                    aria-label={t('pengguna.kataSandiSementara')}
                    aria-required={true}
                    autoComplete="new-password"
                    placeholder={t('pengguna.sandiBaruPlaceholder')}
                    value={resetPw?.userId === detailUserId ? resetPw.temp : ''}
                    onChange={(e) => {
                      setResetPw({ userId: detailUserId as string, temp: e.target.value });
                      if (galatKelolaSandi) setGalatKelolaSandi(null);
                    }}
                    aria-invalid={galatKelolaSandi ? true : undefined}
                    aria-describedby={galatKelolaSandi ? 'kelola-sandi-galat' : undefined}
                    // B-1708-A4 (ronde 1 Neon): lantai formulir — tanpa
                    // ini input hanya 39,3px/34px dan tombol mata
                    // melenceng 2,35px dari sumbu tengah input.
                    // Ronde 1 Neon PR #83: pr-14 ponsel agar hitbox tombol
                    // mata (44px + right-2 = 52px) tidak menimpa area
                    // teks; desktop tetap pr-10 (28px + right-2 = 36px).
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] pr-14 sm:pr-10 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPassword(!showResetPassword)}
                    aria-pressed={showResetPassword}
                    // B-1864: samakan ke pola keluarga B-1833 (44px ponsel /
                    // 28px desktop); right-2 + p-1.5 dipertahankan — area
                    // sentuh membesar, ikon 16px tetap terpusat.
                    // Ronde 1 Neon PR #83: cursor-pointer + aria-hidden
                    // pada ikon, samakan dengan tombol mata Tambah Pengguna.
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-white p-1.5 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 inline-flex items-center justify-center cursor-pointer"
                    aria-label={showResetPassword ? t('pengguna.sembunyikanKataSandi') : t('pengguna.lihatKataSandi')}
                  >
                    {showResetPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                  </button>
                </div>
                <Button variant="secondary" disabled={aksiTerkunci || meresetSandi} isLoading={meresetSandi} onClick={() => { const u = users.find((x) => x.id === detailUserId); if (u) void handleForceReset(u); }} icon={<KeyRound className="w-3.5 h-3.5" />}>
                  {t('pengguna.setelUlang')}
                </Button>
              </div>
              {galatKelolaSandi && (
                <GalatField id="kelola-sandi-galat" className="text-label text-status-error mt-1.5">
                  {teksGalat(galatKelolaSandi)}
                </GalatField>
              )}
              <p className="mt-1.5 text-label text-text-muted">{t('pengguna.petunjukSetelUlang')}</p>
            </div>

            <div className="pt-3 border-t border-border flex items-center justify-between">
              <span className="text-text-secondary">{t('pengguna.cabutSeluruhSesi')}</span>
              <Button variant="secondary" disabled={aksiTerkunci || mencabutSesi} isLoading={mencabutSesi} onClick={() => { const u = users.find((x) => x.id === detailUserId); if (u) void handleRevokeSessions(u); }} icon={<LogOut className="w-3.5 h-3.5" />}>
                {t('pengguna.cabutSesi')}
              </Button>
            </div>
          </div>
        )}
      </Drawer>
  );
};
