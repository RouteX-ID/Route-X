import React, { useState, useEffect, useRef } from 'react';
import { api, ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { kodeGalatPassword, kunciGalatPassword } from '../utils/password';
import { Button } from '../components/common/Button';
import { RouteXLogo } from '../components/common/RouteXLogo';
import { AlertCircle, CheckCircle2, Circle, Eye, EyeOff } from 'lucide-react';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';
import { getErrorMessage } from '../utils/error';

// Resep visual yang sama persis dengan Login (audit W4 A10): kedua layar
// adalah pasangan satu alur pra-konsol dan harus terasa satu produk.
const KELAS_KARTU =
  'rounded-xl bg-bg-surface-1/40 border border-border/60 shadow-lg p-3 sm:p-5 flex flex-col';
// Q-05: fokus bingkai tunggal pola P-16 — outline-none polos kalah
// oleh aturan :focus-visible global (outline aksen padat) sehingga
// fokus tampak ganda; focus:outline-none (spesifisitas lebih
// tinggi) membuat outline transparan dan border aksen menjadi
// satu-satunya bingkai, sama seperti input di dalam aplikasi.
const KELAS_INPUT =
  'w-full min-h-[44px] px-3.5 py-2.5 pr-12 bg-bg-surface-1/80 hover:bg-bg-surface-1 border border-border hover:border-border-hover focus:border-accent rounded-xl text-sm text-text-primary placeholder:text-text-muted transition-all duration-150 focus:outline-none';
// Q-01 susulan (wilayah pra-otentikasi): token label KPI terkunci
// P-10, sama seperti label drawer/modal Batch Q-A.
const KELAS_LABEL =
  'block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5';
const KELAS_TOMBOL_MATA =
  'absolute right-1 top-1/2 -translate-y-1/2 text-text-muted hover:text-white p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center transition-colors cursor-pointer rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent';

export const ChangePassword: React.FC = () => {
  const { t } = useBahasa();
  const { refresh, logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<{ kunci: KunciBahasa } | { galat: unknown } | null>(null);
  // B-812: field sasaran galat validasi klien saat ini — 'baru' untuk
  // kebijakan sandi, 'konfirmasi' untuk ketidakcocokan konfirmasi, null
  // untuk galat API/formulir umum (banner role="alert" saja, tanpa
  // menandai field). Field sasaran membawa aria-invalid dan merujuk
  // banner lewat aria-describedby (pola field-error bersama).
  // B-1021: tipe diperluas dengan 'saat-ini' — galat server pada form
  // ini (sandi saat ini salah) dan sandi saat ini kosong kini punya
  // tempat: field Kata Sandi Saat Ini terasosiasi ke banner galat
  // persis seperti dua field saudaranya, bukan lagi satu-satunya
  // field tanpa aria-invalid/aria-describedby.
  const [targetGalat, setTargetGalat] = useState<'saat-ini' | 'baru' | 'konfirmasi' | null>(null);
  const [success, setSuccess] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  // Timer redirect sukses; disimpan agar bisa dibatalkan bila user pergi duluan,
  // supaya tidak ada navigasi paksa setelah unmount.
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
    };
  }, []);

  // Daftar periksa sandi live (A11). Aturannya BUKAN salinan terpisah:
  // panjang dihitung per rune dan kelas dihitung dengan pola yang sama
  // seperti utils/password.ts, sedangkan status "bukan sandi umum"
  // diturunkan dari kodeGalatPassword itu sendiri — sandi umum hanya
  // dinyatakan lolos bila validasi sudah melewati tahap pemeriksaan
  // daftar umum (galatnya bukan galat daftar umum / batas byte) atau
  // tidak ada galat sama sekali.
  // PR-I5: jenis galat dibaca dari kode, bukan substring pesan —
  // pesan validasi kini ikut bahasa aktif.
  const kodeGalatLive = kodeGalatPassword(newPassword);
  const panjangTerpenuhi = [...newPassword].length >= 12;
  const jumlahKelas =
    (/[a-zA-Z]/.test(newPassword) ? 1 : 0) +
    (/[0-9]/.test(newPassword) ? 1 : 0) +
    (/[^a-zA-Z0-9]/.test(newPassword) ? 1 : 0);
  const kelasTerpenuhi = jumlahKelas >= 2;
  const bukanUmumTerpenuhi =
    panjangTerpenuhi &&
    kodeGalatLive !== 'umum' &&
    kodeGalatLive !== 'terlalu-panjang';
  const syaratSandi: { label: string; terpenuhi: boolean }[] = [
    { label: t('kataSandi.syaratPanjang'), terpenuhi: panjangTerpenuhi },
    {
      label: t('kataSandi.syaratKelas'),
      terpenuhi: kelasTerpenuhi,
    },
    { label: t('kataSandi.syaratBukanUmum'), terpenuhi: bukanUmumTerpenuhi },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    // FE-40 (PR-F1, ronde 1 Neon): sesudah sukses, formulir terkunci
    // selama jeda redirect 1500ms — submit ulang akan mengirim sandi
    // saat-ini yang baru saja usang dan memunculkan banner galat di
    // samping banner sukses.
    if (isLoading || success) return;
    setError(null);
    setTargetGalat(null);

    // B-1021: sandi saat ini kosong diperiksa di klien dan diarahkan
    // ke field-nya — dulu lolos ke API dan galat servernya tampil di
    // banner global tanpa pernah dirujuk field penyebabnya.
    if (!currentPassword) {
      setError({ kunci: 'kataSandi.saatIniWajib' });
      setTargetGalat('saat-ini');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError({ kunci: 'kataSandi.konfirmasiTidakCocok' });
      setTargetGalat('konfirmasi');
      return;
    }

    // Kebijakan penuh server (audit3 V-FF-12): dulu halaman ini hanya
    // memeriksa panjang >= 12, sehingga sandi satu kelas (mis. hanya huruf)
    // lolos UI lalu ditolak server. kunciGalatPassword mencerminkan
    // internal/security/password.go persis, termasuk daftar sandi umum;
    // galat disimpan sebagai kunci agar ikut saklar bahasa (Blacksmith
    // ronde 1 PR #170 temuan 3).
    const kunciSandi = kunciGalatPassword(newPassword);
    if (kunciSandi) {
      setError({ kunci: kunciSandi });
      setTargetGalat('baru');
      return;
    }

    setIsLoading(true);
    try {
      await api.auth.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setSuccess(true);
      // FE-40 (issue #49): hash tujuan + refresh() dipasang BERSAMAAN
      // di dalam timer. Versi lama menjalankan await refresh() lebih
      // dulu — refresh membalik must_change_password sehingga App
      // meng-unmount halaman ini sebelum timer 1500ms sempat
      // menavigasi (cleanup unmount ikut menghapus timernya), dan
      // pengguna tertinggal di rute ganti sandi sesudah sandi berhasil
      // diganti. Kini halaman tetap terpasang selama pesan sukses
      // tampil; saat timer menembak, navigasi dan refresh berjalan
      // bersamaan dan unmount sesudahnya tidak membatalkan apa pun.
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = setTimeout(() => {
        redirectTimerRef.current = null;
        window.location.hash = '#/';
        void refresh();
      }, 1500);
    } catch (err: unknown) {
      // B-1435: backend membedakan kode galatnya dengan sengaja —
      // current_password_invalid menyangkut field saat-ini, sedangkan
      // weak_password dan password_unchanged menyangkut field BARU.
      // Dulu semua ApiError ditandai ke field saat-ini (pernyataan
      // B-1021 di bawah), sehingga pengguna yang sandi barunya ditolak
      // diarahkan memperbaiki field yang sudah benar dan field baru
      // tidak pernah ditandai. Petakan dari err.code; kode lain dan
      // galat non-API mempertahankan perilaku B-1021.
      if (
        err instanceof ApiError &&
        (err.code === 'weak_password' || err.code === 'password_unchanged')
      ) {
        setTargetGalat('baru');
      } else {
        // B-1021: penolakan server pada form terautentikasi ini
        // menyangkut kata sandi saat ini (kebijakan sandi baru sudah
        // dicerminkan persis di klien lewat kunciGalatPassword) — arahkan
        // galatnya ke field saat-ini agar terasosiasi.
        setTargetGalat('saat-ini');
      }
      // Galat disimpan apa adanya dan dirender saat tampil
      // (getErrorMessage): galat frontend berkunci ikut saklar
      // bahasa, pesan backend tetap mentah.
      if (err instanceof Error) {
        setError({ galat: err });
      } else {
        setError({ kunci: 'kataSandi.gagalMemperbarui' });
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    // B-868: berakar <main> sejajar Login — halaman ini sebelumnya
    // satu-satunya halaman tanpa landmark main, sehingga navigasi
    // landmark pembaca layar melewatkannya.
    // B-1071 (Putaran #20 K-02): tanpa atribut role eksplisit —
    // elemen <main> sudah ber-peran implisit main.
    <main className="min-h-dvh flex items-center justify-center bg-bg-base p-4 sm:p-6">
      <div className="w-full max-w-[420px]">
        <div className={KELAS_KARTU}>
          {/* Masthead meniru Login (A09): logo terkunci + nama produk. */}
          <div className="flex items-center gap-3 mb-6">
            <RouteXLogo size={36} />
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <span className="text-xl font-bold text-text-primary tracking-tight leading-tight">
                  Route-X
                </span>
                <span className="text-[11px] font-mono font-medium px-2 py-0.5 rounded-full bg-accent/10 text-accent-text border border-accent/30">
                  Gateway
                </span>
              </div>
              <p className="text-xs text-text-secondary mt-0.5">{t('kataSandi.tagline')}</p>
            </div>
          </div>

          <h1 className="text-lg font-semibold text-text-primary tracking-tight">
            {t('umum.perbaruiKataSandi')}
          </h1>
          <p className="text-sm text-text-secondary mt-1.5 mb-6 leading-relaxed">
            {t('kataSandi.wajibDiganti')}
          </p>

          {error && (
            <div
              id="galat-ganti-sandi"
              role="alert"
              aria-live="assertive"
              className="mb-5 p-3 rounded-xl bg-status-error/10 border border-status-error/25 flex items-start gap-2.5 text-status-error text-xs shadow-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="leading-relaxed">{'kunci' in error ? t(error.kunci) : getErrorMessage(error.galat)}</span>
            </div>
          )}

          {success && (
            // B-1010: banner sukses adalah live region sopan
            // (role="status" + aria-live="polite") — sejajar banner
            // galat di atasnya yang sudah role="alert".
            <div role="status" aria-live="polite" className="mb-5 p-3 rounded-xl bg-status-success/10 border border-status-success/25 flex items-start gap-2.5 text-status-success text-xs shadow-sm">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="leading-relaxed">{t('kataSandi.berhasilDiperbarui')}</span>
            </div>
          )}

          <form noValidate onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="current-password"
                className={KELAS_LABEL}
              >
                {t('kataSandi.labelSaatIni')}
              </label>
              <div className="relative">
                <input
                  id="current-password"
                  type={showCurrentPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  aria-invalid={targetGalat === 'saat-ini' ? true : undefined}
                  aria-describedby={targetGalat === 'saat-ini' ? 'galat-ganti-sandi' : undefined}
                  className={KELAS_INPUT}
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                  aria-pressed={showCurrentPassword}
                  className={KELAS_TOMBOL_MATA}
                  aria-label={showCurrentPassword ? t('kataSandi.sembunyikanSandi') : t('kataSandi.lihatSandi')}
                >
                  {showCurrentPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="new-password"
                className={KELAS_LABEL}
              >
                {t('kataSandi.labelBaru')}
              </label>
              <div className="relative">
                <input
                  id="new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  aria-invalid={targetGalat === 'baru' ? true : undefined}
                  aria-describedby={
                    ['syarat-sandi-baru', targetGalat === 'baru' ? 'galat-ganti-sandi' : null]
                      .filter(Boolean)
                      .join(' ')
                  }
                  className={KELAS_INPUT}
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword(!showNewPassword)}
                  aria-pressed={showNewPassword}
                  className={KELAS_TOMBOL_MATA}
                  aria-label={showNewPassword ? t('kataSandi.sembunyikanSandi') : t('kataSandi.lihatSandi')}
                >
                  {showNewPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {/* Daftar periksa live (A11): tercentang saat mengetik. */}
              <ul id="syarat-sandi-baru" aria-label={t('kataSandi.syaratAria')} className="mt-2 space-y-1">
                {syaratSandi.map((syarat) => (
                  <li
                    key={syarat.label}
                    className={`flex items-center gap-1.5 text-xs ${
                      syarat.terpenuhi ? 'text-status-success' : 'text-text-muted'
                    }`}
                  >
                    {syarat.terpenuhi ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{syarat.label}</span>
                    <span className="sr-only">
                      {syarat.terpenuhi ? t('kataSandi.terpenuhi') : t('kataSandi.belumTerpenuhi')}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <label
                htmlFor="confirm-password"
                className={KELAS_LABEL}
              >
                {t('kataSandi.labelUlangi')}
              </label>
              <div className="relative">
                <input
                  id="confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  aria-invalid={targetGalat === 'konfirmasi' ? true : undefined}
                  aria-describedby={targetGalat === 'konfirmasi' ? 'galat-ganti-sandi' : undefined}
                  className={KELAS_INPUT}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  aria-pressed={showConfirmPassword}
                  className={KELAS_TOMBOL_MATA}
                  aria-label={showConfirmPassword ? t('kataSandi.sembunyikanSandi') : t('kataSandi.lihatSandi')}
                >
                  {showConfirmPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <Button type="submit" variant="primary" size="lg" isLoading={isLoading} disabled={success} className="w-full mt-2 min-h-[44px] font-medium">
              {t('kataSandi.simpanBaru')}
            </Button>

            <Button type="button" variant="ghost" onClick={logout} className="w-full text-xs">
              {t('kataSandi.batalkanKeluar')}
            </Button>
          </form>
        </div>
      </div>
    </main>
  );
};
