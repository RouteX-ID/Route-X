import React, { useState, useEffect, useRef } from 'react';
import FocusTrap from 'focus-trap-react';
import {
  Search,
  LayoutDashboard,
  Terminal,
  Activity,
  Server,
  GitFork,
  Code2,
  Laptop,
  Coins,
  Sliders,
  ScrollText,
  HeartPulse,
  Network,
  Users,
  Webhook,
  Copy,
  Globe,
  ArrowRight,
  Sparkles,
  CornerDownLeft,
  X,
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { copyTextToClipboard } from '../../utils/clipboard';
import { muatJumlahToolCli } from '../../lib/cliCount';
import { buatPenandaOverlay } from '../../lib/tumpukanOverlay';

declare global {
  interface Window {
    __routexBodyLockCount?: number;
    __routexBodyLockPrevOverflow?: string;
  }
}

// Kunci body bersama lintas Modal/Drawer/Sidebar (B-929/B-934) agar
// lapisan bertumpuk tidak saling melepas kunci — palet ikut
// penghitung yang sama, bukan simpan/pulihkan overflow privat.
function __acquireBodyLock(): void {
  window.__routexBodyLockCount = (window.__routexBodyLockCount || 0) + 1;
  if (window.__routexBodyLockCount === 1) {
    window.__routexBodyLockPrevOverflow = document.body.style.overflow;
  }
  document.body.style.overflow = 'hidden';
}

function __releaseBodyLock(): void {
  window.__routexBodyLockCount = Math.max(0, (window.__routexBodyLockCount || 1) - 1);
  if (window.__routexBodyLockCount === 0) {
    document.body.style.overflow = window.__routexBodyLockPrevOverflow ?? '';
  }
}

export interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (path: string) => void;
  onSelectCLI?: (toolId: string) => void;
}

interface PaletteItem {
  id: string;
  title: string;
  subtitle?: string;
  category: 'Navigasi' | 'Aksi Cepat' | 'Perkakas CLI';
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
  badge?: string;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  onNavigate,
  onSelectCLI,
}) => {
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  // Badge jumlah tool pada perintah CLI dihitung dari registri backend
  // (cache bersama lib/cliCount) — bukan konstanta.
  const [jumlahToolCli, setJumlahToolCli] = useState<number | null>(null);
  useEffect(() => {
    let hidup = true;
    muatJumlahToolCli().then((n) => {
      if (hidup) setJumlahToolCli(n);
    });
    return () => {
      hidup = false;
    };
  }, []);
  const [selectedIndex, setSelectedIndex] = useState(0);
  // B-809: palet terdaftar sebagai lapisan pada tumpukan overlay bersama,
  // sama seperti Drawer/Modal — pendaftaran ini yang membuat penjaga
  // palet di App (adaLapisanTerbuka) menolak membuka palet kedua di atas
  // lapisan yang sedang terbuka. (Peran tumpukan untuk Escape gugur oleh
  // B-1522: fitur Escape dihilangkan dari seluruh aplikasi (satu-satunya pengecualian: Select
  // menutup dropdown/sheet-nya sendiri, B-1775).)
  const penandaRef = useRef(buatPenandaOverlay());
  useEffect(() => {
    const penanda = penandaRef.current;
    if (isOpen) {
      penanda.masuk();
      return () => penanda.keluar();
    }
  }, [isOpen]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (isOpen) {
      // B-934: kunci gulir lewat penghitung bersama (release pada
      // cleanup tutup/unmount), bukan restore overflow privat.
      __acquireBodyLock();
      setQuery('');
      setSelectedIndex(0);
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
      focusTimerRef.current = setTimeout(() => {
        focusTimerRef.current = null;
        inputRef.current?.focus();
      }, 50);
      return () => {
        __releaseBodyLock();
      };
    } else if (focusTimerRef.current) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
    };
  }, []);

  // Daftar aksi dan navigasi terdaftar
  const items: PaletteItem[] = [
    // Navigasi
    {
      id: 'nav-dashboard',
      title: 'Dasbor',
      subtitle: 'Ringkasan performa sistem, volume token, dan latensi model',
      category: 'Navigasi',
      icon: LayoutDashboard,
      action: () => {
        onNavigate('/');
        onClose();
      },
    },
    {
      id: 'nav-requests',
      title: 'Permintaan',
      subtitle: 'Penelusuran log audit permintaan, payload prompt, dan failover',
      category: 'Navigasi',
      icon: Terminal,
      action: () => {
        onNavigate('/requests');
        onClose();
      },
    },
    {
      id: 'nav-cli',
      title: 'Integrasi CLI',
      subtitle: 'Konfigurasi Claude, OpenCode, dan perkakas AI terminal lainnya',
      category: 'Navigasi',
      icon: Code2,
      badge: jumlahToolCli !== null ? `${jumlahToolCli} Alat` : undefined,
      action: () => {
        onNavigate('/cli-integrations');
        onClose();
      },
    },
    {
      id: 'nav-routing',
      title: 'Perutean & Failover',
      subtitle: 'Pengaturan Model Saja, Perutean Cerdas, dan Combo Tingkat 1/Tingkat 2',
      category: 'Navigasi',
      icon: GitFork,
      action: () => {
        onNavigate('/gateway/routing');
        onClose();
      },
    },
    {
      id: 'nav-providers',
      title: 'Penyedia',
      subtitle: 'Koneksi ke OpenAI, Anthropic, Google, Ollama, dan penyedia AI',
      category: 'Navigasi',
      icon: Server,
      action: () => {
        onNavigate('/upstreams/providers');
        onClose();
      },
    },
    {
      // B-1748 + Konsolidasi Client (6 Des 2026): entri nav-apikeys
      // dilebur ke sini — satu entri kanonik untuk kunci + perangkat
      // (rute /client sebelumnya tidak terdaftar di palet perintah —
      // halaman hanya bisa dicapai lewat bilah sisi).
      id: 'nav-client',
      title: 'Client',
      subtitle: 'Kunci API, perangkat terhubung, & paket penyiapan',
      category: 'Navigasi',
      icon: Laptop,
      action: () => {
        onNavigate('/client');
        onClose();
      },
    },
    {
      id: 'nav-observability',
      title: 'Observabilitas',
      subtitle: 'Deret waktu latensi, laju permintaan, dan telemetri sistem Prometheus',
      category: 'Navigasi',
      icon: Activity,
      action: () => {
        onNavigate('/observability');
        onClose();
      },
    },
    {
      id: 'nav-budgets',
      title: 'Anggaran & Batas Laju',
      subtitle: 'Alokasi plafon keuangan moneter dan pembatasan RPM/TPM',
      category: 'Navigasi',
      icon: Coins,
      action: () => {
        onNavigate('/gateway/budgets');
        onClose();
      },
    },
    {
      id: 'nav-settings',
      title: 'Pengaturan',
      subtitle: 'Konfigurasi nama domain publik, SSL otomatis Caddy, dan setelan runtime',
      category: 'Navigasi',
      icon: Sliders,
      action: () => {
        onNavigate('/system/settings');
        onClose();
      },
    },
    {
      id: 'nav-audit-logs',
      title: 'Log Audit',
      subtitle: 'Jejak aksi administratif: siapa melakukan apa dan kapan',
      category: 'Navigasi',
      icon: ScrollText,
      action: () => {
        onNavigate('/system/audit-logs');
        onClose();
      },
    },
    {
      id: 'nav-diagnostics',
      title: 'Kesehatan Sistem (Observabilitas)',
      subtitle: 'Daftar periksa uji langsung gateway dan supervisor pekerja latar',
      category: 'Navigasi',
      icon: HeartPulse,
      action: () => {
        onNavigate('/observability');
        onClose();
      },
    },

    {
      id: 'nav-egress',
      title: 'Pool Egress',
      subtitle: 'Proksi keluar untuk menyembunyikan IP gateway',
      category: 'Navigasi',
      icon: Network,
      action: () => {
        onNavigate('/upstreams/egress');
        onClose();
      },
    },
    {
      id: 'nav-users',
      title: 'Pengguna',
      subtitle: 'Akun administrator dan pencabutan sesi',
      category: 'Navigasi',
      icon: Users,
      action: () => {
        onNavigate('/access/users');
        onClose();
      },
    },
    {
      id: 'nav-webhooks',
      title: 'Webhook',
      subtitle: 'Notifikasi peristiwa gateway ke tujuan eksternal',
      category: 'Navigasi',
      icon: Webhook,
      action: () => {
        onNavigate('/system/webhooks');
        onClose();
      },
    },

    // Aksi Cepat
    {
      id: 'act-copy-url',
      title: 'Salin Base URL API Gateway',
      subtitle: 'Salin endpoint /v1 untuk ditempel ke SDK atau konfigurasi alat',
      category: 'Aksi Cepat',
      icon: Copy,
      action: async () => {
        const gwURL = `${window.location.protocol}//${window.location.host}/v1`;
        try {
          await copyTextToClipboard(gwURL);
          toast.success(`Base URL API berhasil disalin: ${gwURL}`, 'Disalin');
          onClose();
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          toast.error(`Gagal menyalin Base URL: ${msg}`);
        }
      },
    },
    {
      id: 'act-domain-https',
      title: 'Atur Domain Kustom & HTTPS',
      subtitle: 'Buka formulir pengaturan nama domain untuk Cloudflare / Let’s Encrypt',
      category: 'Aksi Cepat',
      icon: Globe,
      action: () => {
        onNavigate('/system/settings');
        onClose();
      },
    },

    // Pintasan Perkakas CLI — B-489: daftar ini cerminan registri
    // CLI HIDUP (11 tool yang benar-benar dilayani halaman
    // Integrasi CLI). Entri tool yang registri cabut (Antigravity
    // CLI, Cursor, Continue.dev) dulu tetap ditawarkan di sini dan
    // memilihnya tidak menghasilkan apa-apa; kini setiap entri
    // menavigasi ke Integrasi CLI dan meminta tool itu disorot
    // lewat onSelectCLI (App meneruskannya lewat sessionStorage
    // yang dikonsumsi CLIIntegrations saat termuat).
    ...[
      ['claude', 'Claude Code', 'Asisten koding terminal Anthropic'],
      ['opencode', 'OpenCode', 'Agen koding terminal sumber terbuka'],
      ['copilot', 'GitHub Copilot CLI', 'Asisten CLI GitHub Copilot'],
      ['goose', 'Goose', 'Agen koding lokal Block'],
      ['aider', 'Aider', 'Pair-programming AI di terminal untuk alur git'],
      ['qwen', 'Qwen Code', 'CLI koding Qwen (fork Gemini CLI)'],
      ['crush', 'Crush', 'Agen koding terminal Charm'],
      ['hermes', 'Hermes Agent', 'Agen Hermes (penyedia kustom)'],
      ['grok-build', 'Grok Build', 'CLI koding xAI Grok Build'],
      ['cline', 'Cline CLI', 'Agen koding otonom Cline'],
      ['codex', 'Codex CLI', 'CLI koding OpenAI (Responses API)'],
    ].map(([toolId, nama, deskripsi]) => ({
      id: `cli-${toolId}`,
      title: `Konfigurasi: ${nama}`,
      subtitle: deskripsi,
      category: 'Perkakas CLI' as const,
      icon: Code2,
      badge: 'Agen CLI',
      action: () => {
        onNavigate('/cli-integrations');
        onSelectCLI?.(toolId);
        onClose();
      },
    })),
  ];

  // Filter berdasarkan query pencarian
  const filteredItems = items.filter((it) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      it.title.toLowerCase().includes(q) ||
      (it.subtitle && it.subtitle.toLowerCase().includes(q)) ||
      it.category.toLowerCase().includes(q)
    );
  });

  // Scroll active item into view
  useEffect(() => {
    const selectedElem = listRef.current?.querySelector('[aria-selected="true"]');
    if (selectedElem) {
      selectedElem.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

  // Navigasi keyboard
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % Math.max(1, filteredItems.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + filteredItems.length) % Math.max(1, filteredItems.length));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (filteredItems[selectedIndex]) {
          filteredItems[selectedIndex].action();
        }
      }
      // B-1522 (keputusan Arpay 18 Nov 2026): TIDAK ada cabang Escape —
      // fitur Escape dihilangkan dari seluruh aplikasi (satu-satunya pengecualian: Select menutup
      // dropdown/sheet-nya sendiri, B-1775); palet menutup
      // lewat klik latar atau sakelar Ctrl/⌘+K di App. Navigasi panah
      // dan Enter di atas tidak berubah.
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, selectedIndex, filteredItems]);

  if (!isOpen) return null;

  return (
    <FocusTrap
      active={isOpen}
      focusTrapOptions={{
        clickOutsideDeactivates: true,
        // escapeDeactivates: false — sejak B-1522 Escape tidak menutup
        // apa pun di aplikasi ini; tanpa opsi ini FocusTrap
        // menonaktifkan dirinya sendiri pada tekanan Escape pertama
        // dan mengendurkan kurungan fokus selagi palet masih terbuka.
        escapeDeactivates: false,
        fallbackFocus: () => inputRef.current || document.body,
      }}
    >
      {/* Pembungkus bisa menggulir vertikal (audit3 V-FF-36): di layar
          pendek palet dulu meluber keluar viewport tanpa bisa dijangkau. */}
      <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 px-4 pb-4 overflow-y-auto">
        {/* Backdrop */}
        <div
          className="fixed inset-0 bg-black/70 transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />

        {/* Raycast/Spotlight Floating Palette Dialog */}
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Palet Perintah Cepat"
          className="relative w-full max-w-[640px] bg-bg-drawer border border-border rounded-[20px] shadow-2xl shadow-black/60 overflow-hidden z-10 animate-fade-in flex flex-col max-h-[calc(100dvh-5rem)] sm:max-h-[calc(100dvh-7rem)]"
        >
          {/* Search Bar */}
          <div className="flex items-center gap-3 px-4 py-4 border-b border-border">
            <Search className="w-5 h-5 text-text-muted shrink-0" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded={isOpen}
              aria-controls="command-palette-results"
              aria-autocomplete="list"
              // B-973: lacak turunan aktif mengikuti pola Select desktop —
              // tiap opsi ber-id `command-palette-opt-${idx}` di bawah;
              // tanpa ini pembaca layar tidak mendengar opsi mana yang
              // disorot saat memanah (live region B-970 hanya mengumumkan
              // jumlah hasil).
              aria-activedescendant={
                filteredItems.length > 0 && selectedIndex >= 0 && selectedIndex < filteredItems.length
                  ? `command-palette-opt-${selectedIndex}`
                  : undefined
              }
              aria-label="Palet Perintah Cepat"
              placeholder="Cari perintah, navigasi rute, atau panduan CLI (mis. 'Claude', 'Cache')…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              className="input-ringkas flex-1 min-w-0 min-h-[44px] sm:min-h-[32px] py-1 bg-transparent border-none text-xs sm:text-sm text-text-primary placeholder:text-text-muted focus:outline-none font-sans"
            />
            {/* B-1522: chip petunjuk "ESC" di sini DIBUANG bersama
                hilangnya fitur Escape dari seluruh aplikasi. */}
            {/* B-1673: tombol tutup X — sejak Escape dihapus
                (B-1522), palet adalah satu-satunya overlay tanpa
                jalan tutup yang terlihat di layar sentuh; X ini
                sejajar pola Modal/Drawer (44px). */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup palet perintah"
              className="shrink-0 -mr-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-text-muted hover:text-white hover:bg-bg-surface-2/80 border border-transparent hover:border-border transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* B-970: pengumum live sopan jumlah hasil pencarian —
              listbox sendiri tidak mengumumkan perubahan himpunan
              hasil/keadaan kosong ke teknologi bantu. Pola
              role="status" + aria-live="polite" yang sama dengan
              permukaan sehat aplikasi (DashboardHero/BackupTab);
              hanya terbaca pembaca layar (sr-only), rupa tak berubah. */}
          <span role="status" aria-live="polite" className="sr-only">
            {filteredItems.length === 0
              ? `Tidak ada hasil yang cocok dengan "${query}".`
              : `${filteredItems.length} hasil ditemukan.`}
          </span>

          {/* Results List */}
          <div
            id="command-palette-results"
            role="listbox"
            ref={listRef}
            className="flex-1 min-h-0 max-h-[380px] overflow-y-auto p-2 space-y-1 scrollbar-thin"
          >
            {filteredItems.length === 0 ? (
              <div className="py-12 text-center text-xs text-text-muted space-y-2">
                <Sparkles className="w-5 h-5 mx-auto text-text-muted" aria-hidden="true" />
                <p>Tidak ada perintah atau perkakas yang cocok dengan "{query}".</p>
              </div>
            ) : (
              (() => {
                // Hasil dikelompokkan per kategori dengan judul grup kecil, mengikuti sampel 07.
                const order: string[] = [];
                const byCategory = new Map<string, { item: (typeof filteredItems)[number]; idx: number }[]>();
                filteredItems.forEach((item, idx) => {
                  if (!byCategory.has(item.category)) {
                    byCategory.set(item.category, []);
                    order.push(item.category);
                  }
                  byCategory.get(item.category)!.push({ item, idx });
                });
                return order.map((category) => (
                  <div key={category} role="group" aria-label={category}>
                    <p className="px-3 pt-2.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-text-muted">
                      {category}
                    </p>
                    {byCategory.get(category)!.map(({ item, idx }) => {
                      const Icon = item.icon;
                      const isSelected = idx === selectedIndex;

                      return (
                  <button
                    key={item.id}
                    id={`command-palette-opt-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={item.action}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    className={`group w-full text-left px-3 py-2 rounded-nav flex items-center justify-between transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-bg-surface-2 text-text-primary font-medium border border-transparent'
                        : 'text-text-secondary hover:bg-bg-surface-2/60 hover:text-text-primary border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-nav flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-bg-surface-3 text-text-primary'
                            : 'bg-bg-surface-2 text-text-secondary'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-text-primary truncate">
                            {item.title}
                          </span>
                          {item.badge && (
                            <span className="text-[11px] px-1.5 py-0.5 bg-bg-surface-2 text-text-secondary border border-border rounded-full font-mono">
                              {item.badge}
                            </span>
                          )}
                        </div>
                        {item.subtitle && (
                          <p className="text-[11px] text-text-muted truncate mt-0.5">
                            {item.subtitle}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 ml-3">
                      <span className="text-[11px] text-text-muted uppercase font-mono px-2 py-0.5 rounded-md bg-bg-surface-2/80 border border-border/50 hidden sm:inline-block">
                        {item.category}
                      </span>
                      {isSelected ? (
                        <CornerDownLeft className="w-3.5 h-3.5 text-text-secondary" aria-hidden="true" />
                      ) : (
                        <ArrowRight className="w-3.5 h-3.5 text-text-muted/40 hidden group-hover:inline-block" aria-hidden="true" />
                      )}
                    </div>
                      </button>
                      );
                    })}
                  </div>
                ));
              })()
            )}
          </div>

          {/* Footer toolbar */}
          {/* B-1673: flex-wrap + gap — blok petunjuk kiri dan label
              kanan dulu bertabrakan persis (celah 0px) di ponsel
              hingga terbaca menyatu ("JalankanPalet Perintah"). */}
          <div className="px-4 py-3 border-t border-border flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-text-muted font-mono">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <kbd className="px-1 py-0.5 bg-bg-surface-1 border border-border/80 rounded text-[11px]" aria-hidden="true">↑</kbd>
                <kbd className="px-1 py-0.5 bg-bg-surface-1 border border-border/80 rounded text-[11px]" aria-hidden="true">↓</kbd>
                <span>Pilih</span>
              </span>
              <span className="text-border" aria-hidden="true">•</span>
              <span className="flex items-center gap-1">
                <kbd className="px-1.5 py-0.5 bg-bg-surface-1 border border-border/80 rounded text-[11px]" aria-hidden="true">↵</kbd>
                <span>Jalankan</span>
              </span>
              {/* B-1522: petunjuk "ESC Tutup" DIBUANG bersama hilangnya
                  fitur Escape; petunjuk panah/Enter tetap. */}
            </div>
            <span className="font-mono text-text-secondary font-medium text-[11px] tracking-wide">
              Palet Perintah Route-X
            </span>
          </div>
        </div>
      </div>
    </FocusTrap>
  );
};
