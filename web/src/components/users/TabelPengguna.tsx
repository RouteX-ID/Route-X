import React from 'react';
import type { User } from '../../types';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { LockOpen } from 'lucide-react';
import { labelPeran, labelStatusPengguna } from '../../lib/labelStatus';
import {
  DataTableShell,
  kelasSelIsiPadat,
  kelasSelKepalaPadat,
  kelasSelKepalaPadatKanan,
} from '../common/DataTableShell';
import { kelasPanelDaftar } from '../common/kelasDaftar';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { adalahAdmin, sedangTerkunci, varianStatusPengguna } from './keadaanPengguna';

// B-1904 R7 Users tahap 1: tabel desktop + daftar ponsel; handler dan
// state tetap di induk, komponen ini hanya tampilan.
// Tahap 5 refaktor UI/UX: baris padat satu baris teks (dulu avatar +
// dua tumpuk teks + empat tombol per akun). Ubah status dan hapus
// tinggal di drawer Kelola; Buka Kunci tetap di baris karena hanya
// tampil pada akun yang sedang terkunci.
interface AksiTabelPengguna {
  openDetail: (id: string) => Promise<void>;
  handleUnlock: (u: User) => Promise<void>;
}

export interface TabelPenggunaProps {
  users: User[];
  sekarang: number;
  aksiTerkunci: boolean;
  membukaKunciId: string | null;
  aksi: AksiTabelPengguna;
}

export const TabelPengguna: React.FC<TabelPenggunaProps> = ({
  users,
  sekarang,
  aksiTerkunci,
  membukaKunciId,
  aksi,
}) => {
  const { t } = useBahasa();
  const { openDetail, handleUnlock } = aksi;

  const teksPeran = (u: User) => (adalahAdmin(u) ? t('pengguna.admin') : labelPeran('User'));

  const keterangan = (u: User) =>
    u.must_change_password ? (
      <span className="text-label text-amber-300">{t('pengguna.wajibGantiSandi')}</span>
    ) : sedangTerkunci(u, sekarang) && u.status !== 'locked' ? (
      <span className="text-label text-amber-300">{t('pengguna.terkunciSementara')}</span>
    ) : null;

  const tombolBaris = (u: User, kelas?: string) => (
    <>
      {sedangTerkunci(u, sekarang) && (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void handleUnlock(u)}
          disabled={aksiTerkunci}
          isLoading={membukaKunciId === u.id}
          icon={<LockOpen className="w-3.5 h-3.5" />}
          className={kelas}
        >
          {t('pengguna.bukaKunci')}
        </Button>
      )}
      <Button variant="secondary" size="sm" onClick={() => void openDetail(u.id)} disabled={aksiTerkunci} className={kelas}>
        {t('pengguna.kelola')}
      </Button>
    </>
  );

  return (
    <>
      {/* B-1856 (keputusan Arpay 9 Des 2026): tabel dibungkus panel
          samar standar; di bawah sm daftar ponsel mengambil alih. */}
      <div className="hidden sm:block bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
        <DataTableShell testId="tabel-pengguna">
          <thead>
            <tr className="border-b border-border/60">
              <th scope="col" className={kelasSelKepalaPadat}>{t('pengguna.kolomPengguna')}</th>
              <th scope="col" className={kelasSelKepalaPadat}>{t('pengguna.labelEmailPolos')}</th>
              <th scope="col" className={kelasSelKepalaPadat}>{t('pengguna.kolomPeran')}</th>
              <th scope="col" className={kelasSelKepalaPadat}>{t('pengguna.kolomStatus')}</th>
              <th scope="col" className={`${kelasSelKepalaPadat} hidden lg:table-cell`}>{t('pengguna.kolomKeterangan')}</th>
              <th scope="col" className={kelasSelKepalaPadatKanan}>{t('pengguna.kolomAksi')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-bg-surface-2/50 transition-colors">
                {/* B-1063: title nilai penuh pada nama & email terpotong;
                    keduanya juga tampil penuh di drawer Kelola. */}
                <td className={`${kelasSelIsiPadat} max-w-[180px]`}>
                  <span className="block truncate font-medium text-text-primary" title={u.display_name || undefined}>
                    {u.display_name || '—'}
                  </span>
                </td>
                <td className={`${kelasSelIsiPadat} max-w-[240px]`}>
                  <span className="block truncate font-mono text-text-secondary" title={u.email}>{u.email}</span>
                </td>
                <td className={`${kelasSelIsiPadat} whitespace-nowrap ${adalahAdmin(u) ? 'text-text-primary' : 'text-text-muted'}`}>
                  {teksPeran(u)}
                </td>
                <td className={kelasSelIsiPadat}>
                  <Badge variant={varianStatusPengguna(u.status)}>{labelStatusPengguna(u.status)}</Badge>
                </td>
                <td className={`${kelasSelIsiPadat} whitespace-nowrap hidden lg:table-cell`}>
                  {keterangan(u) ?? <span className="text-label text-text-muted">—</span>}
                </td>
                <td className={`${kelasSelIsiPadat} sm:pointer-fine:py-1`}>
                  <div className="flex items-center justify-end gap-2">{tombolBaris(u, 'whitespace-nowrap')}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </DataTableShell>
      </div>

      {/* Daftar ponsel (<sm): satu panel berpemisah garis, email utuh. */}
      <ul className={`sm:hidden ${kelasPanelDaftar}`} data-testid="daftar-pengguna-ponsel">
        {users.map((u) => (
          <li key={u.id} className="p-3 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-text-primary break-words">{u.display_name || '—'}</p>
                <p className="mt-0.5 text-label text-text-muted font-mono break-all">{u.email}</p>
              </div>
              <Badge variant={varianStatusPengguna(u.status)} className="shrink-0">{labelStatusPengguna(u.status)}</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-label text-text-secondary">
              <span>{teksPeran(u)}</span>
              {keterangan(u)}
            </div>
            <div className="flex items-center gap-2">{tombolBaris(u, 'flex-1')}</div>
          </li>
        ))}
      </ul>
    </>
  );
};
