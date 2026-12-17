import { kamusId } from './lib/bahasa/kamus-id';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ToastProvider } from './context/ToastContext';
import { PageErrorBoundary } from './components/common/PageErrorBoundary';
import { CreateRuleDrawer } from './components/routing/CreateRuleDrawer';
import { CreateBudgetDrawer } from './components/budgets/CreateBudgetDrawer';
import { CreateAPIKeyDrawer } from './components/apikeys/CreateAPIKeyDrawer';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #21 — MR-2 (B-1085, B-1091, B-1092, B-1094, B-1098, B-1100):
// Bahasa permukaan — sisa frasa Inggris di empty-state, opsi Select
// egress, judul drawer/boundary, dan placeholder contoh nama.
// Spec pengunci ditulis MERAH-DULU di atas basis fad439b0: sensus sumber
// (pola uiux20-bahasa.spec.tsx: frasa Inggris lama hilang, padanan
// Indonesia tampil) + render komponen dengan pustaka ASLI —
// FocusTrap-react asli lewat Drawer/Modal dan ToastProvider asli —
// TANPA vi.mock apa pun di berkas ini.
//
// Batas yang TIDAK disentuh ikut dikunci sebagai penjaga:
// - Ubin "Direct (Tanpa Proxy)" (terglos, uiux20-bahasa.spec.tsx:130-132).
// - Nama produk "Cursor IDE" di placeholder nama kunci ("OpenWebUI"
//   ikut terdaftar dulu; W10-02 mempersingkat daftar contohnya —
//   lihat catatan di uji penjaga di bawah).
// - "Failover" / "event" (istilah teknis yang dipertahankan Lane 4).
// - Deskripsi opsi modal "Koneksi langsung dari server atau pool bawaan
//   provider" (sudah Indonesia; hanya deskripsi CredentialsTab yang
//   diperbaiki).

describe('B-1085: deskripsi empty-state RoutingRules berbahasa Indonesia', () => {
  it('"Passthrough"/"Cascade" hilang, "Terusan"/"Kaskade" tampil; "Failover multi-penyedia" tetap', () => {
    const src = baca('pages/RoutingRules.tsx');
    expect(src).not.toContain('Passthrough langsung 1:1 ke upstream');
    expect(src).not.toContain('Cascade hemat biaya');
    // Hanya dua kata yang berubah — sisanya kalimat yang sama.
    expect(src).toContain('perutean.konfigurasiPertama'); expect(kamusId['perutean.konfigurasiPertama']).toContain('Konfigurasikan aturan perutean pertama: Terusan langsung 1:1, Failover multi-penyedia otomatis, atau Kaskade hemat biaya.');
  });
});

describe('B-1091: deskripsi empty-state Providers — "custom" menjadi "kustom"', () => {
  it('"server AI custom" hilang, "server AI kustom" tampil', () => {
    const src = baca('pages/Providers.tsx');
    expect(src).not.toContain('server AI custom');
    expect(src).toContain(
      "t('penyedia.kosongDeskripsi')",
    );
  });
});

describe('B-1092: opsi egress "Direct" telanjang menjadi "Langsung"', () => {
  it('placeholder + label "Ikuti Provider / Direct (Bawaan)" menjadi "Ikuti Penyedia / Langsung (Bawaan)" di kedua berkas', () => {
    // B-1904 R7 tahap 3: field registrasi + egress + pengaturan
    // lanjutan pindah ke FieldRegistrasiProvider.tsx — penjaga
    // membaca induk + anak, assertion sama (negatif + hitungan
    // gabungan tetap menjangkau keduanya).
    const modal = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/FieldRegistrasiProvider.tsx');
    expect(modal).not.toContain('Ikuti Provider / Direct (Bawaan)');
    // Modal: 1 placeholder + 1 label opsi.
    expect(modal.split("t('penyedia.ikutiPenyediaLangsung')").length - 1).toBe(2);
    // B-1904 R7 tahap 1+2+3: 2 situs per anak (3 anak) — hitungan gabungan tetap 6.
    const kred = baca('components/providers/CredentialsTab.tsx') + baca('components/providers/FormTambahKredensial.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx');
    expect(kred).not.toContain('Ikuti Provider / Direct (Bawaan)');
    // Gabungan 3 anak: 3 placeholder + 3 label opsi.
    expect(kred.split("t('penyedia.ikutiPenyediaLangsung')").length - 1).toBe(6);
  });

  it('deskripsi opsi CredentialsTab "direct outbound" menjadi "koneksi langsung"', () => {
    const kred = baca('components/providers/FormTambahKredensial.tsx');
    expect(kred + baca('components/providers/CredentialsTab.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx')).not.toContain('direct outbound');
    expect(kred).toContain(
      "t('penyedia.ikutiPenyediaDeskripsiKred')",
    );
  });

  it('batas: deskripsi opsi modal yang sudah Indonesia TIDAK berubah', () => {
    // B-1904 R7 tahap 3: field registrasi + egress + pengaturan
    // lanjutan pindah ke FieldRegistrasiProvider.tsx — penjaga
    // membaca induk + anak, assertion sama (negatif + hitungan
    // gabungan tetap menjangkau keduanya).
    const modal = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/FieldRegistrasiProvider.tsx');
    expect(modal).toContain("t('penyedia.ikutiPenyediaDeskripsiModal')");
  });
});

describe('B-1094: parenthetical Inggris pada judul dihapus', () => {
  it('CreateRuleDrawer: "(Routing Rule)" hilang dari judul', () => {
    const src = baca('components/routing/CreateRuleDrawer.tsx');
    expect(src).not.toContain('(Routing Rule)');
    expect(src).toContain('perutean.buatAturanJudul'); expect(kamusId['perutean.buatAturanJudul']).toContain('Buat Aturan Perutean Cerdas');
  });

  it('App + PageErrorBoundary: "Masuk (Login)" menjadi "Masuk" di semua situs', () => {
    const app = baca('App.tsx');
    expect(app).not.toContain('Masuk (Login)');
    expect(app).toContain('pageName="Masuk"');
    const boundary = baca('components/common/PageErrorBoundary.tsx');
    expect(boundary).not.toContain('Masuk (Login)');
    // Logika pra-autentikasi (A12: sembunyikan pesan/stack mentah)
    // membandingkan nama persis App.tsx — ikut diperbarui, bukan dihapus.
    expect(boundary).toContain("pageName === 'Masuk'");
    expect(boundary).toContain("pageName === 'Ganti Kata Sandi'");
  });

  it('render: PageErrorBoundary "Masuk" merender judul tanpa "(Login)"', () => {
    const galatAsli = console.error;
    console.error = () => {};
    try {
      const Bomb = () => {
        throw new Error('uji-boundary');
      };
      render(
        <PageErrorBoundary pageName="Masuk">
          <Bomb />
        </PageErrorBoundary>,
      );
      // Pra-autentikasi (isPreAuthPage kini membandingkan 'Masuk'):
      // judul dirender sebagai <h1> di dalam <main> pra-shell (B-1038).
      expect(
        screen.getByRole('heading', { level: 1, name: 'Gagal Memuat Halaman Masuk' }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/\(Login\)/)).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Coba muat ulang halaman Masuk' }),
      ).toBeInTheDocument();
    } finally {
      console.error = galatAsli;
    }
  });

  it('render: CreateRuleDrawer terbuka berjudul "Buat Aturan Perutean Cerdas" tanpa "(Routing Rule)"', () => {
    render(
      <ToastProvider>
        <CreateRuleDrawer
          isOpen={true}
          onClose={() => {}}
          models={[]}
          providers={[]}
          onSuccess={() => {}}
        />
      </ToastProvider>,
    );
    expect(
      screen.getByRole('heading', { level: 2, name: 'Buat Aturan Perutean Cerdas' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Routing Rule/)).not.toBeInTheDocument();
  });
});

describe('B-1098: deskripsi empty-state Webhooks — "real-time" menjadi "waktu-nyata"', () => {
  it('"event real-time" hilang, "event waktu-nyata" tampil; "event" dipertahankan', () => {
    const src = baca('pages/Webhooks.tsx');
    expect(src).not.toContain('event real-time');
    // PR-I5: deskripsi kini kunci kamus; nilai id identik literal lama.
    expect(src).toContain("description={t('webhook.belumAdaDeskripsi')}");
    expect(kamusId['webhook.belumAdaDeskripsi']).toBe(
      'Kirim event waktu-nyata (failover penyedia, pelanggaran kuota, perubahan kredensial) ke tujuan preset Discord, Telegram, atau Slack — atau ke endpoint HTTP/HTTPS kustom — secara otomatis.',
    );
  });
});

describe('B-1100: placeholder contoh nama berbahasa Inggris menjadi Indonesia', () => {
  it('ketiga placeholder Inggris hilang, padanan Indonesia tampil', () => {
    const kred = baca('components/providers/FormTambahKredensial.tsx');
    expect(kred + baca('components/providers/CredentialsTab.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx')).not.toContain('Primary API Key');
    expect(kred).toContain("t('penyedia.placeholderKunciUtama')");
    const anggaran = baca('components/budgets/CreateBudgetDrawer.tsx');
    expect(anggaran).not.toContain('Budget Bulanan Tim Internal');
    expect(anggaran).toContain("placeholder={t('anggaran.namaAnggaranPlaceholder')}");
    expect(kamusId['anggaran.namaAnggaranPlaceholder']).toBe('Anggaran Bulanan Tim Internal');
    const kunci = baca('components/apikeys/CreateAPIKeyDrawer.tsx');
    expect(kunci).not.toContain('Backend Production');
    // W10-02 (Polesan #10): daftar contoh dipersingkat menjadi satu
    // nama produk — string panjangnya terpotong parah di ponsel 390
    // (392 vs 292px). Asersi B-1100 diselaraskan ke string baru;
    // larangan bentuk Inggrisnya utuh.
    expect(kunci).toContain("t('kunciApi.placeholderNamaKunci')");
    expect(kunci).not.toContain('Contoh: Cursor IDE, Backend Produksi, OpenWebUI');
  });

  it('render: CreateBudgetDrawer memakai placeholder "Anggaran Bulanan Tim Internal"', () => {
    render(
      <ToastProvider>
        <CreateBudgetDrawer
          isOpen={true}
          onClose={() => {}}
          onSubmit={() => {}}
          apiKeys={[]}
          models={[]}
        />
      </ToastProvider>,
    );
    expect(
      screen.getByPlaceholderText('Anggaran Bulanan Tim Internal'),
    ).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText('Budget Bulanan Tim Internal'),
    ).not.toBeInTheDocument();
  });

  it('render: CreateAPIKeyDrawer memakai placeholder "Contoh: Cursor IDE"', () => {
    render(
      <ToastProvider>
        <CreateAPIKeyDrawer
          isOpen
          onClose={() => {}}
          onSubmit={async () => {}}
        />
      </ToastProvider>,
    );
    // W10-02: placeholder kini string pendeknya; bentuk panjang lama
    // (Indonesia maupun Inggris) tidak boleh tampil lagi.
    expect(
      screen.getByPlaceholderText('Contoh: Cursor IDE'),
    ).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText('Contoh: Cursor IDE, Backend Produksi, OpenWebUI'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText('Contoh: Cursor IDE, Backend Production, OpenWebUI'),
    ).not.toBeInTheDocument();
  });
});

describe('Batas MR-2 (penjaga): yang dinyatakan TIDAK disentuh tetap ada', () => {
  it('ubin "Direct (Tanpa Proxy)" (terglos) TIDAK diubah', () => {
    const src = baca('components/providers/SettingsTab.tsx');
    expect(src).toContain(">{t('penyedia.langsungDirect')}</span>");
  });

  it('nama produk "Cursor IDE" dipertahankan di placeholder', () => {
    // PR-I3 bagian 2: nilai placeholder hidup di kamus id.
    const src = baca('lib/bahasa/kamus-id.ts');
    expect(src).toContain('Cursor IDE');
    // "OpenWebUI" dulu ikut dijaga di sini, tetapi W10-02 (Polesan
    // #10) mempersingkat daftar contoh placeholder menjadi satu nama
    // produk demi lebar ponsel — penghapusan itu disengaja dan
    // terdokumentasi di polesan-batch-w10.spec.tsx, bukan pelonggaran
    // penjaga nama produk (nama yang tersisa tetap tidak diterjemahkan).
  });
});
