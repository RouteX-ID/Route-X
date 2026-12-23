import React from 'react';
import type { User } from '../../types';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Drawer } from '../common/Drawer';
import { KeyRound, LockOpen, LogOut, Eye, EyeOff, Trash2 } from 'lucide-react';
import { Select } from '../common/Select';
import { GalatField } from '../common/GalatField';
import { getErrorMessage } from '../../utils/error';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { labelStatusPengguna } from '../../lib/labelStatus';
import type { GalatTampil } from './galat';
import { sedangTerkunci, varianStatusPengguna } from './keadaanPengguna';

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
  // Tahap 5 refaktor UI/UX: ubah status dan hapus pindah dari baris
  // tabel ke drawer ini; handler, konfirmasi, dan kuncinya tidak berubah.
  sekarang: number;
  membukaKunciId: string | null;
  handleUnlock: (u: User) => Promise<void>;
  mengubahStatusId: string | null;
  handleStatus: (u: User, status: 'active' | 'disabled' | 'locked') => Promise<void>;
  menghapusPenggunaId: string | null;
  handleDelete: (u: User) => Promise<void>;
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
  sekarang,
  membukaKunciId,
  handleUnlock,
  mengubahStatusId,
  handleStatus,
  menghapusPenggunaId,
  handleDelete,
  teksGalat,
}) => {
  const { t } = useBahasa();
  const pengguna = users.find((x) => x.id === detailUserId) ?? null;
  const judulSeksi = 'block text-label font-medium uppercase tracking-wider text-text-muted';

  return (
      <Drawer
        isOpen={detailUserId !== null}
        onClose={() => void mintaTutupDetail(tutupDetail)}
        title={t('pengguna.kelolaJudul')}
        subtitle={pengguna?.display_name || undefined}
        lebar="lebar"
        footer={
          <>
            <Button variant="ghost" onClick={() => void mintaTutupDetail(tutupDetail)}>
              {t('umum.tutup')}
            </Button>
            {pengguna && (
              <Button
                variant="danger"
                onClick={() => void handleDelete(pengguna)}
                disabled={aksiTerkunci}
                isLoading={menghapusPenggunaId === pengguna.id}
                icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                className="ml-auto"
                aria-label={t('pengguna.hapusPenggunaAria', { email: pengguna.email })}
              >
                {t('pengguna.hapusPengguna')}
              </Button>
            )}
          </>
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
            {/* B-1063: email PENUH di drawer — di tabel desktop email
                bisa terpotong. */}
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5">
              <dt className="text-text-muted">{t('pengguna.labelEmailPolos')}</dt>
              <dd className="font-mono text-text-primary break-all">{pengguna?.email ?? '—'}</dd>
              <dt className="text-text-muted">{t('pengguna.tingkatAkses')}</dt>
              <dd className="text-text-primary">
                {detail.roles.includes('Admin') ? t('pengguna.administratorPenuh') : t('pengguna.penggunaBiasa')}
              </dd>
            </dl>

            {pengguna && (
              <div className="pt-4 border-t border-border/60 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className={judulSeksi}>{t('pengguna.statusAkun')}</span>
                  <Badge variant={varianStatusPengguna(pengguna.status)}>{labelStatusPengguna(pengguna.status)}</Badge>
                  {sedangTerkunci(pengguna, sekarang) && (
                    <span className="text-label text-amber-300">{t('pengguna.terkunciSementara')}</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {sedangTerkunci(pengguna, sekarang) && (
                    <Button
                      variant="secondary"
                      disabled={aksiTerkunci}
                      isLoading={membukaKunciId === pengguna.id}
                      onClick={() => void handleUnlock(pengguna)}
                      icon={<LockOpen className="w-3.5 h-3.5" />}
                    >
                      {t('pengguna.bukaKunci')}
                    </Button>
                  )}
                  {/* FE-27: "Aktifkan" hanya untuk disabled. Akun
                      locked tidak menampilkannya — SetStatus tidak
                      membersihkan locked_until, jadi mengaktifkan
                      akun terkunci adalah aksi semu; jalurnya
                      "Buka Kunci" di samping. */}
                  {pengguna.status === 'active' ? (
                    <Button
                      variant="secondary"
                      disabled={aksiTerkunci}
                      isLoading={mengubahStatusId === pengguna.id}
                      onClick={() => void handleStatus(pengguna, 'disabled')}
                    >
                      {t('pengguna.nonaktifkan')}
                    </Button>
                  ) : pengguna.status === 'disabled' ? (
                    <Button
                      variant="secondary"
                      disabled={aksiTerkunci}
                      isLoading={mengubahStatusId === pengguna.id}
                      onClick={() => void handleStatus(pengguna, 'active')}
                    >
                      {t('pengguna.aktifkan')}
                    </Button>
                  ) : null}
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-border/60">
              <span className="block text-label font-medium uppercase tracking-wider text-text-muted mb-2">{t('pengguna.ubahPeran')}</span>
              {/* Ponsel: opsi peran terlalu panjang untuk sebaris dengan
                  tombolnya — ditumpuk agar tombol tidak keluar drawer. */}
              <div className="flex flex-col sm:flex-row gap-2">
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

            <div className="pt-4 border-t border-border/60">
              <span className="block text-label font-medium uppercase tracking-wider text-text-muted mb-2">{t('pengguna.ubahNamaTampilan')}</span>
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
                  className="flex-1 min-w-0 px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
                />
                <Button
                  variant="secondary"
                  disabled={aksiTerkunci}
                  isLoading={menyimpanNama}
                  onClick={handleSimpanNama}
                  className="shrink-0 whitespace-nowrap"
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

            <div className="pt-4 border-t border-border/60">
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
                <Button variant="secondary" disabled={aksiTerkunci || meresetSandi} isLoading={meresetSandi} onClick={() => { if (pengguna) void handleForceReset(pengguna); }} icon={<KeyRound className="w-3.5 h-3.5" />}>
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

            <div className="pt-4 border-t border-border/60 flex items-center justify-between gap-3">
              <span className="text-text-secondary">{t('pengguna.cabutSeluruhSesi')}</span>
              <Button variant="secondary" disabled={aksiTerkunci || mencabutSesi} isLoading={mencabutSesi} onClick={() => { if (pengguna) void handleRevokeSessions(pengguna); }} icon={<LogOut className="w-3.5 h-3.5" />}>
                {t('pengguna.cabutSesi')}
              </Button>
            </div>
          </div>
        )}
      </Drawer>
  );
};
