import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertOctagon, RefreshCw, RotateCcw, Home, Copy, Check, ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from './Button';
import { langgananBahasa, t } from '../../lib/bahasa/inti';

interface GlobalErrorBoundaryProps {
  children: ReactNode;
}

interface GlobalErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  copied: boolean;
  showDetails: boolean;
}

/**
 * GlobalErrorBoundary menangkap error rendering tingkat paling atas aplikasi.
 * Mencegah layar putih kosong jika terjadi kegagalan total pada shell utama,
 * provider konteks, atau dependensi root React.
 */
export class GlobalErrorBoundary extends Component<GlobalErrorBoundaryProps, GlobalErrorBoundaryState> {
  // B-921: timer umpan-balik salin tunggal — salin ulang mereset
  // hitung mundur (clear-before-set), bukan ditimpa timer lama.
  private copyTimer: ReturnType<typeof setTimeout> | null = null;

  private aturUlangCopied = (): void => {
    if (this.copyTimer) clearTimeout(this.copyTimer);
    this.copyTimer = setTimeout(() => this.setState({ copied: false }), 2000);
  };
  constructor(props: GlobalErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      copied: false,
      showDetails: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<GlobalErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[GlobalErrorBoundary] Uncaught application error:', error, errorInfo);
    // B-1037 (gabungan usul Lane 2 sensus #19): Shell — pemilik efek
    // document.title per rute — sudah ter-unmount saat fallback ini
    // tampil, jadi tanpa baris ini tab tetap membawa judul rute
    // sebelumnya/judul statis dan tidak menyebut keadaan galat.
    document.title = t('umum.judulTabGalat');
    this.setState({ errorInfo });
  }

  private lepasLanggananBahasa: (() => void) | null = null;

  componentDidMount(): void {
    // Kelas tidak bisa useBahasa — langganan singleton agar
    // fallback ikut saklar bahasa seketika (pola WidgetErrorBoundary).
    this.lepasLanggananBahasa = langgananBahasa(() => {
      // Judul tab ikut saklar bahasa hanya selagi fallback aktif —
      // pemilik judul per rute sudah ter-unmount (Blacksmith ronde 2
      // PR #170 temuan 3).
      if (!this.state.hasError) return;
      document.title = t('umum.judulTabGalat');
      this.forceUpdate();
    });
  }

  componentWillUnmount(): void {
    // B-927: timer salin tidak boleh menembak setState sesudah
    // boundary terlepas.
    if (this.copyTimer) clearTimeout(this.copyTimer);
    this.lepasLanggananBahasa?.();
  }

  private handleCopyDetails = async (): Promise<void> => {
    const errorDetails = t('umum.laporanKerusakan', {
      waktu: new Date().toISOString(),
      nama: this.state.error?.name || 'Error',
      pesan: this.state.error?.message || t('umum.kesalahanTidakDiketahui'),
      stack: this.state.error?.stack || t('umum.stackTidakTersedia'),
      stackKomponen:
        this.state.errorInfo?.componentStack || t('umum.stackKomponenTidakTersedia'),
    });

    try {
      await navigator.clipboard.writeText(errorDetails);
      this.setState({ copied: true });
      this.aturUlangCopied();
    } catch {
      // Fallback copy — B-1506: nilai balik execCommand menentukan
      // keberhasilan (standar yang sama dengan utils/clipboard.ts:
      // hasil false adalah kegagalan). "Tersalin" hanya boleh
      // dinyatakan bila penyalinan sungguh berhasil.
      const textarea = document.createElement('textarea');
      textarea.value = errorDetails;
      document.body.appendChild(textarea);
      textarea.select();
      const berhasil = document.execCommand('copy');
      document.body.removeChild(textarea);
      if (berhasil) {
        this.setState({ copied: true });
        this.aturUlangCopied();
      }
    }
  };

  private handleResetCacheAndHome = (): void => {
    try {
      localStorage.removeItem('routex_token');
      sessionStorage.clear();
    } catch {
      // Abaikan jika storage diblokir
    }
    window.location.href = '/';
  };

  render(): ReactNode {
    if (this.state.hasError) {
      const errorMessage = this.state.error?.message || t('umum.galatSistemInternal');
      const isChunk = errorMessage.toLowerCase().includes('dynamically imported module') ||
        errorMessage.toLowerCase().includes('loading chunk');

      return (
        // B-1037: <main> polos sebagai landmark; role="alert" lama pada
        // <main> menimpa peran landmark (residu peran dari B-1011).
        // Wilayah alert kini kartu itu sendiri, elemen terpisah di
        // dalam main.
        <main className="min-h-dvh bg-bg-base text-text-primary flex flex-col items-center justify-center p-4 sm:p-6 font-sans select-text">
          {/* Palet token Calm Console (audit W4 A13): latar & panel token,
              tanpa glow radial biru di luar kunci. */}
          <div
            role="alert"
            aria-live="assertive"
            className="relative w-full max-w-2xl bg-bg-surface border border-border rounded-card shadow-2xl shadow-black/80 p-6 sm:p-8 flex flex-col items-center text-center"
          >
            {/* Header Icon */}
            <div className="w-16 h-16 rounded-2xl bg-status-error/10 border border-status-error/20 text-status-error flex items-center justify-center mb-5 shadow-lg ring-1 ring-status-error/20">
              <AlertOctagon className="w-8 h-8" aria-hidden="true" />
            </div>

            {/* Badge System */}
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-status-error/10 border border-status-error/20 text-status-error text-xs font-mono mb-3">
              <span className="w-1.5 h-1.5 rounded-full bg-status-error animate-pulse" aria-hidden="true" />
              <span>{t('umum.pemulihanKonsol')}</span>
            </div>

            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-text-primary mb-2">
              {isChunk ? t('umum.pembaruanModulTerdeteksi') : t('umum.gagalMemuatAntarmuka')}
            </h1>

            <p className="text-xs sm:text-sm text-text-secondary max-w-lg mb-6 leading-relaxed">
              {isChunk
                ? t('umum.versiFrontendBaru')
                : t('umum.pengecualianRender')}
            </p>

            {/* Error Message Box — pesan mentah SENGAJA dipertahankan:
                boundary ini adalah konteks dukungan pasca-crash (ada tombol
                "Salin Detail" untuk laporan), bukan permukaan publik
                pra-login seperti pada PageErrorBoundary A12. */}
            <div className="w-full bg-bg-base border border-border rounded-xl p-4 mb-6 text-left">
              <div className="flex items-center justify-between text-[11px] text-text-muted font-mono mb-1.5">
                <span>{t('umum.pesanKesalahan')}</span>
                <button
                  type="button"
                  onClick={this.handleCopyDetails}
                  className="inline-flex items-center gap-1 text-accent-text hover:text-white cursor-pointer transition-colors p-1"
                  aria-label={t('umum.salinDetailKesalahanAria')}
                >
                  {this.state.copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-status-success" aria-hidden="true" />
                      <span className="text-status-success">{t('umum.tersalin')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('umum.salinDetail')}</span>
                    </>
                  )}
                </button>
              </div>
              <p
                className="text-xs text-status-error font-mono break-all line-clamp-3"
                title={errorMessage}
              >
                {errorMessage}
              </p>

              {/* Collapsible Tech Stack */}
              <div className="mt-3 pt-2.5 border-t border-border">
                <button
                  type="button"
                  onClick={() => this.setState((prev) => ({ showDetails: !prev.showDetails }))}
                  className="inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-white transition-colors cursor-pointer"
                  aria-expanded={this.state.showDetails}
                >
                  {this.state.showDetails ? (
                    <>
                      <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('umum.sembunyikanStackTrace')}</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('umum.lihatStackTraceTeknis')}</span>
                    </>
                  )}
                </button>

                {this.state.showDetails && (
                  <pre className="mt-2 text-[11px] text-text-muted font-mono max-h-48 overflow-y-auto overflow-x-auto p-2.5 bg-black/40 rounded-lg whitespace-pre-wrap">
                    {this.state.error?.stack || t('umum.stackTidakTersediaTitik')}
                  </pre>
                )}
              </div>
            </div>

            {/* Action Recovery Buttons */}
            <div className="flex flex-wrap items-center justify-center gap-3 w-full">
              <Button
                variant="primary"
                size="md"
                onClick={() => window.location.reload()}
                icon={<RefreshCw className="w-4 h-4" />}
                className="w-full sm:w-auto min-h-[44px]"
                aria-label={t('umum.muatUlangHalamanAria')}
              >
                {t('umum.muatUlangHalaman')}
              </Button>

              <Button
                variant="secondary"
                size="md"
                onClick={() => this.setState({ hasError: false, error: null, errorInfo: null })}
                icon={<RotateCcw className="w-4 h-4" />}
                className="w-full sm:w-auto min-h-[44px]"
                aria-label={t('umum.cobaPulihkanAria')}
              >
                {t('umum.cobaPulihkan')}
              </Button>

              <Button
                variant="ghost"
                size="md"
                onClick={this.handleResetCacheAndHome}
                icon={<Home className="w-4 h-4" />}
                className="w-full sm:w-auto min-h-[44px]"
                aria-label={t('umum.kembaliKeBerandaAria')}
              >
                {t('umum.kembaliKeBeranda')}
              </Button>
            </div>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
