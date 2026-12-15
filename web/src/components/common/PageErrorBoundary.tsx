import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Home, RotateCcw, ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from './Button';
import { bolehReloadChunk } from '../../lib/penjagaReload';
import { langgananBahasa, t } from '../../lib/bahasa/inti';

interface Props {
  pageName: string;
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  showDetails: boolean;
}

/**
 * PageErrorBoundary mengisolasi kegagalan rendering pada level halaman tunggal.
 * Alasan: React unmount seluruh pohon komponen jika TypeError tidak tertangkap di boundary,
 * menyebabkan layar putih kosong pada seluruh dashboard admin. Dengan boundary per-halaman,
 * kegagalan satu komponen atau format data hanya merender kartu error lokal, sementara
 * sidebar navigasi, header status, dan halaman lainnya tetap berfungsi secara normal.
 */
export class PageErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, showDetails: false };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  private lepasLanggananBahasa: (() => void) | null = null;

  componentDidMount(): void {
    // Kelas tidak bisa useBahasa — langganan singleton agar
    // fallback ikut saklar bahasa seketika (pola WidgetErrorBoundary).
    this.lepasLanggananBahasa = langgananBahasa(() => this.forceUpdate());
  }

  componentWillUnmount(): void {
    this.lepasLanggananBahasa?.();
  }

  // Halaman pra-autentikasi (nama persis seperti yang dipakai App.tsx):
  // pada konteks ini pengunjung belum punya sesi, jadi pesan & stack
  // mentah tidak boleh dirender (audit W4 A12).
  private isPreAuthPage(): boolean {
    return this.props.pageName === 'Masuk' || this.props.pageName === 'Ganti Kata Sandi';
  }

  private isChunkLoadError(error: Error | null): boolean {
    if (!error) return false;
    const msg = (error.message || '').toLowerCase();
    return (
      msg.includes('failed to fetch dynamically imported module') ||
      msg.includes('loading chunk') ||
      msg.includes('importing a module script failed') ||
      msg.includes('error loading dynamically imported module')
    );
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error(`[PageErrorBoundary] Kesalahan render pada halaman ${this.props.pageName}:`, error, errorInfo);

    if (this.isChunkLoadError(error)) {
      // B-1535: penjaganya modul bersama lib/penjagaReload —
      // kontrak yang sama dengan handler vite:preloadError di
      // main.tsx (satu reload per jendela 10 detik per kunci,
      // penanda sessionStorage). Logika inline lama di sini adalah
      // salinan kedua kontrak itu dan sudah drift darinya: penanda
      // rusak (bukan angka) menahan reload selamanya karena
      // now - NaN > 10000 selalu false, sementara kontrak bersama
      // memperlakukannya sebagai belum pernah reload.
      const reloadKey = `route_x_chunk_reload_${this.props.pageName}`;
      if (bolehReloadChunk(Date.now(), reloadKey)) {
        console.warn(`[PageErrorBoundary] Chunk load error terdeteksi pada ${this.props.pageName}, memuat ulang halaman...`);
        window.location.reload();
      }
    }
  }

  componentDidUpdate(prevProps: Props): void {
    // Reset status error ketika pengguna berpindah ke halaman lain
    if (prevProps.pageName !== this.props.pageName && this.state.hasError) {
      this.setState({ hasError: false, error: null, showDetails: false });
    }
  }

  render(): ReactNode {
    if (this.state.hasError) {
      const isChunk = this.isChunkLoadError(this.state.error);
      const isPreAuth = this.isPreAuthPage();
      const errorMessage = this.state.error?.message || t('umum.galatRenderInternal');
      // B-1038: tangga heading mengikuti konteks akar. Pra-shell
      // (Masuk/Ganti Kata Sandi) fallback ini adalah SATU-SATUNYA
      // konten dokumen — berakar <main> (lihat akhir render) dengan
      // judul <h1>. Di dalam shell, <main> dan <h1> Header sudah ada,
      // jadi fallback tetap kartu dengan judul <h2>. <h3> yatim lama
      // melompat dari nol/<h1> langsung ke level 3 di kedua konteks.
      const Judul: 'h1' | 'h2' = isPreAuth ? 'h1' : 'h2';
      // Blacksmith ronde 1 PR #170 temuan 6: pageName tetap stabil
      // (penanda pra-auth, reload chunk, reset galat), hanya nilai
      // tampilnya yang diterjemahkan — judul Inggris tidak lagi
      // berbunyi "Failed to Load Masuk Page".
      const halaman =
        this.props.pageName === 'Masuk'
          ? t('umum.masuk')
          : this.props.pageName === 'Ganti Kata Sandi'
            ? t('umum.aksiAuditGantiKataSandi')
            : this.props.pageName;

      const kartu = (
        <div
          role="alert"
          aria-live="assertive"
          className={`p-6 sm:p-8 rounded-card border border-rose-500/30 bg-rose-500/5 text-center max-w-2xl shadow-lg shadow-black/40 ${isPreAuth ? 'w-full' : 'my-6 mx-auto'}`}
        >
          <div className="w-12 h-12 rounded-full bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mx-auto mb-3 shadow-sm">
            <AlertTriangle className="w-6 h-6" aria-hidden="true" />
          </div>

          <Judul className="text-base sm:text-lg font-bold text-text-primary mb-1">
            {isChunk ? t('umum.pembaruanVersiTerdeteksi') : t('umum.gagalMemuatHalaman', { halaman })}
          </Judul>

          <p
            className={`text-xs text-text-muted mb-4 max-w-lg mx-auto ${
              isPreAuth && !isChunk ? '' : 'font-mono'
            }`}
          >
            {isChunk
              ? t('umum.asetDiperbarui')
              : isPreAuth
                ? t('umum.halamanGagalDimuatSingkat')
                : errorMessage}
          </p>

          {/* Collapsible Tech Stack — hanya konteks pasca-login (A12). */}
          {!isChunk && !isPreAuth && this.state.error?.stack && (
            <div className="mb-4 text-left">
              <button
                type="button"
                onClick={() => this.setState((prev) => ({ showDetails: !prev.showDetails }))}
                className="inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-white transition-colors cursor-pointer mx-auto block"
                aria-expanded={this.state.showDetails}
              >
                {this.state.showDetails ? (
                  <>
                    <ChevronUp className="w-3 h-3" aria-hidden="true" />
                    <span>{t('umum.sembunyikanDetailKesalahan')}</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3 h-3" aria-hidden="true" />
                    <span>{t('umum.lihatDetailKesalahanTeknis')}</span>
                  </>
                )}
              </button>
              {this.state.showDetails && (
                <pre className="mt-2 text-[11px] text-text-muted font-mono max-h-36 overflow-y-auto p-2.5 bg-black/40 rounded-lg border border-white/[0.06] whitespace-pre-wrap">
                  {this.state.error.stack}
                </pre>
              )}
            </div>
          )}

          {/* Action Recovery Buttons with >= 44x44px touch targets */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                if (isChunk) {
                  window.location.reload();
                } else {
                  this.setState({ hasError: false, error: null, showDetails: false });
                }
              }}
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              className="min-h-[44px] sm:min-h-[36px]"
              aria-label={isChunk ? t('umum.muatUlangVersiTerbaruAria') : t('umum.cobaMuatUlangHalamanAria', { halaman })}
            >
              {isChunk ? t('umum.muatUlangVersiTerbaru') : t('umum.cobaLagi')}
            </Button>

            {!isChunk && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => window.location.reload()}
                icon={<RefreshCw className="w-3.5 h-3.5" />}
                className="min-h-[44px] sm:min-h-[36px]"
                aria-label={t('umum.muatUlangBrowserAria')}
              >
                {t('umum.muatUlangBrowser')}
              </Button>
            )}

            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                window.location.hash = '#/';
                this.setState({ hasError: false, error: null, showDetails: false });
              }}
              icon={<Home className="w-3.5 h-3.5" />}
              className="min-h-[44px] sm:min-h-[36px]"
              aria-label={t('umum.kembaliKeDasborAria')}
            >
              {t('umum.dasbor')}
            </Button>
          </div>
        </div>
      );

      // B-1038: pra-shell tidak punya <main> lain — App membungkus
      // Login/ChangePassword dengan boundary ini DI LUAR shell.
      // Fallback-nya wajib menjadi landmark dokumen itu sendiri
      // (main polos; wilayah alert adalah kartu di dalamnya, pola
      // B-1037), terpusat layar penuh meniru akar Login/ChangePassword.
      if (isPreAuth) {
        return (
          <main className="min-h-dvh bg-bg-base flex items-center justify-center p-4 sm:p-6">
            {kartu}
          </main>
        );
      }
      return kartu;
    }

    return this.props.children;
  }
}
