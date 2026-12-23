import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ToastProvider } from './context/ToastContext';
import { EditRuleDrawer } from './components/routing/EditRuleDrawer';
import { RequestFilterBar } from './components/requests/RequestFilterBar';
import { APIKeyCard } from './components/apikeys/APIKeyCard';
import { CreateBudgetDrawer } from './components/budgets/CreateBudgetDrawer';
import { PerformanceMetricsRibbon } from './components/dashboard/PerformanceMetricsRibbon';
import { DashboardHero } from './components/dashboard/DashboardHero';
import {
  bangunDeskripsiAutoModelOnly,
  normalisasiDeskripsiAutoModelOnly,
} from './components/routing/types';
import type { APIKey, Model, ObservabilitySummary, RoutingRule, SystemOverview } from './types';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #22 — MR-2 (B-1108, B-1109, B-1110, B-1111, B-1114,
// B-1115, B-1116, B-1127, B-1128): Bahasa permukaan utama — sisa frasa
// Inggris di generator deskripsi aturan, filter permintaan, sakelar
// polling, lencana kunci, opsi anggaran, strip metrik, tombol grafik,
// strip hero, dan kartu cache.
// Spec pengunci ditulis MERAH-DULU di atas basis 2ad13750: sensus sumber
// (pola uiux21-bahasa-permukaan.spec.tsx: frasa Inggris lama hilang,
// padanan Indonesia tampil) + render komponen dengan pustaka ASLI —
// FocusTrap-react asli lewat Drawer dan ToastProvider asli — TANPA
// vi.mock apa pun di berkas ini.
//
// Keputusan yang dikunci di sini:
// - B-1108: NORMALISASI SAAT BACA (keputusan induk) — drawer edit
//   menerjemahkan deskripsi auto lama saat tampil, TANPA migrasi data;
//   RuleCard menyembunyikan awalan lama DAN baru.
// - B-1109: frasa alasan HTTP diterjemahkan penuh (tanpa pengecualian);
//   "200 OK" dipertahankan (OK ada di daftar yang dipertahankan).
// - B-1111: chip "LIVE" menjadi "PRODUKSI" (chip dipertahankan).
// - B-1116: "Req" menjadi "Permintaan" penuh (bukan "Permint.").
// - B-1128: "hit" diterjemahkan menjadi "kena" (tanpa pengecualian).
//
// Batas yang TIDAK disentuh ikut dikunci sebagai penjaga:
// - "200 OK" di RequestFilterBar; "Failover"/"event" (glos).
// - Akhiran "via <provider>" pada generator deskripsi auto.
// - Komentar kode B-346 di DashboardHero yang menyebut "in-flight"
//   (bukan teks tampil) — asersi sumber memakai pola JSX, bukan kata.

describe('B-1108: generator deskripsi auto Model Saja berbahasa Indonesia', () => {
  it('helper bersama: generator baru + normalisasi teks lama saat baca', () => {
    expect(bangunDeskripsiAutoModelOnly('gpt-5')).toBe(
      'Terusan 1:1 langsung ke model gpt-5',
    );
    expect(bangunDeskripsiAutoModelOnly('gpt-5', 'OpenAI')).toBe(
      'Terusan 1:1 langsung ke model gpt-5 via OpenAI',
    );
    // Aturan lama tersimpan Inggris → diterjemahkan saat baca
    // (cocok persis bentuk generator untuk model aturan ini;
    // Blacksmith #168 ronde 1).
    expect(
      normalisasiDeskripsiAutoModelOnly('Direct 1:1 passthrough ke model gpt-5', 'gpt-5'),
    ).toBe('Terusan 1:1 langsung ke model gpt-5');
    expect(
      normalisasiDeskripsiAutoModelOnly(
        'Direct 1:1 passthrough ke model gpt-5 via OpenAI',
        'gpt-5',
        'OpenAI',
      ),
    ).toBe('Terusan 1:1 langsung ke model gpt-5 via OpenAI');
    // Teks baru dan deskripsi kustom tidak berubah.
    expect(
      normalisasiDeskripsiAutoModelOnly('Terusan 1:1 langsung ke model gpt-5', 'gpt-5'),
    ).toBe('Terusan 1:1 langsung ke model gpt-5');
    expect(normalisasiDeskripsiAutoModelOnly('Aturan khusus tim', 'gpt-5')).toBe(
      'Aturan khusus tim',
    );
  });

  it('kedua drawer: generator Inggris hilang, generator Indonesia tampil', () => {
    for (const berkas of [
      'components/routing/CreateRuleDrawer.tsx',
      'components/routing/EditRuleDrawer.tsx',
    ]) {
      const src = baca(berkas);
      expect(src).not.toContain('Direct 1:1 passthrough ke model');
      expect(src).toContain('bangunDeskripsiAutoModelOnly(');
    }
  });

  it('RuleCard menyembunyikan deskripsi auto lama DAN baru', () => {
    const src = baca('components/routing/RuleCard.tsx');
    expect(src).toContain('adalahDeskripsiAutoModelOnly(cleanCustomDesc, matchedModel?.model_id)');
  });

  it('render: EditRuleDrawer menampilkan deskripsi auto lama yang sudah diterjemahkan', () => {
    const model: Model = {
      id: 'gpt-5',
      model_id: 'gpt-5',
      display_name: 'gpt-5',
      capabilities: [],
      enabled: true,
      routing_priority: 1,
      created_at: '',
      updated_at: '',
    };
    const rule: RoutingRule = {
      id: 'r-1',
      name: 'direct-gpt-5',
      description: '[model_only] Direct 1:1 passthrough ke model gpt-5',
      priority: 100,
      match_model_id: 'gpt-5',
      match_capabilities: [],
      strategy: 'priority',
      max_attempts: 1,
      backoff_ms: 200,
      failure_threshold: 5,
      open_duration_ms: 30000,
      half_open_probes: 2,
      enabled: true,
      created_at: '',
      updated_at: '',
    };
    render(
      <ToastProvider>
        <EditRuleDrawer
          isOpen={true}
          onClose={() => {}}
          rule={rule}
          models={[model]}
          providers={[]}
          onReconcile={() => {}}
        />
      </ToastProvider>,
    );
    const input = screen.getByLabelText('Deskripsi (Opsional)') as HTMLInputElement;
    expect(input.value).toBe('Terusan 1:1 langsung ke model gpt-5');
    expect(screen.queryByDisplayValue(/Direct 1:1 passthrough/)).not.toBeInTheDocument();
  });
});

describe('B-1109: tab + opsi status HTTP berbahasa Indonesia', () => {
  it('tab "Error" dan keenam opsi Inggris hilang; padanan Indonesia tampil', () => {
    const src = baca('components/requests/RequestFilterBar.tsx');
    expect(src).not.toContain("label: 'Error (4xx/5xx)'");
    // PR #54 ronde 2 (BE-17): label tab dipendekkan menjadi 'Galat' —
    // filter galat kini berarti "ada galat tercatat" (termasuk stream
    // 200 terputus), bukan kelas 4xx/5xx harfiah, jadi akhiran kelas
    // pada label tidak lagi jujur. Aseri B-1109 diperbarui mengikuti
    // perubahan semantik yang disengaja ini.
    expect(src).toContain('permintaan.tabGalat'); expect(kamusId['permintaan.tabGalat']).toContain('Galat');
    expect(src).not.toContain('400 Bad Request');
    expect(src).not.toContain('401 Unauthorized');
    expect(src).not.toContain('429 Rate Limited');
    expect(src).not.toContain('500 Server Error');
    expect(src).not.toContain('502 Bad Gateway');
    expect(src).not.toContain('504 Timeout');
    expect(src).toContain('permintaan.status400'); expect(kamusId['permintaan.status400']).toContain('400 Permintaan Buruk');
    expect(src).toContain('permintaan.status401'); expect(kamusId['permintaan.status401']).toContain('401 Tanpa Izin');
    expect(src).toContain('permintaan.status429'); expect(kamusId['permintaan.status429']).toContain('429 Terlalu Banyak Permintaan');
    expect(src).toContain('permintaan.status500'); expect(kamusId['permintaan.status500']).toContain('500 Galat Server');
    expect(src).toContain('permintaan.status502'); expect(kamusId['permintaan.status502']).toContain('502 Gateway Buruk');
    expect(src).toContain('permintaan.status504'); expect(kamusId['permintaan.status504']).toContain('504 Batas Waktu');
    // Batas: "200 OK" dipertahankan (OK ada di daftar yang dipertahankan).
    expect(src).toContain("label: '200 OK'");
    // Idem: 'Sukses' tanpa akhiran (2xx) — definisi BE-17 adalah
    // status < 400 dan tanpa galat tercatat.
    expect(src).toContain('permintaan.tabSukses'); expect(kamusId['permintaan.tabSukses']).toContain('Sukses');
  });

  it('render: tab Galat + opsi status Indonesia tampil', () => {
    render(
      <RequestFilterBar
        activeTab="all"
        onTabChange={() => {}}
        search=""
        onSearchChange={() => {}}
        onProviderFilterChange={() => {}}
        providers={[]}
        onStatusFilterChange={() => {}}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Filter Galat' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Error')).not.toBeInTheDocument();
    // B-1649: filter status kini Select kustom proyek — opsi tampil di
    // listbox aplikasi sesudah pemicu diklik (bukan elemen option pada
    // select native yang selalu ada di DOM).
    fireEvent.click(screen.getByLabelText('Filter berdasarkan kode status HTTP'));
    expect(screen.getByRole('option', { name: '400 Permintaan Buruk' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '401 Tanpa Izin' })).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: '429 Terlalu Banyak Permintaan' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '500 Galat Server' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '502 Gateway Buruk' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '504 Batas Waktu' })).toBeInTheDocument();
    expect(screen.queryByText(/Bad Request|Unauthorized|Rate Limited/)).not.toBeInTheDocument();
  });
});

describe('B-1110: sakelar polling "Live" menjadi "Langsung"', () => {
  it('"Live Polling Aktif/Nonaktif" hilang, "Pemantauan Berkala …" tampil', () => {
    const src = baca('pages/Requests.tsx');
    expect(src).not.toContain('Live Polling Aktif');
    expect(src).not.toContain('Live Polling Nonaktif');
    // Refaktor UI/UX Des 2026: pil berlabel ganda menjadi Toggle
    // berlabel tetap Indonesia ("Segarkan otomatis"); tanpa "Live".
    expect(src).toContain("t('permintaan.segarkanOtomatis')"); expect(kamusId['permintaan.segarkanOtomatis']).toBe('Segarkan otomatis');
    expect(src).not.toContain('permintaan.pemantauanNonaktif'); expect(kamusId['permintaan.segarkanOtomatis']).not.toMatch(/Live/);
  });
});

describe('B-1111: lencana "LIVE" kartu kunci API menjadi "PRODUKSI"', () => {
  it('"LIVE" hilang, "PRODUKSI" tampil sebagai chip', () => {
    const src = baca('components/apikeys/APIKeyCard.tsx');
    expect(src).not.toContain('LIVE');
    expect(src).toContain('PRODUKSI');
  });

  it('render: kartu menampilkan chip PRODUKSI, tanpa LIVE', () => {
    const kunci: APIKey = {
      id: 'key-1',
      name: 'Kunci Uji',
      // B-1601: lencana kini diturunkan dari prefix — fixture B-1111 ini
      // adalah kunci live, jadi prefix-nya sk_live_ secara eksplisit.
      prefix: 'sk_live_',
      masked_key: 'sk_live_••••1234',
      scopes: [],
      allowed_models: [],
      allowed_providers: [],
      enabled: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    render(
      <ToastProvider>
        <APIKeyCard
          apiKey={kunci}
          onOpenAllowed={() => {}}
          onRotate={() => {}}
          onToggleEnabled={() => {}}
          onDelete={() => {}}
        />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));
    expect(screen.getByText('PRODUKSI')).toBeInTheDocument();
    expect(screen.queryByText('LIVE')).not.toBeInTheDocument();
  });
});

describe('B-1114: opsi blokir anggaran berbahasa Indonesia', () => {
  it('label + deskripsi Inggris hilang; padanan Indonesia tampil', () => {
    const src = baca('components/budgets/CreateBudgetDrawer.tsx');
    expect(src).not.toContain('Blokir Permintaan (429 Too Many Requests)');
    expect(src).not.toContain('Tolak request baru jika limit tercapai');
    // B-1718: label dipersingkat agar tidak terpotong elipsis di pemicu Select.
    // PR-I5: label/deskripsi kini kunci kamus; nilai id identik.
    expect(src).toContain("t('anggaran.blokirPermintaanLabel')");
    expect(kamusId['anggaran.blokirPermintaanLabel']).toBe('Blokir Permintaan (HTTP 429)');
    expect(src).toContain("t('anggaran.blokirDeskripsi')");
    expect(kamusId['anggaran.blokirDeskripsi']).toBe('Tolak permintaan baru jika batas tercapai');
    // Tetangga sudah Indonesia — tidak berubah.
    expect(src).toContain("t('anggaran.peringatanSajaLabel')");
    expect(kamusId['anggaran.peringatanSajaLabel']).toBe('Peringatan Saja (Catat Log)');
  });

  it('render: drawer menampilkan opsi blokir Indonesia (nilai bawaan block)', () => {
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
      screen.getByText('Blokir Permintaan (HTTP 429)'),
    ).toBeInTheDocument();
    // Buka dropdown tindakan pelanggaran → deskripsi opsi tampil.
    // (Pemicu Select bernama dari labelnya, nilainya tampil sebagai teks.)
    fireEvent.click(
      screen.getByRole('button', { name: 'Tindakan Pelanggaran' }),
    );
    expect(
      screen.getByText('Tolak permintaan baru jika batas tercapai'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Too Many Requests/)).not.toBeInTheDocument();
  });
});

describe('B-1115: "request belum berharga" menjadi "permintaan belum bertarif"', () => {
  it('frasa Inggris hilang dari strip metrik, padanan tampil', () => {
    const src = baca('components/dashboard/PerformanceMetricsRibbon.tsx');
    expect(src).not.toContain('request belum berharga');
    expect(src).toContain("'dasbor.belumBertarifLain'");
  });

  it('render: strip menampilkan "3 permintaan belum bertarif"', () => {
    const summary = {
      window: '24h',
      total_requests: 10,
      success_requests: 9,
      error_requests: 1,
      error_rate: 10,
      total_tokens: 1000,
      prompt_tokens: 800,
      completion_tokens: 200,
      total_cost_usd: '0.0100',
      unpriced_requests: 3,
      avg_latency_ms: 100,
      p95_latency_ms: 200,
      active_providers: 1,
      circuit_breakers_open: 0,
    } as ObservabilitySummary;
    render(<PerformanceMetricsRibbon summary={summary} />);
    expect(screen.getByText('3 permintaan belum bertarif')).toBeInTheDocument();
    expect(screen.queryByText(/request belum berharga/)).not.toBeInTheDocument();
  });
});

describe('B-1116: tombol metrik "Req" menjadi "Permintaan"', () => {
  it('"Req" hilang; tombol memakai "Permintaan" penuh', () => {
    const src = baca('components/dashboard/TrafficChart.tsx');
    expect(src).not.toContain("? 'Req' :");
    expect(src).toContain("? t('umum.permintaan') :");
    // Label panjang di permukaan yang sama tetap "Permintaan".
    expect(src).toContain("requests: t('umum.permintaan')");
  });
});

describe('B-1127: "uptime" + "in-flight" di strip DashboardHero', () => {
  it('pola JSX Inggris hilang; "berjalan" + "waktu aktif" tampil', () => {
    const src = baca('components/dashboard/DashboardHero.tsx');
    expect(src).not.toContain('}</span> in-flight');
    expect(src).not.toContain('uptime <span');
    expect(src).toContain("t('dasbor.berjalanAkhir')");
    expect(src).toContain("t('dasbor.waktuAktifAwal')");
  });

  it('render: strip menampilkan jumlah berjalan + waktu aktif', () => {
    render(
      <DashboardHero
        overviewGagal={false}
        healthyProvidersCount={2}
        totalProvidersCount={3}
        providersTerukur={true}
        overview={{ in_flight_requests: 4, uptime_seconds: 90061 } as SystemOverview}
        isLoading={false}
        isRefreshing={false}
        onRefresh={() => {}}
        onNavigate={() => {}}
      />,
    );
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('berjalan')).toBeInTheDocument();
    expect(screen.getByText('waktu aktif')).toBeInTheDocument();
    expect(screen.getByText('1 hari 1 jam 1 mnt')).toBeInTheDocument();
    expect(screen.queryByText('in-flight')).not.toBeInTheDocument();
    expect(screen.queryByText('uptime')).not.toBeInTheDocument();
  });
});

describe('B-1128: "hit / total" + "Rasio Hit Cache" di kartu cache', () => {
  it('label + nilai Inggris hilang; padanan Indonesia tampil', () => {
    const src = baca('components/settings/CacheTab.tsx');
    expect(src).not.toContain('Rasio Hit Cache');
    expect(src).not.toContain(' hit / ');
    // PR-I5: label + nilai kini kunci kamus; nilai id identik.
    expect(src).toContain("t('pengaturan.rasioKenaCache')");
    expect(kamusId['pengaturan.rasioKenaCache']).toBe('Rasio Kena Cache');
    expect(src).toContain("'pengaturan.kenaTotalSatu'");
    expect(kamusId['pengaturan.kenaTotalSatu']).toContain(' kena / ');
    expect(kamusId['pengaturan.kenaTotalLain']).toContain(' kena / ');
  });
});

describe('Batas MR-2 (penjaga): yang dinyatakan TIDAK disentuh tetap ada', () => {
  it('"200 OK" di filter status dipertahankan', () => {
    const src = baca('components/requests/RequestFilterBar.tsx');
    expect(src).toContain("label: '200 OK'");
  });

  it('akhiran "via <provider>" pada generator deskripsi auto dipertahankan', () => {
    const src = baca('components/routing/types.ts');
    expect(src).toContain('perutean.deskripsiAutoModelOnlyPenyedia'); expect(kamusId['perutean.deskripsiAutoModelOnlyPenyedia']).toContain('via {penyedia}');
  });
});
