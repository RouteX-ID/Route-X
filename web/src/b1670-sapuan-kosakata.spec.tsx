// b1670-sapuan-kosakata.spec.tsx — sensus pengunci PR Sapuan Kosakata
// (keluarga B-1670: B-1709, B-1711, B-1713, B-1715, B-1717, B-1724 +
// penanda tiket). Mengunci 31 string terlihat yang diterjemahkan /
// disamakan dari main fa175d2, plus pencabutan penanda tiket
// (B-149)/(B-154) dari deskripsi katalog CLI sisi Go.
//
// Yang SENGAJA dipertahankan (butir C penugasan) dan TIDAK diuji
// hilang di sini: "Kirim event waktu-nyata" (Webhooks.tsx:632),
// "Direct (Tanpa Proxy)" (SettingsTab.tsx:341), "Unary HTTP",
// "Goroutines", "A Record", "Power Dev", label "Client", singkatan
// RPM/TPM/RPS/USD, dan nama protokol/field teknis Proxy
// ("HTTP Proxy", "HTTPS Proxy", "SOCKS5 Proxy", "Proxy URL",
// "Protokol Proxy"). Judul drawer "Tambah/Ubah Pool Proxy Egress"
// juga dipertahankan sebagai nama fitur (terkunci b1677).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const baca = (rel: string) =>
  readFileSync(join(process.cwd(), 'src', rel), 'utf8');

describe('B-1670: sapuan kosakata — string baru tampil, string lama hilang', () => {
  it('CredentialsTab: Kunci API', () => {
    const src = baca('components/providers/CredentialsTab.tsx');
    expect(src).toContain('Tambah Kunci API Pertama');
    expect(src).toContain('Kunci API Reguler (');
    expect(src).toContain('Masukkan Kunci API Manual');
    expect(src).not.toContain('Tambah API Key Pertama');
    expect(src).not.toContain('API Key Reguler');
    expect(src).not.toContain('Masukkan API Key Manual');
  });

  it('CloudProvisionDrawer: Analitik + dasbor', () => {
    const src = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(src).toContain('Kumpulkan Log & Analitik di Cloudflare');
    expect(src).toContain('URL dasbor Cloudflare');
    expect(src).not.toContain('Kumpulkan Log & Analytics di Cloudflare');
    expect(src).not.toContain('URL dashboard Cloudflare');
  });

  it('CreateAPIKeyDrawer: batas henti otomatis', () => {
    const src = baca('components/apikeys/CreateAPIKeyDrawer.tsx');
    expect(src).toContain('batas henti otomatis dan notifikasi peringatan 80%');
    expect(src).not.toContain('hard-stop 80%');
  });

  it('Webhooks: Rahasia + Langganan Peristiwa', () => {
    const src = baca('pages/Webhooks.tsx');
    expect(src).toContain("'Rahasia *'");
    expect(src).toContain('Rahasia (kosongkan bila tidak dirotasi)');
    expect(src).toContain('Langganan Peristiwa');
    expect(src).toContain('berlangganan semua peristiwa.');
    expect(src).toContain('Rahasia wajib diisi: payload webhook selalu ditandatangani dengan rahasia ini.');
    expect(src).not.toContain("'Secret *'");
    expect(src).not.toContain('Langganan Event');
    expect(src).not.toContain('Secret wajib diisi');
  });

  it('CLIToolCard: 2. Perutean', () => {
    const src = baca('components/cli/CLIToolCard.tsx');
    expect(src).toContain('2. Perutean');
    expect(src).not.toContain('2. Routing');
  });

  it('Egress + ProviderCard + SettingsTab: proksi (kata benda umum)', () => {
    const egress = baca('pages/Egress.tsx');
    expect(egress).toContain('Kelola pool proksi keluar');
    expect(egress).toContain('Belum Ada Pool Proksi Egress');
    expect(egress).toContain('Tambahkan proksi keluar');
    expect(egress).not.toContain('Kelola pool proxy keluar');
    expect(egress).not.toContain('Belum Ada Pool Proxy Egress');
    expect(egress).not.toContain('Tambahkan proxy keluar');
    const kartu = baca('components/providers/ProviderCard.tsx');
    expect(kartu).toContain('Langsung (Tanpa Proksi)');
    const pengaturan = baca('components/providers/SettingsTab.tsx');
    expect(pengaturan).toContain('Langsung (Tanpa Proksi)');
    // Nama protokol/field teknis dipertahankan.
    expect(pengaturan).toContain('Direct (Tanpa Proxy)');
  });

  it('belum bertarif (bukan "belum berharga")', () => {
    expect(baca('components/dashboard/PerformanceMetricsRibbon.tsx')).toContain('permintaan belum bertarif');
    expect(baca('pages/Observability.tsx')).toContain('permintaan belum bertarif');
    expect(baca('components/dashboard/PerformanceMetricsRibbon.tsx')).not.toContain('belum berharga');
    expect(baca('pages/Observability.tsx')).not.toContain('belum berharga');
  });

  it('Circuit Breaker menjadi Pemutus Sirkuit (keluarga disamakan)', () => {
    for (const rel of [
      'components/routing/CreateRuleDrawer.tsx',
      'components/routing/EditRuleDrawer.tsx',
    ]) {
      const src = baca(rel);
      expect(src).toContain('Pemutus Sirkuit');
      expect(src).not.toContain('Circuit Breaker');
    }
    const aturan = baca('pages/RoutingRules.tsx');
    expect(aturan).toContain("title: 'Setel Ulang Pemutus Sirkuit'");
    expect(aturan).not.toContain('Setel Ulang Circuit Breaker');
  });

  it('ModelsTab: badge Standar', () => {
    const src = baca('components/providers/ModelsTab.tsx');
    expect(src).toContain("let context = 'Standar';");
    expect(src).not.toContain("let context = 'Standard';");
  });

  it('RateLimit/Budget: Permintaan + Gateway Global', () => {
    const batas = baca('components/budgets/CreateRateLimitDrawer.tsx');
    expect(batas).toContain('Permintaan / Menit (RPM)');
    expect(batas).toContain('Permintaan / Detik (Burst RPS)');
    expect(batas).toContain('Gateway Global');
    expect(batas).not.toContain('Req / Menit');
    expect(batas).not.toContain('Req / Detik');
    expect(batas).not.toContain('Global Gateway');
    expect(baca('components/budgets/CreateBudgetDrawer.tsx')).toContain('Gateway Global');
    expect(baca('components/budgets/CreateBudgetDrawer.tsx')).not.toContain('Global Gateway');
    const util = baca('components/budgets/utils.ts');
    expect(util).toContain('Gateway Global');
    expect(util).not.toContain('Global Gateway');
  });

  it('Client: badge inference tampil sebagai Inferensi (data scopes tidak diubah)', () => {
    const src = baca('pages/Client.tsx');
    expect(src).toContain("s === 'inference' ? 'Inferensi'");
    // Nilai data mentah tetap 'inference' saat membuat kunci.
    expect(src).toContain("['inference', 'models:read']");
  });

  it('DomainTab: Jenis Record; Budgets: jendela geser Redis', () => {
    const domain = baca('components/settings/DomainTab.tsx');
    expect(domain).toContain('Jenis Record');
    expect(domain).not.toContain('Tipe Record');
    const anggaran = baca('pages/Budgets.tsx');
    expect(anggaran).toContain('terdistribusi melalui jendela geser Redis');
    expect(anggaran).not.toContain('sliding-window');
  });

  it('tools.go: deskripsi katalog CLI berbahasa Indonesia, tanpa penanda tiket', () => {
    const src = readFileSync(
      join(process.cwd(), '..', 'internal', 'cliconfig', 'tools.go'),
      'utf8',
    );
    for (const baru of [
      'Asisten coding terminal sumber terbuka dengan dukungan banyak penyedia model AI.',
      'Perkakas pair programming AI di terminal yang langsung menyunting dan meng-commit kode ke git.',
      'Agen developer sumber terbuka dari Block untuk mengotomatisasi pekerjaan rekayasa perangkat lunak.',
      'Asisten CLI resmi GitHub untuk menjelaskan perintah shell dan membantu perintah git.',
      'CLI coding agentic resmi OpenAI yang berjalan lokal di terminal.',
      'Agen coding CLI resmi xAI dengan mode TUI dan headless.',
      'CLI coding agentic sumber terbuka dari tim Qwen (Alibaba) untuk terminal.',
      'Agen coding terminal dari Charm dengan dukungan banyak penyedia model.',
      'Agen otonom sumber terbuka dari Nous Research dengan perangkat terminal dan memori persisten.',
      'CLI coding agent sumber terbuka dari tim Cline untuk terminal dan CI.',
    ]) {
      expect(src).toContain(baru);
    }
    expect(src).not.toContain('(B-149)');
    expect(src).not.toContain('(B-154)');
    expect(src).not.toContain('Terminal coding assistant opensource');
    expect(src).not.toContain('AI pair programming tool');
  });
});
