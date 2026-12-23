import React from 'react';
import { Button } from '../common/Button';
import { Drawer } from '../common/Drawer';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { APIKey } from '../../types';

// B-1904 R7 Client tahap 1: modal ubah klien diekstrak dari
// pages/Client.tsx — JSX + helper formulir utuh, state dan handler
// tetap milik induk lewat props eksplisit.

// Keadaan formulir ubah: semua angka sebagai string ('' = kosong).
export interface FormUbah {
  nama: string;
  rps: string;
  rpm: string;
  tpm: string;
  reqHarian: string;
  reqBulanan: string;
  tokenHarian: string;
  tokenBulanan: string;
  ip: string;
  kedaluwarsa: string;
}

export const formUbahDariKunci = (k: APIKey): FormUbah => ({
  nama: k.name,
  rps: k.rate_limit_rps ? String(k.rate_limit_rps) : '',
  rpm: k.rate_limit_rpm ? String(k.rate_limit_rpm) : '',
  tpm: k.rate_limit_tpm ? String(k.rate_limit_tpm) : '',
  reqHarian: k.daily_request_limit ? String(k.daily_request_limit) : '',
  reqBulanan: k.monthly_request_limit ? String(k.monthly_request_limit) : '',
  tokenHarian: k.daily_token_limit ? String(k.daily_token_limit) : '',
  tokenBulanan: k.monthly_token_limit ? String(k.monthly_token_limit) : '',
  ip: (k.ip_allowlist || []).join('\n'),
  // B-1652: expires_at dari backend adalah RFC3339 UTC, sedangkan dua
  // input kedaluwarsa bekerja dalam zona waktu LOKAL perangkat (sesuai
  // teks petunjuknya) — semai dengan mengonversi ke tanggal + jam
  // lokal, BUKAN memotong string UTC (selisihnya sejauh offset zona).
  kedaluwarsa: semaiKedaluwarsaLokal(k.expires_at),
});

// Konversi RFC3339 (UTC) -> "TTTT-BB-HHTJJ:MM" waktu lokal perangkat
// untuk menyemai form Ubah; string kosong bila tak ada kedaluwarsa.
const semaiKedaluwarsaLokal = (iso?: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export interface ModalUbahKlienProps {
  kunciUbah: APIKey | null;
  formUbah: FormUbah | null;
  menyimpanUbah: boolean;
  mintaTutupUbah: (tutup: () => void) => Promise<void>;
  tutupUbah: () => void;
  handleSimpanUbah: () => Promise<void>;
  ubahField: (field: keyof FormUbah, nilai: string) => void;
  tglKedaluwarsa: string | undefined;
  jamKedaluwarsa: string | undefined;
  setTglKedaluwarsa: (v: string) => void;
  setJamKedaluwarsa: (v: string) => void;
  idPetunjukKedaluwarsa: string;
}

export const ModalUbahKlien: React.FC<ModalUbahKlienProps> = ({
  kunciUbah,
  formUbah,
  menyimpanUbah,
  mintaTutupUbah,
  tutupUbah,
  handleSimpanUbah,
  ubahField,
  tglKedaluwarsa,
  jamKedaluwarsa,
  setTglKedaluwarsa,
  setJamKedaluwarsa,
  idPetunjukKedaluwarsa,
}) => {
  const { t } = useBahasa();
  // Drawer ubah klien (B-1640; tahap 4: semua rincian kunci di drawer): PUT tri-state hanya field berubah.
  // Cakupan TIDAK di sini — diatur lewat APIKeyScopeDrawer.
  return (
    <Drawer
      isOpen={kunciUbah !== null && formUbah !== null}
      onClose={() => void mintaTutupUbah(tutupUbah)}
      title={kunciUbah ? t('client.ubahKlienJudul', { nama: kunciUbah.name }) : t('client.ubahKlien')}
      lebar="lebar"
      footer={
        // Rata kanan (B-1644): aksi utama paling kanan, sekunder di
        // kirinya — konvensi dialog Material/Apple; dibungkus di
        // komponen ini agar komponen Drawer bersama tidak berubah.
        <div className="flex w-full flex-wrap items-center justify-end gap-3">
          <Button variant="ghost" onClick={() => void mintaTutupUbah(tutupUbah)} disabled={menyimpanUbah}>
            {t('umum.batal')}
          </Button>
          <Button
            variant="primary"
            onClick={() => void handleSimpanUbah()}
            disabled={menyimpanUbah}
          >
            {menyimpanUbah ? t('client.menyimpan') : t('client.simpanPerubahan')}
          </Button>
        </div>
      }
    >
      {kunciUbah && formUbah && (
        <div className="space-y-4">
          <label className="block space-y-1">
            <span className="text-xs text-text-muted">{t('client.namaKlien')}</span>
            <input
              type="text"
              value={formUbah.nama}
              onChange={(e) => ubahField('nama', e.target.value)}
              autoComplete="off"
              className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:pointer-fine:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
            />
          </label>

          <p className="text-xs text-text-secondary">
            {t('client.cakupanAksesTetap')}
            <strong>
              {(kunciUbah.scopes || []).map((s) => (s === 'inference' ? t('client.inferensi') : s)).join(', ') || '—'}
            </strong>
            {t('client.cakupanTidakDapatDiubah')}
            <strong>{t('client.cakupanYangDiizinkan')}</strong>
            {t('client.cakupanTidakDapatDiubah2')}
          </p>

          {/* Konsolidasi Client (6 Des 2026): fieldset Cakupan
              Model + Cakupan Penyedia DIHAPUS dari modal ini —
              APIKeyScopeDrawer adalah pemilih cakupan kanonik
              tunggal; duplikasi logika scope tidak dipertahankan
              dua kali. */}

          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-text-muted uppercase tracking-wider">
              {t('client.batasLajuKuota')}
            </legend>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(
                [
                  ['rps', t('client.batasRps')],
                  ['rpm', t('client.batasRpm')],
                  ['tpm', t('client.batasTpm')],
                  ['reqHarian', t('client.permintaanPerHari')],
                  ['reqBulanan', t('client.permintaanPerBulan')],
                  ['tokenHarian', t('client.tokenPerHari')],
                  ['tokenBulanan', t('client.tokenPerBulan')],
                ] as [keyof FormUbah, string][]
              ).map(([field, label]) => (
                <label key={field} className="block space-y-1">
                  <span className="text-xs text-text-muted">{label}</span>
                  {/* B-1846: tujuh batas ubah memakai type="text" +
                      inputMode="numeric" (pola B-1843/PR #75) —
                      InputBilangan tidak cocok karena kosong adalah
                      nilai sah ("hapus batas"). Dulu input angka
                      native: peramban membersihkan ketikan
                      "e"/"1.5"/"12e3" menjadi '' sehingga validasi
                      submit melihat kolom kosong, bukan ketikan
                      operator. */}
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formUbah[field]}
                    onChange={(e) => ubahField(field, e.target.value)}
                    placeholder={t('client.tanpaBatas')}
                    className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:pointer-fine:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                  />
                </label>
              ))}
            </div>
            <p className="text-label text-text-muted">
              {t('client.kosongkanIsianHapusBatas')}
            </p>
          </fieldset>

          <label className="block space-y-1">
            <span className="text-xs text-text-muted">
              {t('client.daftarIpDiizinkan')}
            </span>
            <textarea
              value={formUbah.ip}
              onChange={(e) => ubahField('ip', e.target.value)}
              rows={3}
              autoComplete="off"
              className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono"
            />
          </label>

          {/* B-1649: dua input aplikasi (tanggal + jam) menggantikan
              pemilih datetime native bawaan browser. B-1654(c):
              dikelompokkan fieldset + legend seperti seksi Scope dan
              Batas Laju; petunjuk terhubung aria-describedby. */}
          <fieldset className="space-y-2 min-w-0">
            <legend className="text-xs font-semibold text-text-muted uppercase tracking-wider">
              {t('client.kedaluwarsa')}
            </legend>
            {/* B-1792 (ronde 2 PR #61): fieldset tanpa min-w-0
                memaksa lebar min-content — input Jam meluber 17px
                di ponsel. Grid minmax(0,1fr) menjaga kedua input
                di dalam lebar bersih dialog. */}
            <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                aria-label={t('client.tanggalKedaluwarsaAria')}
                aria-describedby={idPetunjukKedaluwarsa}
                placeholder={t('client.formatTanggalPlaceholder')}
                value={tglKedaluwarsa ?? ''}
                onChange={(e) => setTglKedaluwarsa(e.target.value)}
                className="flex-1 min-w-0 bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:pointer-fine:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono"
              />
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                aria-label={t('client.jamKedaluwarsaAria')}
                aria-describedby={idPetunjukKedaluwarsa}
                placeholder={t('client.formatJamPlaceholder')}
                value={jamKedaluwarsa ?? ''}
                onChange={(e) => setJamKedaluwarsa(e.target.value)}
                className="w-24 bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:pointer-fine:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono"
              />
            </div>
            <p id={idPetunjukKedaluwarsa} className="text-label text-text-muted">
              {t('client.petunjukKedaluwarsa')}
            </p>
          </fieldset>
        </div>
      )}
    </Drawer>
  );
};
