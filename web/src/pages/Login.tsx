import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { copyTextToClipboard } from '../utils/clipboard';
import { Button } from '../components/common/Button';
import { Checkbox } from '../components/common/Checkbox';
import { RouteXLogo } from '../components/common/RouteXLogo';
import { api, ApiError } from '../api/client';
import type { SetupHintResponse } from '../types';
import {
  ShieldCheck,
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Sparkles,
  Info,
  Copy,
  Check,
} from 'lucide-react';
import { APP_VERSION } from '../lib/version';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import { pesanGalatMentah } from '../utils/error';
import { useStatusSalin } from '../lib/useStatusSalin';

// UI08 (audit Astra): galat validasi disimpan sebagai KUNCI kamus,
// diterjemahkan saat render — string beku saat submit membuat
// pesan tertinggal bahasa lama sesudah saklar bahasa. Galat
// server mentah tetap string terpisah di `error`.
type KunciGalatEmail = 'login.emailWajib' | 'login.emailTidakValid';
type KunciGalatSandi = 'login.sandiWajib';

export const Login: React.FC = () => {
  const { login, sesiBerakhir } = useAuth();
  const { toast } = useToast();
  const { t } = useBahasa();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Galat validasi klien per-field (audit W4 A07); `error` di atas khusus
  // galat dari server agar pengguna tahu field mana yang harus diperbaiki.
  const [emailError, setEmailError] = useState<KunciGalatEmail | null>(null);
  const [passwordError, setPasswordError] = useState<KunciGalatSandi | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [setupHint, setSetupHint] = useState<SetupHintResponse | null>(null);
  const [copiedEmail, tandaiCopiedEmail, aturCopiedEmail] = useStatusSalin(false);

  // UI09: ref kedua input + penanda percobaan submit gagal —
  // fokus dipindah ke field salah pertama dari efek SESUDAH galat
  // dirender (aria-describedby sudah terpasang), dikaitkan ke
  // percobaan submit, bukan setiap render (mengetik/ganti bahasa
  // tidak mencuri fokus).
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const targetFokusGalatRef = useRef<'email' | 'sandi'>('email');
  const [percobaanGagal, setPercobaanGagal] = useState(0);
  useEffect(() => {
    if (percobaanGagal === 0) return;
    (targetFokusGalatRef.current === 'email' ? emailRef : passwordRef).current?.focus();
  }, [percobaanGagal]);

  // UI07: satu jalur pembaruan email untuk ketik manual dan kedua
  // tombol bantuan — pengisian programatik dulu melewati
  // pembersihan galat onChange sehingga nilai benar tetap
  // ber-aria-invalid. Hanya galat email yang dibersihkan; galat
  // sandi yang masih benar tetap tampil.
  const ubahEmail = (nilai: string) => {
    setEmail(nilai);
    if (emailError) setEmailError(null);
  };

  useEffect(() => {
    let mounted = true;
    api.auth
      .setupHint()
      .then((res) => {
        if (mounted && res && res.has_default_admin) {
          setSetupHint(res);
        }
      })
      .catch(() => {
        // Setup hint fail-safe jika endpoint tidak dapat dijangkau
      });
    return () => {
      mounted = false;
    };
  }, []);

  // B-1067: umpan-balik salin kini bert-toast (live region), sejajar
  // 7 situs salin lain — sebelumnya visual semata. Salin berjalan lewat
  // util clipboard bersama dan klaim "Tersalin" hanya tampil SESUDAH
  // salin berhasil; kegagalan dilaporkan jujur lewat toast galat.
  // Pengisian field email tetap langsung (itulah arti "Salin & Isi").
  const handleCopyEmail = async (adminEmail: string) => {
    ubahEmail(adminEmail);
    try {
      await copyTextToClipboard(adminEmail);
      tandaiCopiedEmail(true);
      toast.success(t('login.emailDisalin'), t('palet.disalin'));
    } catch (err: unknown) {
      // UI07 zip kedua: salin gagal sesudah salin sukses <2 detik
      // tidak boleh menyisakan label "Tersalin" basi dari timer
      // penandaan sebelumnya — reset status salin saat itu juga.
      aturCopiedEmail(false);
      toast.error(
        t('login.gagalMenyalin', {
          pesan: pesanGalatMentah(err),
        }),
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (isLoading) return;
    setError(null);

    // Validasi klien per-field (A07): kosong + format email diperiksa di
    // sini dan ditampilkan di bawah field terkait; panggilan API hanya
    // berjalan bila keduanya lolos, dan kotak galat global tetap khusus
    // untuk galat server.
    const trimmedEmail = email.trim();
    let emailErr: KunciGalatEmail | null = null;
    if (!trimmedEmail) {
      emailErr = 'login.emailWajib';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      emailErr = 'login.emailTidakValid';
    }
    const passwordErr: KunciGalatSandi | null = password ? null : 'login.sandiWajib';
    setEmailError(emailErr);
    setPasswordError(passwordErr);
    if (emailErr || passwordErr) {
      targetFokusGalatRef.current = emailErr ? 'email' : 'sandi';
      setPercobaanGagal((n) => n + 1);
      return;
    }

    setIsLoading(true);

    try {
      await login(trimmedEmail, password, keepSignedIn);
      window.location.hash = '#/';
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError(t('login.gagalMasuk'));
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    // B-1071 (Putaran #20 K-02): tanpa atribut role eksplisit —
    // elemen <main> sudah ber-peran implisit main.
    <main
      className="min-h-dvh flex items-center justify-center bg-bg-base p-4 sm:p-6"
    >
      {/* Latar datar token Calm Console (A03): tiga lapis dekorasi lama
          (grid teknologi, aurora, radial/blur) dihapus seluruhnya. */}
      <div className="w-full max-w-[420px]">
        <div className="rounded-xl bg-bg-surface-1/40 border border-border/60 shadow-lg p-3 sm:p-5 flex flex-col">
          {/* Header Brand */}
          <div className="flex items-center gap-3 mb-6">
            <RouteXLogo size={36} className="group cursor-default" />
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold text-text-primary tracking-tight leading-tight">
                  Route-X
                </h1>
                <span className="text-label font-mono font-medium px-2 py-0.5 rounded-full bg-accent/10 text-accent-text border border-accent/30">
                  Gateway
                </span>
              </div>
              <p className="text-xs text-text-secondary mt-0.5">
                {t('login.tagline')}
              </p>
            </div>
          </div>

          {/* Kartu Setup Awal (Instalasi Baru) Berdesain Ringkas & Modern */}
          {setupHint?.has_default_admin && (
            <div className="mb-5 p-4 rounded-xl bg-bg-surface-1/90 border border-accent/30 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-accent-text font-semibold text-xs">
                  <Sparkles className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
                  <span>{t('login.instalasiBaru')}</span>
                </div>
                <span className="text-label uppercase font-mono font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/30">
                  {t('login.setupAwal')}
                </span>
              </div>

              <p className="text-label text-text-secondary leading-relaxed">
                {t('login.setupPenjelasanAwal')}<code className="px-1 py-0.5 rounded bg-bg-base/90 text-accent-text font-mono text-label">.env</code>{t('login.setupPenjelasanTengah')}<code className="px-1 py-0.5 rounded bg-bg-base/90 text-accent-text font-mono text-label">routex-rotate</code>{t('login.setupPenjelasanAkhir')}
              </p>

              {/* 1-Klik Salin & Isi Email Admin */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-bg-base/90 border border-border text-xs font-mono">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-text-muted text-label">Email:</span>
                  <button
                    type="button"
                    onClick={() => setupHint.default_email && handleCopyEmail(setupHint.default_email)}
                    className="text-text-primary hover:text-accent-text break-all text-left transition-colors cursor-pointer select-all font-mono min-h-[44px] min-w-[44px] px-2 py-2 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    aria-label={t('login.isiEmailAdmin')}
                  >
                    {setupHint.default_email ?? '-'}
                  </button>
                </div>
                {setupHint.default_email && (
                  <button
                    type="button"
                    onClick={() => handleCopyEmail(setupHint.default_email!)}
                    className="inline-flex items-center justify-center gap-1 px-3 py-2 min-h-[44px] min-w-[44px] rounded bg-bg-surface-2 hover:bg-bg-surface-3 border border-border text-label text-accent-text hover:text-white transition-all active:scale-95 cursor-pointer shrink-0 ml-2"
                    aria-label={t('login.salinIsiAria')}
                  >
                    {copiedEmail ? (
                      <>
                        <Check className="w-3 h-3 text-status-success" aria-hidden="true" />
                        <span className="text-status-success">{t('login.tersalin')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" aria-hidden="true" />
                        <span>{t('login.salinIsi')}</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="flex items-start gap-1.5 text-label text-text-muted leading-tight pt-0.5">
                <Info className="w-3 h-3 shrink-0 mt-0.5 text-accent-text" aria-hidden="true" />
                <span>{t('login.sandiTidakDisajikan')}</span>
              </div>
            </div>
          )}

          {/* T-07: penjelasan netral khusus jalur sesi berakhir di
              tengah pemakaian (penanda AuthContext) — jalur masuk
              biasa tidak menampilkannya. Pola banner pemberitahuan
              yang sama dengan kartu setup di atas. */}
          {sesiBerakhir && (
            <div
              role="status"
              className="mb-5 p-3 rounded-xl bg-bg-surface-1/90 border border-accent/30 flex items-start gap-2.5 text-text-secondary text-xs shadow-sm"
            >
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-accent-text" aria-hidden="true" />
              <span className="leading-relaxed">
                {t('login.sesiBerakhir')}
              </span>
            </div>
          )}

          {/* Kotak galat global: KHUSUS galat server (A07). Galat validasi
              klien tampil per-field di bawah field terkait. */}
          {error && (
            <div
              id="login-error"
              role="alert"
              aria-live="assertive"
              className="mb-5 p-3 rounded-xl bg-status-error/10 border border-status-error/25 flex items-start gap-2.5 text-status-error text-xs shadow-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="leading-relaxed">{error}</span>
            </div>
          )}

          {/* Form Login. Q-05+Q-01 susulan: label memakai token KPI
              terkunci P-10 dan input memakai focus:outline-none —
              bingkai fokus tunggal pola P-16 (outline-none polos
              kalah oleh aturan :focus-visible global sehingga fokus
              tampak ganda), sejajar ChangePassword. */}
          <form noValidate onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5"
              >
                {t('login.alamatEmail')}
              </label>
              <input
                ref={emailRef}
                id="login-email"
                name="email"
                type="email"
                autoComplete="email"
                autoFocus
                value={email}
                onChange={(e) => ubahEmail(e.target.value)}
                required
                aria-invalid={emailError ? true : undefined}
                aria-describedby={
                  [emailError ? 'login-email-error' : null, error ? 'login-error' : null]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                placeholder="admin@routex.local"
                className={`w-full min-h-[44px] px-3.5 py-2.5 bg-bg-surface-1/80 hover:bg-bg-surface-1 border rounded-xl text-sm text-text-primary placeholder:text-text-muted transition-all duration-150 focus:outline-none ${
                  emailError
                    ? 'border-status-error focus:border-status-error'
                    : 'border-border hover:border-border-hover focus:border-accent'
                }`}
              />
              {emailError && (
                <p id="login-email-error" className="mt-1.5 text-xs text-status-error">
                  {t(emailError)}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5"
              >
                {t('login.kataSandi')}
              </label>
              <div className="relative">
                <input
                  ref={passwordRef}
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (passwordError) setPasswordError(null);
                  }}
                  required
                  aria-invalid={passwordError ? true : undefined}
                  aria-describedby={
                    [passwordError ? 'login-password-error' : null, error ? 'login-error' : null]
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                  placeholder="••••••••••••"
                  className={`w-full min-h-[44px] px-3.5 py-2.5 pr-12 bg-bg-surface-1/80 hover:bg-bg-surface-1 border rounded-xl text-sm text-text-primary placeholder:text-text-muted transition-all duration-150 focus:outline-none ${
                    passwordError
                      ? 'border-status-error focus:border-status-error'
                      : 'border-border hover:border-border-hover focus:border-accent'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-pressed={showPassword}
                  className="absolute right-1 top-1/2 -translate-y-1/2 text-text-muted hover:text-white p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center transition-colors cursor-pointer rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  aria-label={showPassword ? t('login.sembunyikanSandi') : t('login.lihatSandi')}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {passwordError && (
                <p id="login-password-error" className="mt-1.5 text-xs text-status-error">
                  {t(passwordError)}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between text-xs py-0.5">
              <Checkbox
                checked={keepSignedIn}
                onChange={(e) => setKeepSignedIn(e.target.checked)}
                label={t('login.ingatSaya')}
              />
            </div>

            {/* Tombol kirim utama */}
            <Button
              type="submit"
              variant="primary"
              size="lg"
              isLoading={isLoading}
              className="w-full mt-2 min-h-[44px] font-medium"
              icon={<ArrowRight className="w-4 h-4 text-white" aria-hidden="true" />}
            >
              {t('login.masukKonsol')}
            </Button>
          </form>

          {/* Footer: keterangan jujur berbahasa Indonesia (A05) dan versi
              polos tanpa titik berdenyut yang menyiratkan status live (A08). */}
          <div className="mt-8 pt-5 border-t border-white/[0.06] flex items-center justify-between text-label text-text-secondary">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
              <span>{t('login.sandiTerhash')}</span>
            </div>
            <span className="font-mono text-label text-text-muted">{APP_VERSION}</span>
          </div>
        </div>
      </div>
    </main>
  );
};
