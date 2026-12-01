import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Pengunci sapuan B-1734 + B-1735 + B-1738 + B-1739 + B-1740.
// Kelimanya temuan permukaan kecil dari Tinjauan UI Rinci dan
// Verifikasi Live Neon (PR #41/#42/#43) yang dicatat sebagai antrean
// sapuan: ikon subnav Pengaturan menyusut, wadah pemilih mode
// EditRuleDrawer solid, metadata build diagnostics kosong, tombol
// preset masa berlaku di bawah lantai sentuh formulir, dan tombol
// header "Tambah Kunci" yang tingginya tidak deterministik.
// Sensus teks sumber: kelas/penanda persis yang menjadi perbaikan
// dikunci supaya tidak mundur diam-diam.
//
// cwd saat vitest berjalan adalah direktori web/.
const bacaWeb = (relatif: string): string =>
  readFileSync(join(process.cwd(), 'src', relatif), 'utf8');
const bacaRepo = (relatif: string): string =>
  readFileSync(join(process.cwd(), '..', relatif), 'utf8');

describe('sapuan B-1734 — ikon subnav Pengaturan tidak menyusut (Settings.tsx)', () => {
  const sumber = bacaWeb('pages/Settings.tsx');

  it('keempat ikon subnav membawa shrink-0', () => {
    for (const ikon of ['Globe', 'Zap', 'Database', 'Sliders']) {
      expect(sumber).toContain(
        `<${ikon} className="w-4 h-4 shrink-0 text-accent-text" />`,
      );
    }
  });

  it('tidak ada ikon w-4 h-4 text-accent-text tanpa shrink-0 tersisa', () => {
    expect(sumber).not.toContain('className="w-4 h-4 text-accent-text"');
  });
});

describe('sapuan B-1735 — wadah pemilih mode EditRuleDrawer samar /40', () => {
  it('EditRuleDrawer sejajar CreateRuleDrawer: bg-bg-surface-2/40', () => {
    const edit = bacaWeb('components/routing/EditRuleDrawer.tsx');
    const buat = bacaWeb('components/routing/CreateRuleDrawer.tsx');
    const wadah =
      'grid grid-cols-2 gap-1.5 p-1 bg-bg-surface-2/40 border border-border rounded-xl';
    expect(edit).toContain(wadah);
    expect(buat).toContain(wadah);
    expect(edit).not.toContain(
      'grid grid-cols-2 gap-1.5 p-1 bg-bg-surface-2 border border-border rounded-xl',
    );
  });
});

describe('sapuan B-1739 — tombol preset masa berlaku menyentuh lantai formulir', () => {
  it('preset CreateAPIKeyDrawer min-h 44px ponsel / 38px desktop', () => {
    const sumber = bacaWeb('components/apikeys/CreateAPIKeyDrawer.tsx');
    expect(sumber).toContain(
      'py-2 px-1 min-h-[44px] sm:min-h-[38px] text-[11px] font-medium rounded-nav',
    );
  });
});

describe('sapuan B-1740 — tombol header "Tambah Kunci" deterministik', () => {
  it('CredentialsTab: min-h eksplisit + whitespace-nowrap + shrink-0', () => {
    const sumber = bacaWeb('components/providers/CredentialsTab.tsx');
    expect(sumber).toContain(
      'px-2.5 py-1.5 min-h-[44px] sm:min-h-[30px] whitespace-nowrap shrink-0 rounded-lg bg-accent',
    );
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
});
