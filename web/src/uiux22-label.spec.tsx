import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CLIToolCard } from './components/cli/CLIToolCard';
import { CLIFilterToolbar } from './components/cli/CLIFilterToolbar';
import { CircuitBreakersPanel } from './components/health/CircuitBreakersPanel';
import type { ToolConfig } from './components/cli/types';
import type { CircuitBreakerStatus, Model, Provider } from './types';
import type { CLITool } from './types';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #22 — MR-4 Label, kartu & penamaan
// (B-1103, B-1104, B-1105, B-1106, B-1112, B-1113, B-1121, B-1122,
// B-1125, B-1126, B-1129, B-1132, B-1133, B-1134, B-1135, B-1136,
// B-1138): spec pengunci ditulis MERAH-DULU di atas basis 2ad13750.
// Pola sensus sumber mengikuti uiux21-label-mode.spec.tsx (per berkas:
// frasa lama hilang, padanan Indonesia tampil), ditambah render nyata
// tanpa mock: CLIToolCard + CLIFilterToolbar + CircuitBreakersPanel
// dirender lewat @testing-library/react dengan pustaka asli
// (FocusTrap/Select apa adanya — TIDAK di-mock).
//
// Keputusan yang dikunci eksplisit di spec ini (bukan sekadar teks):
// - B-1121: parenthetical "(Open)"/"(Half-Open)" DIHAPUS (preseden
//   B-1094), bukan dipertahankan sebagai glos.
// - B-1122: "Terdegradasi" (sejajar labelKesehatan('degraded') di
//   lib/labelStatus.ts, bukan "Ada Degradasi").
// - B-1132: "Kaskade Combo Cerdas" DISELARASKAN ke "Failover &
//   Kaskade Combo Cerdas" (satu-label B-1084), bukan ditetapkan
//   sebagai nama konsep target yang berbeda.
// - B-1134: aria-label "Breadcrumb" menjadi "Jalur navigasi"
//   (kebijakan Indonesia-primer menang atas konvensi nama landmark).
// - B-1138: placeholder contoh nama auto DIPERTAHANKAN sebagai
//   contoh slug ("direct-gpt4o" / "failover-smart-combo") —
//   placeholder mencontohkan pola slug mesin, dan generator
//   `direct-${modelName}` dipertahankan eksplisit di Lane 4
//   ("Yang dipertahankan"); menerjemahkan contoh sementara
//   generator tetap mengeluarkan `direct-…` membuat contohnya
//   salah. Beda dengan preseden B-1100 yang mencontohkan nama
//   pilihan pengguna bebas.
//   DIPERBARUI B-1148 (Putaran Bersih UI/UX #23): keputusan induk
//   menyamakan placeholder combo ke pola generator (`combo-gpt4o`)
//   — "failover-smart-combo" tidak lagi menjadi contoh; generator
//   `combo-${models[0]}` tetap tidak disentuh. "direct-gpt4o"
//   dipertahankan sebagai contoh mode model_only.
// - B-1112 :480 "Command R+ & Embeddings" menjadi "Command R+ &
//   Embedding" (loanword tunggal, sama dengan deskripsi preset
//   yang sama "embedding multi-bahasa"); :388/:568 keduanya
//   menjadi "GPU Laju Tinggi" (dua preset berbagi satu teks tag;
//   tag adalah teks tampil, bukan identitas preset).
// - B-1125: NILAI kategori tetap kunci Inggris (CATEGORIES tak
//   berubah) — hanya label yang dipetakan ke Indonesia di
//   CLIFilterToolbar, supaya pencocokan `tool.category` utuh.

describe('B-1103: nama bawaan kredensial "Primary API Key" menjadi "Kunci API Utama"', () => {
  // DIPERBARUI PR-I3 bagian 2 (i18n, keputusan Arpay nama bawaan
  // mengikuti bahasa saat dibuat): literal pindah ke kamus —
  // id tetap tepat "Kunci API Utama", en "Primary API Key" —
  // dan titik pakai memakai kunci kamus. Penjaga tidak
  // dilonggarkan: nilai id + kunci + titik pakai dikunci di sini.
  it('sumber: fallback memakai kunci kamus, nilai id/en tepat di kamus', () => {
    const src = baca('components/providers/CreateProviderModal.tsx') + baca('lib/useSubmitProviderBaru.ts');
    expect(src).not.toContain('Primary API Key');
    expect(src).not.toContain("'Kunci API Utama'");
    expect(src).toContain(
      "const finalLabel = accountLabel.trim() || t('penyedia.namaBawaanKunciUtama');",
    );
    expect(baca('lib/bahasa/kamus-id.ts')).toContain(
      "'penyedia.namaBawaanKunciUtama': 'Kunci API Utama',",
    );
    expect(baca('lib/bahasa/kamus-en.ts')).toContain(
      "'penyedia.namaBawaanKunciUtama': 'Primary API Key',",
    );
  });

  it('penjaga: 4 situs nama bawaan di CredentialsTab tetap 4 titik pakai kunci', () => {
    // B-1904 R7 CredentialsTab tahap 1: placeholder pindah ke
    // FormTambahKredensial — penjaga membaca induk + anak, hitungan
    // gabungan tetap 3 rujukan namaBawaanKunciUtama + 1 placeholder.
    const kred = baca('components/providers/CredentialsTab.tsx') + baca('components/providers/FormTambahKredensial.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx');
    // 3 bawaan (:116 useState awal, :307 resetInlineForm, :502
    // cadangan handleCreateKey) + 1 placeholder (:702) = 4 situs —
    // keempatnya TIDAK disentuh. DIPERBARUI B-1236 (Putaran #27):
    // sempat 6 saat definisi formKotor membandingkan label ke
    // literal ini, lalu perbaikan presisi B-1236 mengganti pembanding
    // itu dengan potret label saat form dibuka — situs pembanding
    // hilang dan total kembali 5. DIPERBARUI B-1727 (ronde 1 Neon
    // PR #42): situs ke-5 (salinan init label di onClick tombol
    // header) DILEBUR ke resetInlineForm agar pembuka form inline
    // hanya punya SATU jalur init — literal dan perilakunya sama,
    // total menjadi 4 dengan sengaja, bukan karena string diubah.
    // PR-I3 bagian 2: keempat situs kini titik pakai kunci kamus
    // (3 nama bawaan + 1 placeholder 'penyedia.placeholderKunciUtama'
    // yang nilai id-nya "mis. Kunci API Utama"); literal id tidak
    // lagi hidup di komponen, nilainya dikunci di kamus di atas.
    // PR-I3 (temuan Blacksmith #2): dua situs bawaan kini deskriptor
    // kunci null-state + satu fallback t() saat simpan = 3 rujukan kunci.
    expect(kred.match(/'penyedia\.namaBawaanKunciUtama'/g)?.length).toBe(3);
    expect(kred.match(/t\('penyedia\.placeholderKunciUtama'\)/g)?.length).toBe(1);
    expect(kred).not.toContain('Kunci API Utama');
  });
});

describe('B-1104: "Pembaruan live gagal" menjadi "Pembaruan langsung gagal"', () => {
  it('sumber: banner role="status" Dashboard berbahasa Indonesia', () => {
    const src = baca('pages/Dashboard.tsx');
    expect(src).not.toContain('Pembaruan live gagal');
    expect(src).toContain("t('dasbor.bannerPembaruanGagal', { pesan })");
  });
});

describe('B-1105: nama halaman "Dashboard" menjadi "Dasbor" app-wide', () => {
  // Refaktor UI/UX Des 2026: judul, bilah sisi, navigasi ponsel, dan
  // palet kini diturunkan dari SATU peta navigasi (lib/navigasi) — label
  // Dasbor dikunci di peta itu dan keempat permukaan memakainya.
  it('sumber: judulUntukPath (kanonis <h1> + document.title) memakai "Dasbor"', () => {
    const src = baca('App.tsx');
    expect(src).not.toContain("return 'Dashboard';");
    expect(src).toContain('return terjemah(kunciJudulUntukPath(pathname));');
    expect(baca('lib/navigasi.ts')).toContain("{ id: 'dasbor', path: RUTE.dasbor, label: 'navigasi.dasbor'");
    expect(kamusId['navigasi.dasbor']).toBe('Dasbor');
  });

  it('sumber: nav desktop + nav ponsel + palet memakai "Dasbor"', () => {
    const peta = baca('lib/navigasi.ts');
    expect(peta).not.toContain("'Dashboard'");
    expect(peta).toContain("export const ITEM_BAWAH_PONSEL: IdRute[] = ['dasbor',");
    expect(baca('components/layout/Sidebar.tsx')).toContain('const nama = t(item.label);');
    expect(baca('components/layout/Sidebar.tsx')).not.toContain("{ name: 'Dashboard'");
    expect(baca('components/layout/MobileNav.tsx')).toContain('{t(item.label)}');
    expect(baca('components/layout/MobileNav.tsx')).not.toContain("{ name: 'Dashboard'");
    expect(baca('components/layout/CommandPalette.tsx')).toContain('title: t(nav.label),');
    expect(baca('components/layout/CommandPalette.tsx')).not.toContain("title: 'Dashboard',");
  });

  it('sumber: tombol kembali PageErrorBoundary memakai "Dasbor"', () => {
    const src = baca('components/common/PageErrorBoundary.tsx');
    expect(src).not.toContain('Kembali ke Dashboard');
    expect(src).toContain("aria-label={t('umum.kembaliKeDasborAria')}"); expect(kamusId['umum.kembaliKeDasborAria']).toBe('Kembali ke Dasbor');
    expect(src).toMatch(/>\s*\{t\('umum\.dasbor'\)\}\s*<\/Button>/); expect(kamusId['umum.dasbor']).toBe('Dasbor');
  });

  it('sumber: prosa GlobalErrorBoundary memakai "Dasbor" (bukan nama halaman Inggris)', () => {
    const src = baca('components/common/GlobalErrorBoundary.tsx');
    expect(src).not.toContain('Dashboard dicegah dari crash total');
    expect(src).toContain("t('umum.pengecualianRender')"); expect(kamusId['umum.pengecualianRender']).toContain('Dasbor dicegah dari kegagalan total');
  });
});

describe('B-1106: pesan konfirmasi Users.handleStatus memakai label Indonesia', () => {
  it('sumber: nilai mentah hilang, labelStatusPengguna tampil (seperti toast sesudahnya)', () => {
    const src = baca('pages/Users.tsx');
    expect(src).not.toContain('akan diubah statusnya menjadi ${status}.');
    expect(src).toContain("message: t('pengguna.ubahStatusPesan', { email: u.email, status: labelStatusPengguna(status) })"); expect(kamusId['pengguna.ubahStatusPesan']).toBe('{email} akan diubah statusnya menjadi {status}.');
  });
});

describe('B-1112: 11 tag preset provider Inggris menjadi Indonesia', () => {
  // PR-I3: tag preset kini kunci kamus — nilai id dikunci di kamus,
  // bukan literal di ProviderIcons.
  const nilaiTag = Object.entries(kamusId)
    .filter(([kunci]) => kunci.startsWith('penyedia.preset') && kunci.endsWith('Tag'))
    .map(([, nilai]) => nilai);
  const PADANAN: Array<[string, string]> = [
    ['V3 & R1 Reasoner', 'V3 & R1 Penalar'],
    ['Global Edge Network', 'Jaringan Edge Global'],
    ['Meta Aggregator 100+', 'Agregator Meta 100+'],
    ['GPU Throughput Tinggi', 'GPU Laju Tinggi'],
    ['Open Source Cloud', 'Cloud Sumber Terbuka'],
    ['Sonar Real-Time Web', 'Sonar Web Waktu-Nyata'],
    ['Command R+ & Embeddings', 'Command R+ & Embedding'],
    ['Enterprise Managed Cloud', 'Cloud Terkelola Enterprise'],
    ['Offline / Self-Hosted', 'Luring / Host Sendiri'],
    ['Desktop Server (1234)', 'Server Desktop (1234)'],
    ['High-Throughput GPU', 'GPU Laju Tinggi'],
  ];

  it('nilai kamus: kesebelas tag Inggris hilang, padanan Indonesia tampil', () => {
    for (const [lama, baru] of PADANAN) {
      expect(nilaiTag).not.toContain(lama);
      expect(nilaiTag).toContain(baru);
    }
  });

  it('nilai kamus: tag nama produk/model dipertahankan', () => {
    expect(nilaiTag).toContain('GPT-4o & o3-mini');
    expect(nilaiTag).toContain('Claude 3.7 Sonnet & Opus');
    expect(nilaiTag).toContain('Gemini 2.5 Pro & 2.0 Flash');
    expect(nilaiTag).toContain('Grok-2 & Grok Beta');
  });
});

describe('B-1113: tooltip "icon custom provider" menjadi Indonesia', () => {
  it('sumber: tooltip cabang kustom berbahasa Indonesia', () => {
    const src = baca('components/providers/ProviderCard.tsx');
    expect(src).not.toContain('Klik icon custom provider');
    expect(src).toContain(
      "t('penyedia.ikonKustomTitle')",
    );
  });
});

describe('B-1121: parenthetical "(Open)"/"(Half-Open)" dihapus dari lencana breaker', () => {
  it('sumber: lencana "Terisolasi"/"Uji Coba"/"Normal" tanpa parenthetical', () => {
    const src = baca('components/health/CircuitBreakersPanel.tsx');
    expect(src).not.toContain('(Open)');
    expect(src).not.toContain('(Half-Open)');
    expect(src).toContain("{isTrip ? t('perutean.terisolasi') : isHalf ? t('perutean.ujiCoba') : t('perutean.normal')}"); expect(kamusId['perutean.terisolasi']).toContain('Terisolasi'); expect(kamusId['perutean.ujiCoba']).toContain('Uji Coba'); expect(kamusId['perutean.normal']).toContain('Normal');
  });

  it('render: kartu open menampilkan "Terisolasi" tanpa "(Open)"', () => {
    render(
      <CircuitBreakersPanel
        {...propsDasarBreaker}
        breakers={[BREAKER_OPEN]}
        breakersError={null}
      />,
    );
    expect(screen.getByText('Terisolasi')).toBeInTheDocument();
    expect(screen.queryByText('Terisolasi (Open)')).not.toBeInTheDocument();
  });

  it('render: kartu half-open menampilkan "Uji Coba" tanpa "(Half-Open)"', () => {
    render(
      <CircuitBreakersPanel
        {...propsDasarBreaker}
        breakers={[{ ...BREAKER_OPEN, state: 'half_open' }]}
        breakersError={null}
      />,
    );
    expect(screen.getByText('Uji Coba')).toBeInTheDocument();
    expect(screen.queryByText('Uji Coba (Half-Open)')).not.toBeInTheDocument();
  });
});

describe('B-1122: lencana "Degraded" menjadi "Terdegradasi"', () => {
  it('sumber: "Degraded" hilang, "Terdegradasi" tampil (pasangan "Nominal" tetap)', () => {
    const src = baca('pages/Observability.tsx');
    expect(src).not.toContain("'Degraded'");
    expect(src).toContain("{errorRate > 5 ? t('umum.statusTerdegradasi') : t('observabilitas.nominal')}");
  });
});

describe('B-1125: label kategori filter CLI Inggris menjadi Indonesia, nilai tetap kunci Inggris', () => {
  it('sumber: CATEGORIES tetap kunci Inggris (pencocokan tool.category utuh)', () => {
    const src = baca('pages/CLIIntegrations.tsx');
    for (const kunci of [
      "'Coding Agent'",
      "'Terminal Assistant'",
      "'Local LLM'",
      "'Git Automation'",
      "'Workflow & Prompts'",
      "'DevOps & SRE'",
    ]) {
      expect(src).toContain(kunci);
    }
  });

  it('sumber: peta label kategori bersama (types.ts) memetakan keenam label ke Indonesia', () => {
    // B-1666 putaran 3: peta dipindah ke modul bersama components/cli/types.ts
    // agar kartu alat memakai pemetaan yang sama dengan toolbar filter.
    const src = baca('components/cli/types.ts');
    expect(baca('components/cli/CLIFilterToolbar.tsx')).toContain('labelKategoriCli(cat)');
    // PR-I5: peta kini enum -> kunci kamus; nilai id identik.
    for (const kunci of [
      "'cli.kategoriAgenKoding'",
      "'cli.kategoriAsistenTerminal'",
      "'cli.kategoriLlmLokal'",
      "'cli.kategoriOtomasiGit'",
      "'cli.kategoriAlurKerjaPrompt'",
      "'cli.kategoriDevopsSre'",
    ]) {
      expect(src).toContain(kunci);
    }
  });

  it('render: dropdown menampilkan label Indonesia; memilih "Agen Koding" mengirim nilai "Coding Agent"', () => {
    const setKategori = vi.fn();
    render(
      <CLIFilterToolbar
        mainTab="installed"
        setMainTab={vi.fn()}
        installedCount={5}
        totalCount={11}
        searchQuery=""
        setSearchQuery={vi.fn()}
        selectedCategory="all"
        setSelectedCategory={setKategori}
        categories={[
          'all',
          'Coding Agent',
          'Terminal Assistant',
          'Local LLM',
          'Git Automation',
          'Workflow & Prompts',
          'DevOps & SRE',
        ]}
      />,
    );
    const pemicu = screen.getByText('Semua Kategori').closest('button');
    expect(pemicu).not.toBeNull();
    fireEvent.click(pemicu!);
    expect(screen.getByRole('option', { name: 'Agen Koding' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Asisten Terminal' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'LLM Lokal' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Otomasi Git' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Alur Kerja & Prompt' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'DevOps & SRE' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Coding Agent' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Terminal Assistant' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Agen Koding' }));
    expect(setKategori).toHaveBeenCalledWith('Coding Agent');
  });
});

describe('B-1126: judul halaman "Webhooks" menjadi "Webhook"', () => {
  it('sumber: judulUntukPath + nav memakai "Webhook"', () => {
    const app = baca('App.tsx');
    expect(app).not.toContain("return 'Webhooks';");
    // Refaktor UI/UX Des 2026: judul & menu dari peta navigasi tunggal.
    expect(app).toContain('return terjemah(kunciJudulUntukPath(pathname));');
    const peta = baca('lib/navigasi.ts');
    expect(peta).toContain("{ id: 'webhook', path: RUTE.webhook, label: 'navigasi.webhook', ikon: Webhook,");
    expect(peta).toContain("webhook: '/system/webhooks',");
    expect(kamusId['navigasi.webhook']).toBe('Webhook');
    const sidebar = baca('components/layout/Sidebar.tsx');
    expect(sidebar).not.toContain("{ name: 'Webhooks'");
  });
});

describe('B-1129: label "Target Rule Routing:" menjadi "Target Aturan Perutean:"', () => {
  it('sumber: label Inggris hilang, padanan tampil', () => {
    const src = baca('components/cli/CLIToolCard.tsx');
    expect(src).not.toContain('Target Rule Routing:');
    expect(src).toContain("{config.mode === 'routing' && t('cli.targetAturanPerutean')}"); expect(kamusId['cli.targetAturanPerutean']).toBe('Target Aturan Perutean:');
  });

  it('render: kartu mode routing menampilkan "Target Aturan Perutean:"', () => {
    renderKartu('routing', []);
    bukaKonfigurasi();
    expect(screen.getByText('Target Aturan Perutean:')).toBeInTheDocument();
    expect(screen.queryByText('Target Rule Routing:')).not.toBeInTheDocument();
  });
});

describe('B-1132: varian "Kaskade Combo Cerdas" diselaraskan ke "Failover & Kaskade Combo Cerdas"', () => {
  it('sumber: tooltip + label target memakai prefix kanonis "Failover &"', () => {
    const src = baca('components/cli/CLIToolCard.tsx');
    expect(src).not.toContain('title="Kaskade Combo Cerdas (Hemat/Cepat → Cadangan Unggulan)"');
    expect(src).toContain("title={t('cli.modeComboTitle')}"); expect(kamusId['cli.modeComboTitle']).toBe('Failover & Kaskade Combo Cerdas (Hemat/Cepat → Cadangan Unggulan)');
    expect(src).not.toContain("'Target Kaskade Combo Cerdas:'");
    expect(src).toContain("{config.mode === 'combo' && t('cli.targetCombo')}"); expect(kamusId['cli.targetCombo']).toBe('Target Failover & Kaskade Combo Cerdas:');
  });

  it('render: kartu combo menampilkan tooltip + label target selaras', () => {
    renderKartu('combo', []);
    bukaKonfigurasi();
    expect(screen.getByText('Target Failover & Kaskade Combo Cerdas:')).toBeInTheDocument();
    expect(screen.queryByText('Target Kaskade Combo Cerdas:')).not.toBeInTheDocument();
    const tombolCombo = screen.getByRole('button', { name: '3. Combo' });
    expect(tombolCombo.getAttribute('title')).toBe(
      'Failover & Kaskade Combo Cerdas (Hemat/Cepat → Cadangan Unggulan)',
    );
  });

  it('penjaga: fallback combo B-1088 di types.ts kini kunci kamus PR-I5 (nilai id identik)', () => {
    expect(baca('components/cli/types.ts')).toContain(
      "let description = t('cli.deskripsiComboKaskade');",
    );
  });
});

describe('B-1133: toast "Error tidak diketahui" menjadi "Galat tidak diketahui"', () => {
  it('sumber: fallback galat berbahasa Indonesia', () => {
    const src = baca('pages/CLIIntegrations.tsx');
    expect(src).not.toContain('Error tidak diketahui');
    expect(src).toContain("msg || t('cli.galatTidakDiketahui')"); expect(kamusId['cli.galatTidakDiketahui']).toBe('Galat tidak diketahui');
  });
});

describe('B-1134: aria-label "Breadcrumb" menjadi "Jalur navigasi"', () => {
  it('sumber: landmark remah roti berlabel Indonesia', () => {
    const src = baca('components/layout/Header.tsx');
    expect(src).not.toContain('aria-label="Breadcrumb"');
    expect(src).toContain("aria-label={t('navigasi.jalur')}");
  });
});

describe('B-1135: judul widget error "Command Palette" menjadi "Palet Perintah Cepat"', () => {
  it('sumber: WidgetErrorBoundary palet berjudul Indonesia', () => {
    const src = baca('App.tsx');
    expect(src).not.toContain('<WidgetErrorBoundary title="Command Palette">');
    expect(src).toContain("<WidgetErrorBoundary title={t('palet.judul')}>");
  });
});

describe('B-1136: judul widget error "Feed Permintaan Terbaru" menjadi "Umpan Permintaan Terbaru"', () => {
  it('sumber: WidgetErrorBoundary feed berjudul Indonesia', () => {
    const src = baca('pages/Dashboard.tsx');
    expect(src).not.toContain('title="Feed Permintaan Terbaru"');
    expect(src).toContain("title={t('dasbor.widgetUmpan')}");
  });
});

describe('B-1138/B-1148: placeholder contoh nama auto mengikuti pola generator (keputusan tercatat, diperbarui #23)', () => {
  it('sumber: placeholder tetap mencontohkan pola slug mesin di kedua drawer', () => {
    expect(baca('components/routing/CreateRuleDrawer.tsx')).toContain(
      "placeholder={mode === 'model_only' ? 'direct-gpt4o' : 'combo-gpt4o'}",
    );
    expect(baca('components/routing/EditRuleDrawer.tsx')).toContain(
      "placeholder={editMode === 'model_only' ? 'direct-gpt4o' : 'combo-gpt4o'}",
    );
    // B-1148: "failover-smart-combo" sebagai contoh sudah diganti
    // pola generator — tidak boleh kembali.
    expect(baca('components/routing/CreateRuleDrawer.tsx')).not.toContain(
      'failover-smart-combo',
    );
    expect(baca('components/routing/EditRuleDrawer.tsx')).not.toContain(
      'failover-smart-combo',
    );
    expect(baca('components/routing/CreateRuleDrawer.tsx')).not.toContain('langsung-gpt4o');
    expect(baca('components/routing/CreateRuleDrawer.tsx')).not.toContain('failover-cerdas-kombo');
    expect(baca('components/routing/EditRuleDrawer.tsx')).not.toContain('langsung-gpt4o');
    expect(baca('components/routing/EditRuleDrawer.tsx')).not.toContain('failover-cerdas-kombo');
  });

  it('sumber: generator nama auto tetap memakai slug `direct-` (pasangan placeholder yang dipertahankan)', () => {
    expect(baca('components/routing/CreateRuleDrawer.tsx')).toContain(
      'name: newRule.name || `direct-${modelName.replace',
    );
    expect(baca('components/routing/EditRuleDrawer.tsx')).toContain(
      'name: editRuleForm.name || `direct-${modelName.replace',
    );
  });
});

// ---- Fixture render (pola uiux21-label-mode.spec.tsx /
// CircuitBreakersPanel.fase32.spec.tsx — pustaka asli, tanpa mock) ----

const TOOL: CLITool = {
  id: 'claude-code',
  name: 'Claude Code',
  description: 'CLI uji',
  category: 'cli',
  installed: true,
  supported_modes: ['model_only', 'routing', 'combo'],
  active_mode: 'model_only',
  active_target: '',
  env_vars: {},
  env_var_api_key: 'API_KEY',
  export_snippet: '',
  gateway_supported: true,
};

const MODELS: Model[] = [
  {
    id: 'm-1',
    model_id: 'gpt-5',
    display_name: 'GPT-5',
    capabilities: [],
    enabled: true,
    routing_priority: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as Model,
];

const renderKartu = (
  mode: ToolConfig['mode'],
  dynamicComboOptions: Array<{ value: string; label: string; description: string }>,
) =>
  render(
    <CLIToolCard
      tool={TOOL}
      config={{ mode, target: '', apiKey: '' } satisfies ToolConfig}
      models={MODELS}
      rules={[]}
      dynamicComboOptions={dynamicComboOptions}
      userApiKey=""
      publicBaseURL=""
      isApplying={false}
      successMsg={undefined}
      diag={undefined}
      copiedKey={null}
      onModeChange={vi.fn()}
      onTargetChange={vi.fn()}
      onApiKeyChange={vi.fn()}
      onApply={vi.fn()}
      onTestConnection={vi.fn()}
      onCopy={vi.fn()}
    />,
  );

const bukaKonfigurasi = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Buka konfigurasi target' }));
};

const PROVIDER: Provider = {
  id: 'prov-1',
  name: 'openai-main',
  display_name: 'OpenAI Main',
  kind: 'openai',
  base_url: 'https://api.openai.com/v1',
  enabled: true,
} as unknown as Provider;

const MODEL: Model = {
  id: 'model-uuid-1',
  model_id: 'gpt-5',
  display_name: 'GPT-5',
  capabilities: [],
  enabled: true,
} as unknown as Model;

const BREAKER_OPEN: CircuitBreakerStatus = {
  provider_id: 'prov-1',
  model: 'gpt-5',
  state: 'open',
  failure_count: 9,
  next_probe_at: new Date(Date.now() + 45000).toISOString(),
};

const propsDasarBreaker = {
  providers: [PROVIDER],
  models: [MODEL],
  rules: [],
  isBreakersLoading: false,
  loadBreakers: vi.fn(async () => undefined),
  handleResetBreaker: vi.fn(async () => undefined),
};
