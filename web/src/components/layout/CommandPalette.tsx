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
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { __acquireBodyLock, __releaseBodyLock } from '../../lib/kunciBody';
import { pesanGalatMentah } from '../../utils/error';


export interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  // UI02 (audit Astra): parameter kedua adalah efek yang menjadi
  // bagian dari niat navigasi — App menjalankannya hanya sesudah
  // penjaga perubahan menyetujui perpindahan (atau langsung bila
  // rute tujuan sudah aktif). Pembatalan membuang callback ini
  // tanpa efek samping apa pun.
  onNavigate: (path: string, sesudahDisetujui?: () => void) => void;
  onSelectCLI?: (toolId: string) => void;
  // UI05 (audit e175746): perintah domain membawa identitas
  // subtab Domain lewat aksi ini — App menjalankannya hanya
  // sesudah penjaga navigasi menyetujui, jadi draf kotor yang
  // dibatalkan mempertahankan tab semula. Tanpa prop ini
  // (render mandiri) perintah jatuh ke navigasi rute polos.
  onAturDomain?: () => void;
}

interface PaletteItem {
  id: string;
  title: string;
  subtitle?: string;
  // D14: sinonim statis dua bahasa, tak terlihat, ikut dicocokkan
  // filter — kueri bahasa lawan (budget/provider/api key/errors di
  // mode id, anggaran/penyedia/kunci/galat di mode en) menemukan
  // perintah yang sama. Tanpa persistensi; mencari tidak menjalankan
  // efek sebelum perintah dipilih.
  sinonim?: string;
  category: string;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
  badge?: string;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  onNavigate,
  onSelectCLI,
  onAturDomain,
}) => {
  const { toast } = useToast();
  const { t, tJamak } = useBahasa();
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

  useEffect(() => {
    if (isOpen) {
      // B-934: kunci gulir lewat penghitung bersama (release pada
      // cleanup tutup/unmount), bukan restore overflow privat.
      __acquireBodyLock();
      setQuery('');
      setSelectedIndex(0);
      return () => {
        __releaseBodyLock();
      };
    }
  }, [isOpen]);

  // UI01 balapan fokus: TIDAK ada timer fokus privat di sini.
  // Timer 50ms lama ke input berjalan DI SAMPING fokus awal
  // FocusTrap (satu tick), jadi pengguna yang Tab ke tombol Tutup
  // sebelum timer meletus kehilangan fokus kembali ke input dan
  // Enter berikutnya menjalankan perintah tersorot pertama
  // (Dasbor) alih-alih menutup — terbukti e2e qa01 di lingkungan
  // lambat. Fokus awal kini tunggal lewat initialFocus FocusTrap
  // di bawah (pola Drawer fokusAwalPadaTutup).

  // Daftar aksi dan navigasi terdaftar
  const items: PaletteItem[] = [
    // Navigasi
    {
      id: 'nav-dashboard',
      sinonim: 'dashboard dasbor beranda home ringkasan summary',
      title: t('navigasi.dasbor'),
      subtitle: t('palet.subDasbor'),
      category: t('palet.kategoriNavigasi'),
      icon: LayoutDashboard,
      action: () => {
        onNavigate('/');
        onClose();
      },
    },
    {
      id: 'nav-requests',
      sinonim: 'requests permintaan galat errors error riwayat history',
      title: t('navigasi.permintaan'),
      subtitle: t('palet.subPermintaan'),
      category: t('palet.kategoriNavigasi'),
      icon: Terminal,
      action: () => {
        onNavigate('/requests');
        onClose();
      },
    },
    {
      id: 'nav-cli',
      sinonim: 'cli integrasi integrations terminal perkakas tools',
      title: t('navigasi.integrasiCli'),
      subtitle: t('palet.subCli'),
      category: t('palet.kategoriNavigasi'),
      icon: Code2,
      badge: jumlahToolCli !== null ? tJamak('palet.alatSatu', 'palet.alatLain', jumlahToolCli) : undefined,
      action: () => {
        onNavigate('/cli-integrations');
        onClose();
      },
    },
    {
      id: 'nav-routing',
      sinonim: 'routing perutean failover combo alias prioritas priority',
      title: t('navigasi.perutean'),
      subtitle: t('palet.subPerutean'),
      category: t('palet.kategoriNavigasi'),
      icon: GitFork,
      action: () => {
        onNavigate('/gateway/routing');
        onClose();
      },
    },
    {
      id: 'nav-providers',
      sinonim: 'providers penyedia provider model upstream koneksi connection',
      title: t('navigasi.penyedia'),
      subtitle: t('palet.subPenyedia'),
      category: t('palet.kategoriNavigasi'),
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
      sinonim: 'client klien kunci api key apikey perangkat device hubungkan connect',
      title: t('navigasi.client'),
      subtitle: t('palet.subClient'),
      category: t('palet.kategoriNavigasi'),
      icon: Laptop,
      action: () => {
        onNavigate('/client');
        onClose();
      },
    },
    {
      id: 'nav-observability',
      sinonim: 'observability observabilitas telemetri telemetry metrik metrics grafik chart latensi latency',
      title: t('navigasi.observabilitas'),
      subtitle: t('palet.subObservabilitas'),
      category: t('palet.kategoriNavigasi'),
      icon: Activity,
      action: () => {
        onNavigate('/observability');
        onClose();
      },
    },
    {
      id: 'nav-budgets',
      sinonim: 'budgets budget anggaran batas laju rate limit limits biaya cost plafon',
      title: t('navigasi.anggaran'),
      subtitle: t('palet.subAnggaran'),
      category: t('palet.kategoriNavigasi'),
      icon: Coins,
      action: () => {
        onNavigate('/gateway/budgets');
        onClose();
      },
    },
    {
      id: 'nav-settings',
      sinonim: 'settings pengaturan konfigurasi configuration domain ssl',
      title: t('navigasi.pengaturan'),
      subtitle: t('palet.subPengaturan'),
      category: t('palet.kategoriNavigasi'),
      icon: Sliders,
      action: () => {
        onNavigate('/system/settings');
        onClose();
      },
    },
    {
      id: 'nav-audit-logs',
      sinonim: 'audit log jejak trail administratif administrative',
      title: t('navigasi.logAudit'),
      subtitle: t('palet.subLogAudit'),
      category: t('palet.kategoriNavigasi'),
      icon: ScrollText,
      action: () => {
        onNavigate('/system/audit-logs');
        onClose();
      },
    },
    {
      id: 'nav-diagnostics',
      sinonim: 'diagnostics diagnostik kesehatan health sistem system uji test',
      title: t('palet.kesehatanSistem'),
      subtitle: t('palet.subKesehatan'),
      category: t('palet.kategoriNavigasi'),
      icon: HeartPulse,
      action: () => {
        onNavigate('/observability');
        onClose();
      },
    },

    {
      id: 'nav-egress',
      sinonim: 'egress pool proksi proxy keluar outbound',
      title: t('navigasi.poolEgress'),
      subtitle: t('palet.subPoolEgress'),
      category: t('palet.kategoriNavigasi'),
      icon: Network,
      action: () => {
        onNavigate('/upstreams/egress');
        onClose();
      },
    },
    {
      id: 'nav-users',
      sinonim: 'users pengguna user akun account admin administrator sesi session',
      title: t('navigasi.pengguna'),
      subtitle: t('palet.subPengguna'),
      category: t('palet.kategoriNavigasi'),
      icon: Users,
      action: () => {
        onNavigate('/access/users');
        onClose();
      },
    },
    {
      id: 'nav-webhooks',
      sinonim: 'webhooks webhook notifikasi notification peristiwa event',
      title: t('navigasi.webhook'),
      subtitle: t('palet.subWebhook'),
      category: t('palet.kategoriNavigasi'),
      icon: Webhook,
      action: () => {
        onNavigate('/system/webhooks');
        onClose();
      },
    },

    // Aksi Cepat
    {
      id: 'act-copy-url',
      sinonim: 'copy salin base url endpoint v1',
      title: t('palet.salinBaseUrl'),
      subtitle: t('palet.subSalinBaseUrl'),
      category: t('palet.kategoriAksi'),
      icon: Copy,
      action: async () => {
        const gwURL = `${window.location.protocol}//${window.location.host}/v1`;
        try {
          await copyTextToClipboard(gwURL);
          toast.success(t('palet.baseUrlDisalin', { url: gwURL }), t('palet.disalin'));
          onClose();
        } catch (err: unknown) {
          const msg = pesanGalatMentah(err);
          toast.error(t('palet.gagalSalinBaseUrl', { pesan: msg }));
        }
      },
    },
    {
      id: 'act-domain-https',
      sinonim: 'domain https ssl cloudflare lets encrypt sertifikat certificate',
      title: t('palet.aturDomain'),
      subtitle: t('palet.subAturDomain'),
      category: t('palet.kategoriAksi'),
      icon: Globe,
      action: () => {
        // UI05: identitas subtab Domain dibawa onAturDomain;
        // navigasi polos lama tidak mengubah tab aktif bila
        // Pengaturan sudah terbuka di tab lain.
        if (onAturDomain) {
          onAturDomain();
        } else {
          onNavigate('/system/settings');
        }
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
      ['claude', 'Claude Code', t('palet.cliClaude')],
      ['opencode', 'OpenCode', t('palet.cliOpencode')],
      ['copilot', 'GitHub Copilot CLI', t('palet.cliCopilot')],
      ['goose', 'Goose', t('palet.cliGoose')],
      ['aider', 'Aider', t('palet.cliAider')],
      ['qwen', 'Qwen Code', t('palet.cliQwen')],
      ['crush', 'Crush', t('palet.cliCrush')],
      ['hermes', 'Hermes Agent', t('palet.cliHermes')],
      ['grok-build', 'Grok Build', t('palet.cliGrok')],
      ['cline', 'Cline CLI', t('palet.cliCline')],
      ['codex', 'Codex CLI', t('palet.cliCodex')],
    ].map(([toolId, nama, deskripsi]) => ({
      id: `cli-${toolId}`,
      sinonim: 'cli terminal agen agent konfigurasi configuration setup',
      title: t('palet.konfigurasi', { nama }),
      subtitle: deskripsi,
      category: t('palet.kategoriCli'),
      icon: Code2,
      badge: t('palet.badgeAgenCli'),
      action: () => {
        // UI02 (audit Astra): onSelectCLI dulu dipanggil seketika
        // sesudah onNavigate, jadi tujuan tool tersimpan walau
        // operator membatalkan dialog penjaga perubahan — kunjungan
        // CLI biasa berikutnya ikut tersaring. Kini pemilihan tool
        // adalah callback niat navigasi: hanya berjalan sesudah
        // persetujuan, dan batal/diganti membuangnya bersih.
        onNavigate('/cli-integrations', () => onSelectCLI?.(toolId));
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
      it.category.toLowerCase().includes(q) ||
      (it.sinonim && it.sinonim.toLowerCase().includes(q))
    );
  });

  // Scroll active item into view
  useEffect(() => {
    const selectedElem = listRef.current?.querySelector('[aria-selected="true"]');
    if (selectedElem) {
      selectedElem.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

  // Navigasi keyboard — UI01 (audit Astra): HANYA pada input
  // combobox. Listener window lama menangani Enter/panah tanpa
  // membedakan asal event, sehingga Enter pada tombol "Tutup palet
  // perintah" (fokus sesudah Tab) menjalankan perintah pertama dan
  // meninggalkan halaman. Tombol tutup dan tombol opsi kini
  // menangani Enter/Space secara native (aktivasi klik peramban).
  // Event yang sudah ditangani (defaultPrevented) dan Enter saat
  // komposisi IME (memilih kandidat) diabaikan.
  // B-1522 (keputusan Arpay 18 Nov 2026): TIDAK ada cabang Escape —
  // fitur Escape dihilangkan dari seluruh aplikasi (satu-satunya
  // pengecualian: Select menutup dropdown/sheet-nya sendiri,
  // B-1775); palet menutup lewat klik latar, tombol tutup, atau
  // sakelar Ctrl/⌘+K di App.
  const tanganiKeyDownInput = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;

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
  };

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
        // UI01: fokus awal eksplisit ke input combobox — satu-
        // satunya sumber fokus awal (tanpa timer privat yang bisa
        // merebut fokus sesudah pengguna Tab ke tombol Tutup).
        initialFocus: () => inputRef.current ?? undefined,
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
          aria-label={t('palet.judul')}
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
              aria-label={t('palet.judul')}
              placeholder={t('palet.placeholder')}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              onKeyDown={tanganiKeyDownInput}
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
              aria-label={t('palet.tutup')}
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
              ? t('palet.tidakAdaHasil', { query })
              : tJamak('umum.hasilSatu', 'umum.hasilLain', filteredItems.length)}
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
                <p>{t('palet.tidakAdaPerintah', { query })}</p>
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
                    <p className="px-3 pt-2.5 pb-1 text-label font-medium uppercase tracking-wider text-text-muted">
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
                            <span className="text-label px-1.5 py-0.5 bg-bg-surface-2 text-text-secondary border border-border rounded-full font-mono">
                              {item.badge}
                            </span>
                          )}
                        </div>
                        {item.subtitle && (
                          <p className="text-label text-text-muted truncate mt-0.5">
                            {item.subtitle}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 ml-3">
                      <span className="text-label text-text-muted uppercase font-mono px-2 py-0.5 rounded-md bg-bg-surface-2/80 border border-border/50 hidden sm:inline-block">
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
          <div className="px-4 py-3 border-t border-border flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-label text-text-muted font-mono">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <kbd className="px-1 py-0.5 bg-bg-surface-1 border border-border/80 rounded text-label" aria-hidden="true">↑</kbd>
                <kbd className="px-1 py-0.5 bg-bg-surface-1 border border-border/80 rounded text-label" aria-hidden="true">↓</kbd>
                <span>{t('palet.pilih')}</span>
              </span>
              <span className="text-border" aria-hidden="true">•</span>
              <span className="flex items-center gap-1">
                <kbd className="px-1.5 py-0.5 bg-bg-surface-1 border border-border/80 rounded text-label" aria-hidden="true">↵</kbd>
                <span>{t('palet.jalankan')}</span>
              </span>
              {/* B-1522: petunjuk "ESC Tutup" DIBUANG bersama hilangnya
                  fitur Escape; petunjuk panah/Enter tetap. */}
            </div>
            <span className="font-mono text-text-secondary font-medium text-label tracking-wide">
              Palet Perintah Route-X
            </span>
          </div>
        </div>
      </div>
    </FocusTrap>
  );
};
