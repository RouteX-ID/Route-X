import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { kamusId } from './lib/bahasa/kamus-id';

// Sapuan backlog B-1807–B-1820 (temuan VL PR #62/#63/#64/#65) —
// pengunci statis per butir: baca sumber produksi dan kunci ejaan
// kelas/teks hasil perbaikan (pola sensus B-1649 / sapuan 7 Des).
const baca = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf-8');

const ruleProviders = baca('src/components/routing/RuleProvidersDrawer.tsx');
const editRule = baca('src/components/routing/EditRuleDrawer.tsx');
const ruleCard = baca('src/components/routing/RuleCard.tsx');
// Refaktor UI/UX Des 2026: panel pemutus pindah ke components/health
// dan tombol Uji Latensi ke kepala Kesehatan Sistem.
const breakers = baca('src/components/health/CircuitBreakersPanel.tsx');
const kesehatan = baca('src/pages/SystemHealth.tsx');
const settingsTab = baca('src/components/providers/SettingsTab.tsx');
const cliToolbar = baca('src/components/cli/CLIApiKeyToolbar.tsx');
const domainTab = baca('src/components/settings/DomainTab.tsx');
const observability = baca('src/pages/Observability.tsx');

describe('Sapuan B-1807–B-1820', () => {
  it('B-1807: kartu item penyedia RuleProvidersDrawer memakai padding p-3 (12px)', () => {
    expect(ruleProviders).toContain('p-3 rounded-lg border transition-all');
    expect(ruleProviders).not.toContain('p-2.5 rounded-lg border transition-all');
  });

  it('B-1808: InputBilangan bobot memenuhi lantai formulir (44px ponsel / 38px desktop)', () => {
    expect(ruleProviders).toContain('py-1.5 min-h-[44px] sm:min-h-[38px]');
  });

  it('B-1809: label Checkbox "Pilih penyedia" diperluas area sentuhnya (px-2 -mx-2)', () => {
    expect(ruleProviders).toContain("aria-label={t('perutean.pilihPenyediaAria'"); expect(ruleProviders).toContain('className="px-2 -mx-2"'); expect(kamusId['perutean.pilihPenyediaAria']).toContain('Pilih penyedia {nama}');
  });

  it('B-1810: tombol Pengaturan Lanjutan EditRuleDrawer setinggi CreateRuleDrawer', () => {
    expect(editRule).toContain('hover:bg-bg-surface-2 transition-colors cursor-pointer min-h-[44px] sm:min-h-[38px]');
  });

  it('B-1811: istilah RuleProvidersDrawer berbahasa Indonesia', () => {
    expect(ruleProviders).toContain('Simpan Penyedia');
    expect(ruleProviders).not.toContain('Simpan Provider');
    expect(ruleProviders).toContain("t('perutean.bobot')"); expect(kamusId['perutean.bobot']).toContain('Bobot:');
    expect(ruleProviders).not.toContain('Bobot (Weight):');
    // Ronde 1 Neon PR #70: tiga pesan pengguna di berkas yang sama
    // juga memakai istilah Inggris — diselaraskan.
    expect(ruleProviders).toContain('perutean.belumDapatSimpanPenyedia'); expect(kamusId['perutean.belumDapatSimpanPenyedia']).toContain('pilihan penyedia belum terukur.');
    expect(ruleProviders).toContain('perutean.penyediaTidakMemetakanDaftar'); expect(kamusId['perutean.penyediaTidakMemetakanDaftar']).toContain('Penyedia berikut tidak memetakan model');
    expect(ruleProviders).toContain('perutean.gagalSimpanPenyedia'); expect(kamusId['perutean.gagalSimpanPenyedia']).toContain('Gagal menyimpan penyedia:');
    expect(ruleProviders).not.toContain('pilihan provider belum terukur.');
    expect(ruleProviders).not.toContain('Provider berikut tidak memetakan model');
    expect(ruleProviders).not.toContain('Gagal menyimpan providers:');
  });

  it('B-1812: RuleCard memakai "Endpoint Virtual:" dan aria breaker memakai "penyedia"', () => {
    expect(ruleCard).toContain('perutean.endpointVirtual'); expect(kamusId['perutean.endpointVirtual']).toContain('Endpoint Virtual:');
    expect(ruleCard).not.toContain('Virtual Endpoint:');
    expect(breakers).toContain('perutean.pulihkanSirkuitAria'); expect(kamusId['perutean.pulihkanSirkuitAria']).toContain('Pulihkan sirkuit untuk penyedia {nama}');
    expect(breakers).not.toContain('Pulihkan sirkuit untuk provider');
  });

  it('B-1813: kartu breaker non-trip memakai permukaan samar bg-bg-surface-2/40', () => {
    // Refaktor UI/UX Des 2026: kartu per breaker diganti baris padat di
    // SATU panel (tanpa panel di dalam panel) — tidak ada lagi
    // permukaan kartu per breaker, samar maupun padat.
    expect(breakers).not.toContain("'bg-bg-surface-2/40 border-border/60'");
    expect(breakers).not.toContain('p-3 sm:p-5 rounded-xl border flex flex-col');
    expect(breakers).toContain('className="mt-3 divide-y divide-border/60 border-t border-border/60"');
  });

  it('B-1814: kotak ringkasan RuleCard memakai permukaan samar bg-bg-surface-1/40', () => {
    // Refaktor UI/UX Des 2026: kotak ringkasan bersarang di dalam kartu
    // dihapus (satu panel per entitas, tanpa panel di dalam panel) —
    // permukaan samar kini HANYA panel kartu itu sendiri.
    expect(ruleCard).toContain('bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5');
    expect(ruleCard).not.toContain('bg-bg-surface-1/40 border border-border/50');
    expect(ruleCard).not.toContain('rounded-lg bg-bg-surface-2/60 border border-border');
  });

  it('B-1815: label SettingsTab memakai "Prioritas Perutean"', () => {
    expect(settingsTab).toContain(">{t('penyedia.prioritasPerutean')}</label>");
    expect(settingsTab).toContain("ariaLabel={t('penyedia.prioritasPerutean')}");
    expect(settingsTab).not.toContain('Prioritas Routing');
  });

  it('B-1816: tombol pemilih kunci CLI 44px di ponsel, 28px di desktop', () => {
    expect(cliToolbar).toContain('min-h-[44px] sm:pointer-fine:min-h-[28px] rounded text-label font-mono');
  });

  it('B-1817: tombol uji latensi Observability bernama "Uji Latensi", tegas berbeda dari "Uji Langsung Gateway"', () => {
    expect(kesehatan).toContain("t('observabilitas.ujiLatensi')");
    expect(kesehatan).toContain("aria-label={t('observabilitas.ujiLatensiAria')}");
    expect(observability).not.toContain("aria-label={t('observabilitas.ujiLatensiAria')}");
  });

  it('B-1818: tombol aksi header Observability berukuran md (38px desktop)', () => {
    // Ronde 1 Neon PR #70: pengunci awal hanya memeriksa aria-label
    // (duplikat B-1817) dan tidak membuktikan size — kini regex
    // mengunci size="md" tepat sebelum aria-label tiap tombol.
    expect(observability).toMatch(/size="md"[\s\S]{0,300}aria-label=\{t\('observabilitas\.segarkanAria'\)\}/);
    expect(kesehatan).toMatch(/size="md"[\s\S]{0,300}aria-label=\{t\('observabilitas\.ujiLatensiAria'\)\}/);
    expect(kesehatan).not.toContain('aria-label="Uji latensi langsung gateway"');
  });

  it('B-1819: tautan URL publik DomainTab 44px di ponsel, 28px di desktop', () => {
    expect(domainTab).toContain('min-h-[44px] sm:min-h-[28px] font-semibold truncate');
  });

  it('B-1820: label DomainTab memakai "URL Dasar Endpoint:"', () => {
    // Ronde 1 Neon PR #70: selaras label SettingsTab:253.
    // PR-I5: label kini kunci kamus; nilai id identik literal lama.
    expect(domainTab).toContain("t('pengaturan.urlDasarEndpoint')");
    expect(kamusId['pengaturan.urlDasarEndpoint']).toBe('URL Dasar Endpoint:');
    expect(domainTab).not.toContain('Base URL Endpoint:');
    expect(domainTab).not.toContain('Endpoint URL Dasar:');
  });
});
