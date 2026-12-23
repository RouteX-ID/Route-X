import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Pengunci sapuan B-1734 + B-1735 + B-1738 + B-1739 + B-1740
// (ronde 1) dan tindak lanjut ronde 1 Neon pada PR #47 (ronde 2).
// Kelimanya temuan permukaan kecil dari Tinjauan UI Rinci dan
// Verifikasi Live Neon (PR #41/#42/#43) yang dicatat sebagai antrean
// sapuan: ikon subnav Pengaturan menyusut, wadah pemilih mode
// EditRuleDrawer solid, metadata build diagnostics kosong, tombol
// preset masa berlaku di bawah lantai sentuh formulir, dan tombol
// header "Tambah Kunci" yang tingginya tidak deterministik.
// Sapuan lanjutan B-1850 + B-1853 (padding kartu kredensial —
// penjaga rendernya di CredentialsTab.spec.tsx — dan lantai primer
// formulir 38px desktop tombol kredensial).
// Sensus teks sumber: kelas/penanda persis yang menjadi perbaikan
// dikunci supaya tidak mundur diam-diam.
//
// Akar dibaca dari __dirname (bukan process.cwd()) supaya spec tetap
// jalan bila Vitest dipanggil dari root repo — temuan Arahan #1 ronde 1.
const AKAR_WEB = resolve(__dirname, '..');
const AKAR_REPO = resolve(__dirname, '..', '..');
const bacaWeb = (relatif: string): string =>
  readFileSync(join(AKAR_WEB, 'src', relatif), 'utf8');
const bacaRepo = (relatif: string): string =>
  readFileSync(join(AKAR_REPO, relatif), 'utf8');
const hitung = (teks: string, pola: string): number =>
  teks.split(pola).length - 1;

describe('sapuan B-1734 — ikon subnav Pengaturan tidak menyusut (Settings.tsx)', () => {
  const sumber = bacaWeb('pages/Settings.tsx');

  // Refaktor UI/UX Des 2026: subnav kini satu peta TAB_PENGATURAN —
  // kelima ikon dirender lewat satu elemen <Ikon> berkelas shrink-0,
  // warnanya netral (bukan aksen; warna hanya untuk status dan aksi).
  it('kelima ikon subnav terdaftar dan dirender dengan shrink-0', () => {
    for (const ikon of ['Globe', 'Zap', 'Database', 'Sliders', 'Languages']) {
      expect(sumber).toContain(`Ikon: ${ikon},`);
    }
    expect(sumber).toContain('<Ikon className={`w-4 h-4 shrink-0 ${');
  });

  it('tidak ada ikon w-4 h-4 tanpa shrink-0 maupun ikon subnav beraksen', () => {
    expect(sumber).not.toContain('className="w-4 h-4 text-accent-text"');
    expect(sumber).not.toContain('w-4 h-4 shrink-0 text-accent-text');
  });
});

describe('sapuan B-1735 — wadah pemilih mode EditRuleDrawer samar /40', () => {
  it('EditRuleDrawer sejajar CreateRuleDrawer: bg-bg-surface-2/40', () => {
    const edit = bacaWeb('components/routing/EditRuleDrawer.tsx');
    const buat = bacaWeb('components/routing/CreateRuleDrawer.tsx');
    const wadah =
      'grid grid-cols-2 gap-2 p-1 bg-bg-surface-2/40 border border-border rounded-xl';
    expect(edit).toContain(wadah);
    expect(buat).toContain(wadah);
    expect(edit).not.toContain(
      'grid grid-cols-2 gap-2 p-1 bg-bg-surface-2 border border-border rounded-xl',
    );
  });
});

describe('sapuan B-1739 — tombol preset masa berlaku menyentuh lantai formulir', () => {
  it('preset CreateAPIKeyDrawer min-h 44px ponsel / 38px desktop', () => {
    const sumber = bacaWeb('components/apikeys/CreateAPIKeyDrawer.tsx');
    expect(sumber).toContain(
      'py-2 px-1 min-h-[44px] sm:pointer-fine:min-h-[38px] text-label font-medium rounded-nav',
    );
  });
});

describe('sapuan B-1740 — tombol header "Tambah Kunci" deterministik', () => {
  // B-1853: tombol primer formulir desktop 38px (dulu 30px).
  it('CredentialsTab: min-h eksplisit + whitespace-nowrap + shrink-0', () => {
    const sumber = bacaWeb('components/providers/CredentialsTab.tsx');
    expect(sumber).toContain(
      'px-2.5 py-1.5 min-h-[44px] sm:min-h-[38px] whitespace-nowrap shrink-0 rounded-lg bg-accent',
    );
  });
});

describe('sapuan B-1853 — tombol keadaan kosong "Tambah Kunci API Pertama" berlantai primer', () => {
  // Tombol keadaan kosong juga berlantai primer formulir 44px ponsel /
  // 38px desktop (bukan bawaan size="sm" Button 30px desktop).
  it('CredentialsTab keadaan kosong: min-h 44px ponsel / 38px desktop', () => {
    const sumber = bacaWeb('components/providers/CredentialsTab.tsx');
    expect(sumber).toContain('className="min-h-[44px] sm:min-h-[38px]"');
  });
});

describe('sapuan B-1738 — metadata build terisi lewat -ldflags', () => {
  it('Makefile meneruskan main.commit + main.builtAt', () => {
    const makefile = bacaRepo('Makefile');
    expect(makefile).toContain('-X main.commit=$(COMMIT)');
    expect(makefile).toContain('-X main.builtAt=$(BUILT_AT)');
    expect(makefile).toContain('BUILT_AT ?=');
  });

  it('Dockerfile menerima + meneruskan COMMIT dan BUILT_AT', () => {
    const dockerfile = bacaRepo('Dockerfile');
    expect(dockerfile).toContain('ARG COMMIT=unknown');
    expect(dockerfile).toContain('ARG BUILT_AT=unknown');
    expect(dockerfile).toContain('-X main.commit=${COMMIT}');
    expect(dockerfile).toContain('-X main.builtAt=${BUILT_AT}');
  });

  it('jalur build resmi lain ikut meneruskan metadata (ronde 2)', () => {
    const compose = bacaRepo('docker-compose.yml');
    expect(compose).toContain('COMMIT: ${COMMIT:-unknown}');
    expect(compose).toContain('BUILT_AT: ${BUILT_AT:-unknown}');
    const deploy = bacaRepo('deploy.sh');
    expect(deploy).toContain('export COMMIT BUILT_AT');
    const install = bacaRepo('install-native.sh');
    expect(install).toContain('-X main.commit=${CAP_KOMIT}');
    expect(install).toContain('-X main.builtAt=${CAP_WAKTU}');
    const pipeline = bacaRepo('.github/workflows/ci.yml');
    expect(pipeline).toContain('--build-arg COMMIT="$(git rev-parse --short HEAD');
    expect(pipeline).toContain('--build-arg BUILT_AT="$(date -u');
  });
});

describe('ronde 2 — paritas EditRuleDrawer terhadap CreateRuleDrawer', () => {
  it('keenam input formulir EditRuleDrawer berlantai 44px/38px', () => {
    const edit = bacaWeb('components/routing/EditRuleDrawer.tsx');
    expect(
      hitung(
        edit,
        'w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2',
      ),
    ).toBe(6);
    expect(edit).not.toContain('className="w-full px-3 py-2 bg-bg-surface-2');
  });

  it('ikon akordeon EditRuleDrawer membawa shrink-0', () => {
    const edit = bacaWeb('components/routing/EditRuleDrawer.tsx');
    expect(edit).toContain(
      '<Settings className="w-3.5 h-3.5 shrink-0 text-text-muted"',
    );
    expect(edit).toContain(
      '<ChevronUp className="w-4 h-4 shrink-0 text-text-muted"',
    );
    expect(edit).toContain(
      '<ChevronDown className="w-4 h-4 shrink-0 text-text-muted"',
    );
  });
});

describe('ronde 3 — sisa CredentialsTab: RefreshCw + lantai tombol form inline', () => {
  it('RefreshCw membawa shrink-0; Batal + Simpan berlantai eksplisit', () => {
    const sumber = bacaWeb('components/providers/FormTambahKredensial.tsx');
    expect(sumber).toContain(
      '<RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />',
    );
    expect(sumber).toContain(
      // Audit tahap 3: lantai desktop hanya pointer-fine.
      'px-2.5 py-1.5 min-h-[44px] sm:pointer-fine:min-h-[30px] text-xs rounded-lg bg-bg-surface-2',
    );
    // B-1853: "Simpan Kredensial" naik ke lantai tombol primer
    // formulir desktop 38px (dulu 30px); "Batal" tetap 30px.
    expect(sumber).toContain(
      'px-2.5 py-1.5 min-h-[44px] sm:pointer-fine:min-h-[38px] text-xs rounded-lg bg-accent',
    );
  });
});

describe('ronde 2 — ikon tombol CredentialsTab tidak menyusut', () => {
  it('keenam ikon membawa shrink-0', () => {
    // B-1904 R7 tahap 1: ikon header/strategi di induk, ikon form di anak — gabungan.
    const sumber = bacaWeb('components/providers/CredentialsTab.tsx') + bacaWeb('components/providers/FormTambahKredensial.tsx') + bacaWeb('components/providers/KartuSesiOAuth.tsx') + bacaWeb('components/providers/PoolKredensialStandar.tsx');
    for (const ikon of [
      '<Plus className="w-3.5 h-3.5 shrink-0" />',
      '<RotateCcw className="w-3 h-3 shrink-0" />',
      '<Sliders className="w-3 h-3 shrink-0" />',
      '<KeyRound className="w-3 h-3 shrink-0" />',
      '<ArrowUpRight className="w-3 h-3 shrink-0" />',
      '<Check className="w-3.5 h-3.5 shrink-0" />',
    ]) {
      expect(sumber).toContain(ikon);
    }
  });
});
