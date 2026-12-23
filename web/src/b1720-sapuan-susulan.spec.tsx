// Batch susulan UI — pengunci 14 butir (B-1707, B-1718, B-1720, B-1721,
// B-1722, B-1723, B-1708-A1/A2, B-1726, B-1727, B-1728, B-1729, B-1730,
// B-1731, B-1732). Setiap asersi menyatakan pola BARU terkunci pada
// berkas produksi dan pola LAMA sudah tiada di permukaan butirnya.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CredentialsTab } from './components/providers/CredentialsTab';
import type { api as ApiClient } from './api/client';
import type { Provider } from './types';
import { kamusId } from './lib/bahasa/kamus-id';

const AKAR = resolve(__dirname);
const baca = (rel: string) => readFileSync(resolve(AKAR, rel), 'utf8');
const hitung = (teks: string, pola: string) => teks.split(pola).length - 1;

const POLA_LANTAI = 'min-h-[44px] sm:min-h-[38px]';

describe('B-1707: footer CreateBudgetDrawer mengikuti konvensi Button md', () => {
  const src = baca('components/budgets/CreateBudgetDrawer.tsx');
  it('kedua tombol footer sm:min-h-[38px]; override 36px punah', () => {
    expect(hitung(src, 'sm:min-h-[38px]')).toBeGreaterThanOrEqual(2);
    expect(src).not.toContain('sm:min-h-[36px]');
  });
});

describe('B-1718: label opsi blokir dipersingkat', () => {
  const src = baca('components/budgets/CreateBudgetDrawer.tsx');
  it("label 'Blokir Permintaan (HTTP 429)'; label panjang punah", () => {
    // PR-I5: label kini kunci kamus; nilai id identik literal lama.
    expect(src).toContain("label: t('anggaran.blokirPermintaanLabel')");
    expect(kamusId['anggaran.blokirPermintaanLabel']).toBe('Blokir Permintaan (HTTP 429)');
    expect(src).not.toContain('Blokir Permintaan (429 Terlalu Banyak Permintaan)');
  });
});

describe('B-1721: ikon label tidak menyusut; label tanpa tabrakan block/flex', () => {
  it('kelima ikon ber-shrink-0; tidak ada label block+flex', () => {
    const rl = baca('components/budgets/CreateRateLimitDrawer.tsx');
    expect(hitung(rl, 'shrink-0')).toBeGreaterThanOrEqual(3);
    const b = baca('components/budgets/CreateBudgetDrawer.tsx');
    expect(b).toContain('ShieldAlert className="w-3.5 h-3.5 shrink-0');
    expect(b).toContain('DollarSign className="w-3.5 h-3.5 shrink-0');
    // Tabrakan block+flex: pola kelas lengkapnya; label/span block
    // TANPA flex di berkas yang sama adalah sah dan dipertahankan.
    // Label kelima (budget-batas-usd :366, ikon DollarSign) terlewat
    // sensus — diperbaiki sebagai bagian keluarga B-1721 yang sama.
    const tabrakan = 'block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5 flex';
    expect(rl).not.toContain(tabrakan);
    expect(b).not.toContain(tabrakan);
  });
  it('ronde 1 Neon: tiga label keluarga yang sama di CreateAPIKeyDrawer + CredentialsTab', () => {
    const k = baca('components/apikeys/CreateAPIKeyDrawer.tsx');
    expect(k).toContain('Clock className="w-3.5 h-3.5 shrink-0');
    expect(k).toContain('DollarSign className="w-3.5 h-3.5 shrink-0');
    expect(k).not.toContain(
      'block text-label font-medium uppercase tracking-wider text-text-muted flex',
    );
    const c = baca('components/providers/FormTambahKredensial.tsx');
    expect(c).toContain('Globe className="w-3 h-3 shrink-0');
    expect(c + baca('components/providers/CredentialsTab.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx')).not.toContain(
      'block text-label font-medium text-text-secondary mb-1 flex',
    );
  });
});

describe('B-1722: CreateAPIKeyDrawer — jarak kotak + 4 input berlantai', () => {
  const src = baca('components/apikeys/CreateAPIKeyDrawer.tsx');
  it('kotak Standar Keamanan space-y-2; tepat 6 elemen berpola lantai (5 input + tombol preset B-1739)', () => {
    expect(src).toContain('p-3 sm:p-5 rounded-xl bg-accent/5 border border-accent/20 text-xs text-text-secondary space-y-2');
    // Hitungan naik 5 → 6 pada sapuan B-1739: tombol preset masa berlaku
    // kini ikut berpola lantai yang sama; bukan pelonggaran — elemen ke-6
    // dikunci tersendiri di b1734-sapuan.spec.ts.
    expect(hitung(src, POLA_LANTAI)).toBe(6);
  });
  it('ronde 1 Neon: prefiks $ di tengah vertikal input 44px', () => {
    expect(src).toContain('top-1/2 -translate-y-1/2 pointer-events-none text-text-muted font-mono">$</span>');
    expect(src).not.toContain('absolute left-3 top-2.5 text-text-muted font-mono">$</span>');
  });
});

describe('B-1723: deskripsi opsi Cakupan dipersingkat', () => {
  const src = baca('components/budgets/CreateRateLimitDrawer.tsx');
  it("deskripsi 'Berlaku agregat untuk seluruh gateway'; kalimat lama punah", () => {
    expect(src).toContain("description: t('anggaran.cakupanGlobalBatasDeskripsi')");
    expect(kamusId['anggaran.cakupanGlobalBatasDeskripsi']).toBe('Berlaku agregat untuk seluruh gateway');
    expect(src).not.toContain('Terapkan ke seluruh gateway secara agregat');
  });
});

describe('B-1708-A1: 4 field SettingsTab berlantai formulir', () => {
  it('tepat 4 kemunculan pola lantai (display-name, base-url, priority, weight)', () => {
    expect(hitung(baca('components/providers/SettingsTab.tsx'), POLA_LANTAI)).toBe(4);
  });
});

describe('B-1708-A2: 2 input CreateRuleDrawer berlantai formulir', () => {
  it('tepat 7 kemunculan pola lantai (nama, deskripsi + 4 Pengaturan Lanjutan + tombol akordeon, ronde 3 PR #56)', () => {
    // Ronde 3 PR #56 temuan #3: tombol akordeon "Pengaturan
    // Lanjutan" ikut berlantai 44/38px (sebelumnya py-1.5 tanpa
    // min-h, terukur 28px) — kemunculan ke-7 pola lantai di berkas.
    expect(hitung(baca('components/routing/CreateRuleDrawer.tsx'), POLA_LANTAI)).toBe(7);
  });
});

describe('B-1726: anti-zoom berakhir di 767px, bukan 768px', () => {
  const src = baca('index.css');
  it('blok anti-zoom memakai max-width: 767px; 768px punah dari berkas', () => {
    expect(src).toContain('@media (max-width: 767px)');
    expect(src).not.toContain('max-width: 768px');
  });
});

describe('B-1729: panel solid menjadi panel samar pola preset', () => {
  it('CreateAPIKeyDrawer: p-3 sm:p-5 + /40; pola lama punah', () => {
    const src = baca('components/apikeys/CreateAPIKeyDrawer.tsx');
    expect(src).toContain('p-3 sm:p-5 rounded-xl bg-bg-surface-2/40');
    expect(src).toContain('p-3 sm:p-5 rounded-xl bg-accent/5');
    expect(src).not.toContain('p-4 rounded-xl bg-bg-surface-2');
    expect(src).not.toContain('p-4 rounded-xl bg-accent/5');
  });
  it('CloudProvisionDrawer: 3 kotak solid menjadi p-3 sm:p-5 + /40', () => {
    const src = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(src).toContain('p-3 sm:p-5 bg-bg-surface-2/40');
    expect(src).toContain('p-3 sm:p-5 bg-bg-surface-1/40');
    expect(src).not.toContain('p-4 bg-bg-surface-2');
    expect(src).not.toContain('p-4 bg-bg-surface-1');
  });
});

describe('B-1727+B-1728: CredentialsTab saat daftar kosong', () => {
  const PROVIDER = {
    id: 'prov-uji',
    name: 'uji-provider',
    display_name: 'Provider Uji',
    kind: 'openai',
    base_url: 'https://api.example.com/v1',
    enabled: true,
    credential_strategy: 'round_robin',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as unknown as Provider;
  const apiStub = {
    credentials: { setEgressPool: vi.fn(async () => ({})) },
    providers: {
      setCredentialStrategy: vi.fn(async () => ({})),
      refreshOAuth: vi.fn(async () => ({})),
      oauthSessionQuota: vi.fn(async () => ({})),
      toggleOAuthSession: vi.fn(async () => ({})),
      deleteOAuthSession: vi.fn(async () => ({})),
    },
  } as unknown as typeof ApiClient;

  it('tombol header Tambah Kunci tersembunyi; CTA keadaan kosong tetap tampil', () => {
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={[]}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Tambah Kunci' })).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Tambah Kunci API Pertama' }),
    ).toBeInTheDocument();
  });
  it('saat gagalMuat: tombol header tetap tampil sebagai satu-satunya jalan tambah (Codex P2)', () => {
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={[]}
        oauthSessions={[]}
        gagalMuat
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Tambah Kunci' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Tambah Kunci API Pertama' }),
    ).not.toBeInTheDocument();
  });
  it('kotak keadaan kosong p-3 sm:p-5', () => {
    expect(baca('components/providers/CredentialsTab.tsx')).toContain(
      'p-3 sm:p-5 rounded-xl border border-dashed',
    );
  });
});

describe('B-1730: label jalur egress memakai Proksi', () => {
  const src = baca('components/providers/FormTambahKredensial.tsx');
  it("label 'Jalur Keluar / Proksi Egress (Opsional)'; frasa Proxy punah dari label", () => {
    expect(src).toContain("t('penyedia.jalurKeluarEgressOpsional')");
    expect(src + baca('components/providers/CredentialsTab.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx')).not.toContain('Jalur Keluar / Proxy Egress');
  });
});

describe('B-1731: layar sukses CloudProvisionDrawer', () => {
  const src = baca('components/egress/CloudProvisionDrawer.tsx');
  it("proksi + menu Penyedia; frasa lama punah", () => {
    expect(src).toContain('egress.jalurBaruAwal'); expect(kamusId['egress.jalurBaruAwal']).toContain('Jalur proksi egress baru');
    expect(src).toContain('egress.langkahAwal'); expect(kamusId['egress.langkahAwal']).toContain('Buka menu '); expect(kamusId['egress.langkahPenyedia']).toContain('Penyedia'); expect(kamusId['egress.langkahTengah']).toContain(', ubah penyedia yang Anda inginkan');
    // Instruksi sukses utuh di konsumen: kunci bersama label
    // pengaturan (B-1845) + potongan akhir kalimat.
    expect(src).toContain("t('penyedia.jalurEgressKeluar')");
    expect(src).toContain('egress.langkahAkhirAwal'); expect(kamusId['egress.langkahAkhirAwal']).toContain(' pada kolom ');
    expect(src).toContain('egress.langkahAkhir');
    expect(src).not.toContain('Jalur proxy egress baru');
    expect(src).not.toContain('<strong>AI Providers</strong>');
  });
});

describe('B-1732: aria-label hapus penyedia', () => {
  const src = baca('components/providers/SettingsTab.tsx');
  it('aria-label "Hapus penyedia"; frasa lama punah', () => {
    expect(src).toContain("aria-label={t('penyedia.hapusPenyediaAria')}");
    expect(src).not.toContain('aria-label="Hapus provider"');
  });
});

describe('B-1720: tab-bar Anggaran satu baris di 390px', () => {
  const src = baca('pages/Budgets.tsx');
  it('wadah membungkus di 320px (satu baris tetap di 390px/desktop); kedua tab 11px ponsel + px-2 + nowrap + ikon shrink-0', () => {
    // Pembaruan sadar penjaga (lebar-konsol 320px, CI e2e-singkat):
    // pola lama tanpa-bungkus + gulir mendatar membuat tab kedua
    // terpotong kanan viewport di 320px (right 361 dari total
    // ~345px) — gulir tidak membuat tombol utuh terlihat. Kini
    // wadah flex-wrap: di 320px tab kedua turun baris utuh
    // (lebar alaminya ~206px + tepi konten 16px jauh di dalam
    // 320px), sedangkan di 390px total 348px < 358px konten
    // sehingga tetap satu baris persis seperti B-1720, dan
    // desktop tidak berubah.
    // Tahap 2 Pantau: Anggaran (Akses) belum migrasi — asersi perilaku saat ini;
    // bentuk final refaktor menyusul pada tahapnya.
    expect(src).toContain('flex flex-wrap border-b border-border/80 gap-2');
    expect(src).not.toContain('flex flex-nowrap overflow-x-auto border-b border-border/80 gap-2');
    expect(hitung(src, 'text-label sm:text-xs')).toBe(2);
    expect(hitung(src, 'px-2 sm:px-4')).toBe(2);
    expect(hitung(src, 'whitespace-nowrap')).toBe(2);
    expect(src).toContain('w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-accent-text');
  });
  it('pengukuran Noto Sans SemiBold: total kedua tab 348px < 358px lebar konten (390px − p-4 main)', () => {
    // Label utuh tanpa elipsis: "Batas Anggaran (USD)" 129,1px +
    // "Batas Laju Trafik (RPM / TPM)" 171,6px pada 11px; + ikon 14px,
    // gap 4px, padding px-2 16px per tab, gap antar-tab 4px = 348px.
    // Pola flex-1/grid TERBUKTI mustahil: tab kedua butuh 191px
    // sementara separuh konten hanya 179px — lebar alami yang dipakai.
    // PR-I5: label tab kini kunci kamus; nilai id identik sehingga
    // pengukuran lebar di atas tetap berlaku kata-per-kata.
    expect(src).toContain("<span>{t('anggaran.tabAnggaran')}</span>");
    expect(kamusId['anggaran.tabAnggaran']).toBe('Batas Anggaran (USD)');
    expect(src).toContain("<span>{t('anggaran.tabBatas')}</span>");
    expect(kamusId['anggaran.tabBatas']).toBe('Batas Laju Trafik (RPM / TPM)');
  });
});

describe('B-1733: footer CreateRateLimitDrawer mengikuti konvensi Button md (ronde 1 Neon)', () => {
  const src = baca('components/budgets/CreateRateLimitDrawer.tsx');
  it('kedua tombol footer sm:min-h-[38px]; override 36px punah', () => {
    expect(hitung(src, 'sm:min-h-[38px]')).toBeGreaterThanOrEqual(2);
    expect(src).not.toContain('sm:min-h-[36px]');
  });
});

describe('B-1727 (ronde 1 Neon): CTA keadaan kosong menginisialisasi form seperti tombol header', () => {
  const src = baca('components/providers/CredentialsTab.tsx');
  it('satu helper bukaFormTambahInline dipakai tombol header + CTA kosong; pemanggil langsung punah', () => {
    expect(hitung(src, 'onClick={bukaFormTambahInline}')).toBe(2);
    expect(src + baca('components/providers/FormTambahKredensial.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx')).not.toContain('onClick={() => setIsAddingKeyInline(true)}');
  });
  it('api_key fallback diselaraskan tiap perubahan (termasuk saat textarea dikosongkan)', () => {
    expect(src).toContain('setNewKeyForm((prev) => ({ ...prev, api_key: res.token }));');
  });

  const ANTI = {
    id: 'prov-antigravity',
    name: 'antigravity',
    display_name: 'Antigravity',
    kind: 'google',
    base_url: 'https://daily-cloudcode-pa.googleapis.com',
    enabled: true,
    credential_strategy: 'round_robin',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as unknown as Provider;
  const apiStubAnti = {
    credentials: { setEgressPool: vi.fn(async () => ({})) },
    providers: {
      setCredentialStrategy: vi.fn(async () => ({})),
      refreshOAuth: vi.fn(async () => ({})),
      oauthSessionQuota: vi.fn(async () => ({})),
      toggleOAuthSession: vi.fn(async () => ({})),
      deleteOAuthSession: vi.fn(async () => ({})),
      oauthExchange: vi.fn(async () => ({ account_email: 'uji@example.com' })),
    },
  } as unknown as typeof ApiClient;

  function renderAnti() {
    render(
      <CredentialsTab
        selectedProvider={ANTI}
        credentials={[]}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStubAnti}
        copyWithFeedback={vi.fn()}
      />,
    );
  }

  it('CTA kosong Antigravity membuka tab authlogin (bukan apikey)', () => {
    renderAnti();
    fireEvent.click(screen.getByRole('button', { name: 'Hubungkan Akun Google Pertama' }));
    // Sub-tab tidak dirender untuk Antigravity, dan input label tidak
    // dirender (label tetap 'Token Sesi Antigravity') — mode dibuktikan
    // dari konten: textarea OAuth tampil, input kunci rahasia
    // (#cred-secret) tidak, tombol submit memakai label hubungkan akun.
    expect(screen.getByLabelText('Salin URL redirect atau kode otorisasi')).toBeInTheDocument();
    expect(screen.queryByLabelText('Kunci Rahasia API *')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Verifikasi & Hubungkan Akun' }),
    ).toBeInTheDocument();
  });

  it('CTA kosong penyedia biasa membuka tab apikey + label awal Kunci API Utama', () => {
    const PROVIDER = {
      id: 'prov-uji',
      name: 'uji-provider',
      display_name: 'Provider Uji',
      kind: 'openai',
      base_url: 'https://api.example.com/v1',
      enabled: true,
      credential_strategy: 'round_robin',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as Provider;
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={[]}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStubAnti}
        copyWithFeedback={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tambah Kunci API Pertama' }));
    expect(
      screen.getByRole('tab', { name: 'Masukkan Kunci API Manual' }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      (screen.getByLabelText('Label Kredensial') as HTMLInputElement).value,
    ).toBe('Kunci API Utama');
  });

  it('tempel URL lalu kosongkan textarea + submit: ditolak galat wajib diisi, token lama TIDAK tersubmit', async () => {
    renderAnti();
    fireEvent.click(screen.getByRole('button', { name: 'Hubungkan Akun Google Pertama' }));
    const area = screen.getByLabelText('Salin URL redirect atau kode otorisasi');
    fireEvent.change(area, { target: { value: 'http://localhost:4567/?code=KODE-LAMA-123' } });
    fireEvent.change(area, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verifikasi & Hubungkan Akun' }));
    expect(
      await screen.findByText('Secret token atau URL redirect / kode otorisasi wajib diisi'),
    ).toBeInTheDocument();
    expect(apiStubAnti.providers.oauthExchange).not.toHaveBeenCalled();
  });
});

describe('B-1727 (ronde 1 Neon, UI #4/#5): lantai + padding form inline CredentialsTab', () => {
  // B-1904 R7 tahap 1: panel strategi di induk, panel form di anak — gabungan.
  const src = baca('components/providers/CredentialsTab.tsx') + baca('components/providers/FormTambahKredensial.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx');
  it('input #cred-label & #cred-secret sm:pointer-fine:min-h-[38px]; sm:min-h-0 punah dari keduanya', () => {
    // Audit tahap 3: penyusutan desktop hanya pointer-fine —
    // tablet sentuh ≥sm mempertahankan lantai 44px.
    expect(hitung(src, 'sm:pointer-fine:min-h-[38px]')).toBeGreaterThanOrEqual(3);
    expect(src).not.toContain('py-1.5 min-h-[44px] sm:min-h-0');
    expect(src).not.toContain('pr-9 min-h-[44px] sm:min-h-0');
  });
  it('kedua sub-tab autentikasi sm:pointer-fine:min-h-[30px]; 28px lama punah dari sub-tab', () => {
    expect(hitung(src, 'min-h-[44px] sm:pointer-fine:min-h-[30px] font-medium')).toBe(2);
    expect(src).not.toContain('min-h-[44px] sm:min-h-[28px] font-medium');
  });
  it('panel strategi + panel form inline p-3 sm:p-5', () => {
    expect(src).toContain('p-3 sm:p-5 rounded-xl border border-border bg-bg-surface-2/60');
    expect(src).toContain('p-3 sm:p-5 rounded-xl border border-accent/40 bg-accent/5');
  });
});

describe('B-1708-A2 (ronde 1 Neon, UI #7): wadah pemilih mode CreateRuleDrawer samar', () => {
  const src = baca('components/routing/CreateRuleDrawer.tsx');
  it('wadah mode bg-bg-surface-2/40; pola solid punah', () => {
    expect(src).toContain('grid grid-cols-2 gap-2 p-1 bg-bg-surface-2/40 border border-border rounded-xl'); // B-1901 gap-2
    expect(src).not.toContain('grid grid-cols-2 gap-2 p-1 bg-bg-surface-2 border border-border rounded-xl');
  });
});

describe('B-1730/B-1731 (ronde 1 Neon): sisa bahasa Inggris CloudProvisionDrawer + SettingsTab + Providers', () => {
  it('CloudProvisionDrawer: proksi/proyek', () => {
    const src = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(src).toContain('egress.urlProksiDisalin'); expect(kamusId['egress.urlProksiDisalin']).toContain('URL proksi berhasil disalin.');
    expect(src).toContain('egress.progresDenoUnggah'); expect(kamusId['egress.progresDenoUnggah']).toContain('Mengunggah skrip streaming proksi ke Deno Edge…');
    expect(src).toContain('egress.urlEndpointProksi'); expect(kamusId['egress.urlEndpointProksi']).toContain('URL Endpoint Proksi:');
    expect(src).toContain('egress.namaProyekDeno'); expect(kamusId['egress.namaProyekDeno']).toContain('Nama Proyek Deno');
    expect(src).not.toContain('URL proxy berhasil disalin.');
    expect(src).not.toContain('Mengunggah skrip streaming proxy');
    expect(src).not.toContain('URL Endpoint Proxy:');
    expect(src).not.toContain('Nama Project Deno');
  });
  it('SettingsTab: penyedia', () => {
    const src = baca('components/providers/SettingsTab.tsx');
    expect(src).toContain("'penyedia.namaTampilanWajib'");
    expect(src).toContain("t('penyedia.mitigasiDeskripsi')");
    expect(src).toContain("t('penyedia.mitigasiDiaktifkan')");
    expect(src).toContain("t('penyedia.mitigasiDimatikan')");
    expect(src).not.toContain('Nama tampilan provider wajib diisi.');
    expect(src).not.toContain('Provider Google biasa');
    expect(src).not.toContain('untuk provider ini');
  });
  it("Providers: tab 'Pengaturan & Proksi'", () => {
    const src = baca('pages/Providers.tsx') + baca('components/providers/DrawerProvider.tsx');
    expect(src).toContain("t('penyedia.tabPengaturanProksi')");
    expect(src).not.toContain('Pengaturan & Proxy');
  });
  it("ubin 'Direct (Tanpa Proxy)' DIPERTAHANKAN (paket sapuan PR #40 + kunci b1670/uiux20/uiux21)", () => {
    const src = baca('components/providers/SettingsTab.tsx');
    expect(src).toContain(">{t('penyedia.langsungDirect')}</span>");
  });
});
