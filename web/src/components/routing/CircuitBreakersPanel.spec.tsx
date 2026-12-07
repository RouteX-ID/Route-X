import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import {
  CircuitBreakersPanel,
  konfigurasiEfektif,
  labelDurasiBuka,
} from './CircuitBreakersPanel';
import type { CircuitBreakerStatus, Model, Provider, RoutingRule } from '../../types';

// Panel breaker diperkaya (Fase 2 R2): gema konfigurasi efektif dari rule
// yang sudah dimuat halaman Routing, hitung mundur probe, dan banner
// sehat yang tidak lagi mengarang angka ambang.

const PROVIDER: Provider = {
  id: 'prov-1',
  name: 'openai-main',
  display_name: 'OpenAI Main',
  kind: 'openai',
  base_url: 'https://api.openai.com/v1',
  enabled: true,
  priority: 1,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 3,
  consecutive_failures: 0,
  last_health_status: 'healthy',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as Provider;

const MODEL: Model = {
  id: 'model-uuid-1',
  model_id: 'gpt-5',
  display_name: 'GPT-5',
  capabilities: [],
  enabled: true,
} as unknown as Model;

function rule(partial: Partial<RoutingRule>): RoutingRule {
  return {
    id: 'rule-x',
    name: 'Rule',
    priority: 10,
    match_capabilities: [],
    strategy: 'priority',
    max_attempts: 3,
    backoff_ms: 200,
    failure_threshold: 5,
    open_duration_ms: 60000,
    half_open_probes: 2,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...partial,
  } as unknown as RoutingRule;
}

const BREAKER_OPEN: CircuitBreakerStatus = {
  provider_id: 'prov-1',
  model: 'gpt-5',
  state: 'open',
  failure_count: 7,
  next_probe_at: new Date(Date.now() + 45000).toISOString(),
};

describe('konfigurasiEfektif', () => {
  it('memilih rule aktif prioritas tertinggi yang mencakup provider', () => {
    const rendah = rule({ id: 'r1', name: 'Rendah', priority: 5, failure_threshold: 3 });
    const tinggi = rule({
      id: 'r2',
      name: 'Tinggi',
      priority: 50,
      failure_threshold: 9,
      providers: [{ provider_id: 'prov-1' } as never],
    });
    const hasil = konfigurasiEfektif(BREAKER_OPEN, [rendah, tinggi], [MODEL]);
    // FE-05 (issue #49): ekspektasi lama ('Tinggi', priority 50)
    // mengunci bug pengurutan menurun panel. Backend menilai
    // FirstMatch atas urutan (priority, created_at) MENAIK —
    // aturan global berpriority 5-lah yang benar-benar mengatur
    // breaker ini; aturan khusus-provider berpriority 50
    // ternaungi. Diperbarui agar cocok dengan semantik runtime.
    expect(hasil?.rule.name).toBe('Rendah');
    expect(hasil?.jumlahRuleLain).toBe(1);
  });

  it('mengabaikan rule nonaktif dan rule khusus model lain', () => {
    const nonaktif = rule({ id: 'r1', name: 'Nonaktif', enabled: false, priority: 99 });
    const modelLain = rule({
      id: 'r2',
      name: 'Model Lain',
      priority: 90,
      match_model_id: 'model-uuid-1',
    });
    const breakerSemuaModel: CircuitBreakerStatus = { ...BREAKER_OPEN, model: '' };
    expect(konfigurasiEfektif(breakerSemuaModel, [nonaktif, modelLain], [MODEL])).toBeNull();
    // Untuk breaker gpt-5, rule khusus model itu berlaku.
    expect(konfigurasiEfektif(BREAKER_OPEN, [modelLain], [MODEL])?.rule.name).toBe('Model Lain');
  });

  it('labelDurasiBuka memformat milidetik menjadi label ringkas', () => {
    expect(labelDurasiBuka(500)).toBe('500 ms');
    expect(labelDurasiBuka(30000)).toBe('30 dtk');
    expect(labelDurasiBuka(60000)).toBe('1 mnt');
    expect(labelDurasiBuka(90000)).toBe('1.5 mnt');
  });
});

describe('CircuitBreakersPanel — tampilan diperkaya', () => {
  const propsDasar = {
    providers: [PROVIDER],
    models: [MODEL],
    isBreakersLoading: false,
    breakersError: null,
    loadBreakers: vi.fn(async () => undefined),
    handleResetBreaker: vi.fn(async () => undefined),
  };

  it('menampilkan gema konfigurasi efektif dan hitung mundur probe pada kartu open', () => {
    const r = rule({ name: 'Utama', failure_threshold: 9, open_duration_ms: 120000, half_open_probes: 3 });
    render(
      <CircuitBreakersPanel {...propsDasar} breakers={[BREAKER_OPEN]} rules={[r]} />,
    );
    expect(screen.getByText(/Ambang 50% \(min 9 sampel\) · jeda 2 mnt · probe 3x/)).toBeInTheDocument();
    expect(screen.getByText(/dari aturan "Utama"/)).toBeInTheDocument();
    expect(screen.getByText(/dtk lagi\)/)).toBeInTheDocument();
  });

  it('banner sehat menampilkan ambang dari rule global, bukan angka statis', () => {
    const r = rule({ name: 'Global', failure_threshold: 8 });
    render(<CircuitBreakersPanel {...propsDasar} breakers={[]} rules={[r]} />);
    expect(screen.getByText('50% gagal (≥8 sampel)')).toBeInTheDocument();
  });

  it('banner sehat tanpa rule global menampilkan Bawaan Server', () => {
    render(<CircuitBreakersPanel {...propsDasar} breakers={[]} rules={[]} />);
    expect(screen.getByText('Bawaan Server')).toBeInTheDocument();
  });

  it('B-312: saat breaker masih dimuat, panel netral — bukan klaim normal', () => {
    render(
      <CircuitBreakersPanel
        {...propsDasar}
        breakers={[]}
        rules={[]}
        isBreakersLoading={true}
      />,
    );
    expect(screen.getByText(/Memuat status sirkuit/)).toBeInTheDocument();
    expect(screen.queryByText('Semua Beroperasi Normal')).not.toBeInTheDocument();
    expect(screen.queryByText('0 (Aman)')).not.toBeInTheDocument();
  });

  it('B-312: saat breaker gagal dimuat, panel menyatakan tidak tersedia', () => {
    render(
      <CircuitBreakersPanel
        {...propsDasar}
        breakers={[]}
        rules={[]}
        breakersError="status breaker tidak terjangkau"
      />,
    );
    expect(screen.getByText(/Status sirkuit tidak tersedia/)).toBeInTheDocument();
    expect(screen.queryByText('Semua Beroperasi Normal')).not.toBeInTheDocument();
    expect(screen.queryByText('Seluruh Sirkuit Penyedia Normal (Tertutup)')).not.toBeInTheDocument();
    expect(screen.queryByText('0 (Aman)')).not.toBeInTheDocument();
  });
});

// FE-20 (issue #49): backend mengirim state 'unknown' saat pembacaan
// Redis gagal. Badge kartu TIDAK boleh merendernya sebagai hijau
// "Normal" — keadaan belum terukur wajib tampil apa adanya.
describe('CircuitBreakersPanel — state unknown jujur (FE-20)', () => {
  const propsDasar = {
    providers: [PROVIDER],
    models: [MODEL],
    rules: [] as RoutingRule[],
    isBreakersLoading: false,
    breakersError: null,
    loadBreakers: vi.fn(async () => undefined),
    handleResetBreaker: vi.fn(async () => undefined),
  };

  it('breaker unknown → badge "Tidak Diketahui", bukan "Normal"', () => {
    const breakerUnknown: CircuitBreakerStatus = {
      provider_id: 'prov-1',
      model: 'gpt-5',
      state: 'unknown',
      failure_count: 0,
    };
    render(<CircuitBreakersPanel {...propsDasar} breakers={[breakerUnknown]} />);
    const kartu = screen.getByTestId('breaker-prov-1-gpt-5');
    expect(within(kartu).getByText('Tidak Diketahui')).toBeInTheDocument();
    expect(within(kartu).queryByText('Normal')).not.toBeInTheDocument();
  });

  it('breaker closed tetap badge "Normal" (keadaan terukur sehat)', () => {
    // Kartu hanya dirender saat ada breaker abnormal di panel —
    // pasangkan satu breaker open agar grid kartu tampil.
    const breakerClosed: CircuitBreakerStatus = {
      provider_id: 'prov-1',
      model: 'gpt-5',
      state: 'closed',
      failure_count: 0,
    };
    const breakerOpenLain: CircuitBreakerStatus = {
      provider_id: 'prov-1',
      model: '',
      state: 'open',
      failure_count: 3,
    };
    render(
      <CircuitBreakersPanel {...propsDasar} breakers={[breakerClosed, breakerOpenLain]} />,
    );
    const kartu = screen.getByTestId('breaker-prov-1-gpt-5');
    expect(within(kartu).getByText('Normal')).toBeInTheDocument();
    expect(within(kartu).queryByText('Tidak Diketahui')).not.toBeInTheDocument();
  });

  it('hanya breaker unknown → ringkasan "Belum Terukur", bukan "Terganggu" maupun "Normal"', () => {
    const breakerUnknown: CircuitBreakerStatus = {
      provider_id: 'prov-1',
      model: 'gpt-5',
      state: 'unknown',
      failure_count: 0,
    };
    render(<CircuitBreakersPanel {...propsDasar} breakers={[breakerUnknown]} />);
    expect(screen.getByText(/1 Sirkuit Belum Terukur/)).toBeInTheDocument();
    expect(screen.queryByText(/Sirkuit Terganggu/)).not.toBeInTheDocument();
    expect(screen.queryByText('Semua Beroperasi Normal')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Seluruh Sirkuit Penyedia Normal (Tertutup)'),
    ).not.toBeInTheDocument();
    const kartu = screen.getByTestId('breaker-prov-1-gpt-5');
    expect(within(kartu).getByText('Tidak Diketahui')).toBeInTheDocument();
  });

  it('hanya breaker state baru "degraded" → ringkasan "Belum Terukur", bukan hijau "Normal"', () => {
    // Ronde 3 PR #62 (temuan delta #1): versi lama hanya menghitung
    // literal 'unknown' sebagai belum terukur, sehingga breaker
    // 'degraded' SENDIRIAN membuat klaimSehat benar — header hijau
    // "Semua Beroperasi Normal", blok hijau, grid kartu tidak
    // dirender, polling berhenti. Uji ini memegang breaker aneh
    // sendirian (tanpa breaker open pendamping).
    const breakerAneh = {
      provider_id: 'prov-1',
      model: 'gpt-5',
      state: 'degraded',
      failure_count: 0,
    } as unknown as CircuitBreakerStatus;
    render(<CircuitBreakersPanel {...propsDasar} breakers={[breakerAneh]} />);
    expect(screen.getByText(/1 Sirkuit Belum Terukur/)).toBeInTheDocument();
    expect(screen.queryByText(/Sirkuit Terganggu/)).not.toBeInTheDocument();
    expect(screen.queryByText('Semua Beroperasi Normal')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Seluruh Sirkuit Penyedia Normal (Tertutup)'),
    ).not.toBeInTheDocument();
    const kartu = screen.getByTestId('breaker-prov-1-gpt-5');
    expect(within(kartu).getByText('Tidak Diketahui')).toBeInTheDocument();
  });

  it('breaker open + breaker unknown → ringkasan hanya menghitung yang terganggu', () => {
    const breakerOpen: CircuitBreakerStatus = {
      provider_id: 'prov-1',
      model: 'gpt-5',
      state: 'open',
      failure_count: 3,
    };
    const breakerUnknown: CircuitBreakerStatus = {
      provider_id: 'prov-1',
      model: '',
      state: 'unknown',
      failure_count: 0,
    };
    render(
      <CircuitBreakersPanel {...propsDasar} breakers={[breakerOpen, breakerUnknown]} />,
    );
    expect(screen.getByText(/1 Sirkuit Terganggu/)).toBeInTheDocument();
    expect(screen.queryByText(/2 Sirkuit Terganggu/)).not.toBeInTheDocument();
  });

  it('state tak dikenal dari backend → badge "Tidak Diketahui", bukan hijau "Normal"', () => {
    const breakerAneh = {
      provider_id: 'prov-1',
      model: 'gpt-5',
      state: 'degraded',
      failure_count: 0,
    } as unknown as CircuitBreakerStatus;
    const breakerOpenLain: CircuitBreakerStatus = {
      provider_id: 'prov-1',
      model: '',
      state: 'open',
      failure_count: 3,
    };
    render(
      <CircuitBreakersPanel {...propsDasar} breakers={[breakerAneh, breakerOpenLain]} />,
    );
    const kartu = screen.getByTestId('breaker-prov-1-gpt-5');
    expect(within(kartu).getByText('Tidak Diketahui')).toBeInTheDocument();
    expect(within(kartu).queryByText('Normal')).not.toBeInTheDocument();
  });
  it('B-1804: breaker unknown TIDAK menampilkan tombol Pulihkan Sirkuit', () => {
    const breakerUnknown: CircuitBreakerStatus = {
      provider_id: 'prov-1',
      model: 'gpt-5',
      state: 'unknown',
      failure_count: 0,
    };
    render(<CircuitBreakersPanel {...propsDasar} breakers={[breakerUnknown]} />);
    expect(
      screen.queryByRole('button', { name: /Pulihkan sirkuit untuk provider/ }),
    ).not.toBeInTheDocument();
  });

  it('B-1804: breaker open menampilkan tombol Pulihkan Sirkuit', () => {
    const breakerOpen: CircuitBreakerStatus = {
      provider_id: 'prov-1',
      model: 'gpt-5',
      state: 'open',
      failure_count: 3,
    };
    render(<CircuitBreakersPanel {...propsDasar} breakers={[breakerOpen]} />);
    expect(
      screen.getByRole('button', { name: /Pulihkan sirkuit untuk provider/ }),
    ).toBeInTheDocument();
  });

  it('B-1804 (Neon R1 #63): breaker half_open menampilkan tombol Pulihkan Sirkuit', () => {
    const breakerHalfOpen: CircuitBreakerStatus = {
      provider_id: 'prov-1',
      model: 'gpt-5',
      state: 'half_open',
      failure_count: 2,
    };
    render(<CircuitBreakersPanel {...propsDasar} breakers={[breakerHalfOpen]} />);
    expect(
      screen.getByRole('button', { name: /Pulihkan sirkuit untuk provider/ }),
    ).toBeInTheDocument();
  });
});

describe('CircuitBreakersPanel — chip provider belum terukur (B-449)', () => {
  const propsDasar = {
    models: [MODEL],
    isBreakersLoading: false,
    breakersError: null,
    loadBreakers: vi.fn(async () => undefined),
    handleResetBreaker: vi.fn(async () => undefined),
  };

  it('providers gagal dimuat → chip "— Terhubung", bukan "0 Terhubung" definitif', () => {
    render(
      <CircuitBreakersPanel {...propsDasar} breakers={[]} rules={[]} providers={[]} providersGagal />
    );
    expect(screen.getByText(/— Terhubung/)).toBeInTheDocument();
    expect(screen.queryByText(/0 Terhubung/)).toBeNull();
  });

  it('providers terukur kosong → chip "0 Terhubung" tetap sah', () => {
    render(<CircuitBreakersPanel {...propsDasar} breakers={[]} rules={[]} providers={[]} />);
    expect(screen.getByText(/0 Terhubung/)).toBeInTheDocument();
  });
});

describe('CircuitBreakersPanel — label bawaan belum terukur saat rule/model gagal (B-491)', () => {
  const propsDasar = {
    providers: [PROVIDER],
    models: [MODEL],
    isBreakersLoading: false,
    breakersError: null,
    loadBreakers: vi.fn(async () => undefined),
    handleResetBreaker: vi.fn(async () => undefined),
  };

  it('rulesGagal → chip ambang menampilkan penanda netral, bukan klaim Bawaan Server', () => {
    render(
      <CircuitBreakersPanel {...propsDasar} breakers={[]} rules={[]} rulesGagal={true} />
    );
    expect(screen.queryByText('Bawaan Server')).not.toBeInTheDocument();
  });

  it('rulesGagal → konfigurasi efektif kartu breaker menyatakan belum terukur', () => {
    render(
      <CircuitBreakersPanel
        {...propsDasar}
        breakers={[BREAKER_OPEN]}
        rules={[]}
        rulesGagal={true}
      />
    );
    expect(screen.getByText(/Belum terukur/)).toBeInTheDocument();
    expect(screen.queryByText('Bawaan server')).not.toBeInTheDocument();
  });

  it('tanpa kegagalan → klaim Bawaan server tetap tampil (keadaan terukur)', () => {
    render(<CircuitBreakersPanel {...propsDasar} breakers={[BREAKER_OPEN]} rules={[]} />);
    expect(screen.getByText('Bawaan server')).toBeInTheDocument();
  });
});
