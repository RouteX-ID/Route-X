import React from 'react';
import type { User } from '../../types';
import { Card } from '../common/Card';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Trash2, UserCheck, Shield, LockOpen } from 'lucide-react';
import { labelPeran, labelStatusPengguna } from '../../lib/labelStatus';
import {
  DataTableShell,
  kelasSelKepala,
  kelasSelKepalaKanan,
  kelasSelIsi,
} from '../common/DataTableShell';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

// B-1904 R7 Users tahap 1: tabel desktop + daftar kartu mobile
// diekstrak utuh dari pages/Users.tsx (JSX pindah apa adanya).
// Handler dan state tetap di induk; komponen ini hanya tampilan.
// Handler per baris dikelompokkan satu objek `aksi` agar tanda
// tangan props tidak meledak. i18n: anak memanggil useBahasa()
// sendiri (pola komponen providers yang sudah terpisah).
interface AksiTabelPengguna {
  openDetail: (id: string) => Promise<void>;
  handleUnlock: (u: User) => Promise<void>;
  handleStatus: (u: User, status: 'active' | 'disabled' | 'locked') => Promise<void>;
  handleDelete: (u: User) => Promise<void>;
}

export interface TabelPenggunaProps {
  users: User[];
  sekarang: number;
  aksiTerkunci: boolean;
  membukaKunciId: string | null;
  mengubahStatusId: string | null;
  menghapusPenggunaId: string | null;
  aksi: AksiTabelPengguna;
}

export const TabelPengguna: React.FC<TabelPenggunaProps> = ({
  users,
  sekarang,
  aksiTerkunci,
  membukaKunciId,
  mengubahStatusId,
  menghapusPenggunaId,
  aksi,
}) => {
  const { t } = useBahasa();
  const { openDetail, handleUnlock, handleStatus, handleDelete } = aksi;

  // Peran ditampilkan dari data backend (B-102): is_admin adalah sumbernya,
  // roles adalah cadangannya. Sebelumnya badge "Admin" ditulis mati untuk
  // semua baris.
  const adalahAdmin = (u: User) => u.is_admin ?? (u.roles?.includes('Admin') ?? false);

  // sedangTerkunci: akun terkunci admin (status locked) ATAU terkunci
  // sementara oleh mekanisme brute force (locked_until masih di masa
  // depan walau status active). Hanya akun seperti ini yang menampilkan
  // tombol Buka Kunci (audit3 B-076).
  const sedangTerkunci = (u: User) =>
    u.status === 'locked' || (!!u.locked_until && new Date(u.locked_until).getTime() > sekarang);

  const statusVariant = (s: string) => (s === 'active' ? 'success' : s === 'locked' ? 'error' : 'neutral');

  return (
        <>
        {/* Tabel akun — hanya tampil dari sm ke atas; di bawah itu
            daftar kartu mobile di bawah mengambil alih (Fase 3 P5).
            B-1856 (keputusan Arpay 9 Des 2026): tabel kini dibungkus
            panel samar standar daftar baris — membalik penyimpangan
            sadar W3-24 (dulu tabel berdiri di latar halaman tanpa
            pembungkus dan kepala tabel tanpa latar). Kartu mobile
            tidak diubah. */}
        <div className="hidden sm:block bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
          <DataTableShell>
              <thead>
                <tr className="border-b border-border">
                  <th className={kelasSelKepala}>{t('pengguna.kolomPengguna')}</th>
                  <th className={`${kelasSelKepala} hidden sm:table-cell`}>{t('pengguna.kolomPeran')}</th>
                  <th className={kelasSelKepala}>{t('pengguna.kolomStatus')}</th>
                  <th className={`${kelasSelKepala} hidden md:table-cell`}>{t('pengguna.kolomKeterangan')}</th>
                  <th className={kelasSelKepalaKanan}>{t('pengguna.kolomAksi')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-bg-surface-2/40 transition-colors">
                    {/* Avatar + Nama + Email */}
                    <td className={kelasSelIsi}>
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-accent/15 border border-accent/20 flex items-center justify-center flex-shrink-0">
                          <span className="text-xs font-bold text-accent-text">
                            {(u.display_name || u.email).charAt(0).toUpperCase()}
                          </span>
                        </div>
                        <div className="min-w-0 max-w-20 sm:max-w-none">
                          {/* B-1063: title nilai penuh pada nama & email
                              terpotong (pola B-890/B-963); email PENUH
                              juga tampil di drawer Kelola Pengguna. */}
                          <p className="font-semibold text-text-primary truncate" title={u.display_name || undefined}>{u.display_name}</p>
                          <p className="text-label text-text-muted font-mono truncate" title={u.email}>{u.email}</p>
                        </div>
                      </div>
                    </td>
                    {/* Role */}
                    <td className={`${kelasSelIsi} hidden sm:table-cell`}>
                      {adalahAdmin(u) ? (
                        <Badge variant="lime" className="text-label font-mono px-2 py-0.5 flex items-center gap-1 w-fit">
                          <Shield className="w-3 h-3" /> {t('pengguna.admin')}
                        </Badge>
                      ) : (
                        <Badge variant="neutral" className="text-label font-mono px-2 py-0.5 flex items-center gap-1 w-fit">
                          <Shield className="w-3 h-3" /> {labelPeran('User')}
                        </Badge>
                      )}
                    </td>
                    {/* Status */}
                    <td className={kelasSelIsi}>
                      <Badge variant={statusVariant(u.status)}>{labelStatusPengguna(u.status)}</Badge>
                    </td>
                    {/* Keterangan */}
                    <td className={`${kelasSelIsi} hidden md:table-cell`}>
                      {u.must_change_password ? (
                        <span className="text-label text-amber-300">{t('pengguna.wajibGantiSandi')}</span>
                      ) : sedangTerkunci(u) && u.status !== 'locked' ? (
                        <span className="text-label text-amber-300">{t('pengguna.terkunciSementara')}</span>
                      ) : (
                        <span className="text-label text-text-muted">—</span>
                      )}
                    </td>
                    {/* Aksi */}
                    <td className={kelasSelIsi}>
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void openDetail(u.id)}
                          disabled={aksiTerkunci}
                          icon={<UserCheck className="w-3.5 h-3.5" />}
                          className="text-xs"
                        >
                          {t('pengguna.kelola')}
                        </Button>
                        {sedangTerkunci(u) && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleUnlock(u)}
                            disabled={aksiTerkunci}
                            isLoading={membukaKunciId === u.id}
                            icon={<LockOpen className="w-3.5 h-3.5" />}
                            className="text-xs"
                          >
                            {t('pengguna.bukaKunci')}
                          </Button>
                        )}
                        {/* FE-27: "Aktifkan" hanya untuk disabled. Akun
                            locked tidak menampilkannya — SetStatus tidak
                            membersihkan locked_until, jadi mengaktifkan
                            akun terkunci adalah aksi semu; jalurnya
                            "Buka Kunci" di atas. */}
                        {u.status === 'active' ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleStatus(u, 'disabled')}
                            disabled={aksiTerkunci}
                            isLoading={mengubahStatusId === u.id}
                            className="text-xs hidden sm:inline-flex"
                          >
                            {t('pengguna.nonaktifkan')}
                          </Button>
                        ) : u.status === 'disabled' ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleStatus(u, 'active')}
                            disabled={aksiTerkunci}
                            isLoading={mengubahStatusId === u.id}
                            className="text-xs hidden sm:inline-flex"
                          >
                            {t('pengguna.aktifkan')}
                          </Button>
                        ) : null}
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleDelete(u)}
                          disabled={aksiTerkunci}
                          isLoading={menghapusPenggunaId === u.id}
                          icon={<Trash2 className="w-3.5 h-3.5 text-status-error/80" aria-hidden="true" />}
                          className="text-xs text-status-error/80 border-status-error/20 hover:bg-status-error/10 hover:text-status-error min-w-[44px] sm:min-w-0"
                          title={t('pengguna.hapusPengguna')}
                          aria-label={t('pengguna.hapusPenggunaAria', { email: u.email })}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
          </DataTableShell>
        </div>
        {/* Daftar kartu mobile (<sm): email utuh dan seluruh aksi tersedia —
            tabel memotong keduanya di viewport kecil (Fase 3 P5). */}
        <div className="sm:hidden space-y-3">
          {users.map((u) => (
            <Card key={u.id} bodyClassName="p-3 sm:p-5 space-y-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-accent/15 border border-accent/20 flex items-center justify-center flex-shrink-0">
                  <span className="text-xs font-bold text-accent-text">
                    {(u.display_name || u.email).charAt(0).toUpperCase()}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-text-primary text-sm truncate" title={u.display_name || undefined}>{u.display_name}</p>
                  <p className="text-label text-text-muted font-mono break-all">{u.email}</p>
                </div>
                <Badge variant={statusVariant(u.status)}>{labelStatusPengguna(u.status)}</Badge>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {adalahAdmin(u) ? (
                  <Badge variant="lime" className="text-label font-mono px-2 py-0.5 flex items-center gap-1 w-fit">
                    <Shield className="w-3 h-3" /> {t('pengguna.admin')}
                  </Badge>
                ) : (
                  <Badge variant="neutral" className="text-label font-mono px-2 py-0.5 flex items-center gap-1 w-fit">
                    <Shield className="w-3 h-3" /> {labelPeran('User')}
                  </Badge>
                )}
                {u.must_change_password && (
                  <span className="text-label text-amber-300">{t('pengguna.wajibGantiSandi')}</span>
                )}
                {sedangTerkunci(u) && u.status !== 'locked' && (
                  <span className="text-label text-amber-300">{t('pengguna.terkunciSementara')}</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void openDetail(u.id)}
                  disabled={aksiTerkunci}
                  icon={<UserCheck className="w-3.5 h-3.5" />}
                  className="text-xs flex-1 min-h-[44px]"
                >
                  {t('pengguna.kelola')}
                </Button>
                {sedangTerkunci(u) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleUnlock(u)}
                    disabled={aksiTerkunci}
                    isLoading={membukaKunciId === u.id}
                    icon={<LockOpen className="w-3.5 h-3.5" />}
                    className="text-xs flex-1 min-h-[44px]"
                  >
                    {t('pengguna.bukaKunci')}
                  </Button>
                )}
                {u.status === 'active' ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleStatus(u, 'disabled')}
                    disabled={aksiTerkunci}
                    isLoading={mengubahStatusId === u.id}
                    className="text-xs flex-1 min-h-[44px]"
                  >
                    {t('pengguna.nonaktifkan')}
                  </Button>
                ) : u.status === 'disabled' ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleStatus(u, 'active')}
                    disabled={aksiTerkunci}
                    isLoading={mengubahStatusId === u.id}
                    className="text-xs flex-1 min-h-[44px]"
                  >
                    {t('pengguna.aktifkan')}
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleDelete(u)}
                  disabled={aksiTerkunci}
                  isLoading={menghapusPenggunaId === u.id}
                  icon={<Trash2 className="w-3.5 h-3.5 text-status-error/80" aria-hidden="true" />}
                  className="text-xs text-status-error/80 border-status-error/20 hover:bg-status-error/10 hover:text-status-error min-h-[44px] min-w-[44px] sm:min-w-0"
                  title={t('pengguna.hapusPengguna')}
                  aria-label={t('pengguna.hapusPenggunaAria', { email: u.email })}
                />
              </div>
            </Card>
          ))}
        </div>
        </>
  );
};
