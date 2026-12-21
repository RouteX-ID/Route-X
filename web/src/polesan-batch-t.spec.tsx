import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RequestTableRow } from './components/requests/RequestTableRow';
import { RequestCardMobile } from './components/requests/RequestCardMobile';
import { RequestInspectorModal } from './components/requests/RequestInspectorModal';
import { PerformanceMetricsRibbon } from './components/dashboard/PerformanceMetricsRibbon';
import { formatDurasiMs } from './lib/formatWaktu';
import { AuthProvider, useAuth } from './context/AuthContext';
import type { RequestLog, ObservabilitySummary, Principal } from './types';
import { kamusId } from './lib/bahasa/kamus-id';

// Spec pengunci Batch T (Putaran Polesan UI/UX #5, T-01..T-07).
// Setiap uji di sini GAGAL OLEH ASERSI pada pohon main lama dan hijau
// sesudah perbaikan batch ini — bukan sekadar lulus build.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('./test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

const mockMe = vi.fn();
vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    getCsrfToken: vi.fn(() => ''),
    api: {
      auth: {
        me: () => mockMe(),
        login: vi.fn(),
        logout: vi.fn(async () => ({})),
      },
    },
    setCsrfToken: vi.fn(),
    ApiError: ApiErrorMock,
  };
});

const diSini = path.dirname(fileURLToPath(import.meta.url));
const sumber = (rel: string) => readFileSync(path.join(diSini, rel), 'utf8');

const PERMINTAAN_EKSTREM: RequestLog = {
  id: 'req-t',
  request_id: 'req-uuid-t',
  provider_id: 'prov-1',
  provider_name: 'Penyedia Uji',
  model_id: 'model-uji',
  requested_model: 'model-uji',
  status_code: 200,
  duration_ms: 7234000,
  ttft_ms: 125000,
  prompt_tokens: 1000000000,
  completion_tokens: 999999999,
  total_tokens: 1999999999,
  cost_usd: '1.000000',
  client_ip: '127.0.0.1',
  is_stream: false,
  created_at: '2026-09-25T10:00:00Z',
};

// ---------------------------------------------------------------- T-02 unit
describe('T-02: formatDurasiMs — ms mentah hanya di bawah 60 detik', () => {
  it('nilai kecil tetap bentuk ms sekarang', () => {
    expect(formatDurasiMs(723)).toBe('723 ms');
    expect(formatDurasiMs(59999)).toBe('59999 ms');
    expect(formatDurasiMs(0)).toBe('0 ms');
  });
  it('60 detik ke atas lewat formatDurasi pusat', () => {
    expect(formatDurasiMs(60000)).toBe('1 mnt 0 dtk');
    expect(formatDurasiMs(7234000)).toBe('2 jam 0 mnt 34 dtk');
    expect(formatDurasiMs(459253)).toBe('7 mnt 39 dtk');
    expect(formatDurasiMs(6543210)).toBe('1 jam 49 mnt 3 dtk');
  });
  it('nilai cacat jujur sebagai penanda kosong', () => {
    expect(formatDurasiMs(null)).toBe('-');
    expect(formatDurasiMs(undefined)).toBe('-');
  });
});

// ------------------------------------------------------- T-01 + T-02 render
describe('T-01/T-02: permukaan Permintaan memakai formatter pusat', () => {
  it('baris tabel: token grup id-ID + durasi terbaca, tanpa ms mentah raksasa', () => {
    const { container } = render(
      <table>
        <tbody>
          <RequestTableRow request={PERMINTAAN_EKSTREM} onInspect={() => {}} />
        </tbody>
      </table>,
    );
    // Refaktor UI/UX Des 2026: kolom Token & TTFT berkepala sendiri —
    // sel memuat angka tanpa akhiran " tok"/awalan "TTFT:".
    expect(container.textContent).toContain('1.999.999.999');
    expect(container.textContent).toContain('2 jam 0 mnt 34 dtk');
    expect(container.textContent).toContain('2 mnt 5 dtk');
    expect(container.textContent).not.toContain('7234000');
  });

  it('kartu ponsel: durasi terbaca, tanpa ms mentah raksasa', () => {
    const { container } = render(
      <RequestCardMobile request={PERMINTAAN_EKSTREM} onInspect={() => {}} />,
    );
    expect(container.textContent).toContain('2 jam 0 mnt 34 dtk');
    // Refaktor UI/UX Des 2026: kartu tenang tidak memuat TTFT (pindah
    // ke drawer detail); token tetap terformat grup id-ID.
    expect(container.textContent).toContain('1.999.999.999 tok');
    expect(container.textContent).not.toContain('7234000');
  });

  it('inspektur: Total Token id-ID (bukan koma en-US) + Total Durasi terbaca', () => {
    render(
      <RequestInspectorModal
        isOpen
        onClose={() => {}}
        request={PERMINTAAN_EKSTREM}
        events={[]}
        payload={null}
      />,
    );
    // W-01 (Polesan #9): Modal dirender lewat portal ke document.body,
    // jadi teks inspektur dibaca dari body, bukan wadah render.
    expect(document.body.textContent).toContain('1.999.999.999 tok');
    expect(document.body.textContent).not.toContain('1,999,999,999');
    expect(document.body.textContent).toContain('2 jam 0 mnt 34 dtk');
    expect(document.body.textContent).not.toContain('7234000');
  });

  it('KPI Dasbor: P95 + Rata-rata terbaca pada skala jam/menit', () => {
    const ringkasan: ObservabilitySummary = {
      window: '24h',
      total_requests: 10,
      success_requests: 10,
      error_requests: 0,
      error_rate: 0,
      total_tokens: 100,
      prompt_tokens: 60,
      completion_tokens: 40,
      total_cost_usd: '0.00000000',
      avg_latency_ms: 459253,
      p95_latency_ms: 6543210,
      active_providers: 1,
      circuit_breakers_open: 0,
    };
    const { container } = render(<PerformanceMetricsRibbon summary={ringkasan} />);
    expect(container.textContent).toContain('1 jam 49 mnt 3 dtk');
    expect(container.textContent).toContain('Rata-rata: 7 mnt 39 dtk');
    expect(container.textContent).not.toContain('6543210');
    expect(container.textContent).not.toContain('459253');
  });
});

// --------------------------------------------------------------------- T-03
describe('T-03: emoji/glif bukan lagi ikonografi di permukaan batch ini', () => {
  const berkas: Array<[string, string]> = [
    ['components/dashboard/QuickStartGuide.tsx', 'Panduan Cepat'],
    ['components/egress/CloudProvisionDrawer.tsx', 'Provisioning Egress'],
    ['components/egress/EgressProbeFeedback.tsx', 'Panel Probe Egress'],
    ['components/providers/CredentialsTab.tsx', 'Strategi Kredensial'],
    ['components/providers/FormTambahKredensial.tsx', 'Form Tambah Kredensial'],
    ['components/providers/KartuSesiOAuth.tsx', 'Kartu Sesi OAuth'],
    ['components/providers/PoolKredensialStandar.tsx', 'Pool Kredensial Standar'],
  ];
  const polaEmoji =
    /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u;
  for (const [rel, nama] of berkas) {
    it(`${nama}: nol emoji terender di sumber`, () => {
      expect(polaEmoji.test(sumber(rel))).toBe(false);
    });
  }
  it('panel probe egress ditutup tombol ikon X lucide ber-aria-label', () => {
    const src = sumber('components/egress/EgressProbeFeedback.tsx');
    expect(src).toContain("import { CheckCircle2, AlertCircle, X } from 'lucide-react';");
    expect(src).toContain('egress.tutupNotifikasiAria'); expect(kamusId['egress.tutupNotifikasiAria']).toContain('Tutup notifikasi');
    expect(src).not.toContain('✕');
  });
  it('judul kartu Panduan Cepat memakai ikon lucide, bukan emoji', () => {
    const src = sumber('components/dashboard/QuickStartGuide.tsx');
    expect(src).toContain('Wrench');
    expect(src).toContain('Coins');
    expect(src).toContain('ShieldCheck');
    expect(src).toContain("t('dasbor.panduanAsistenKode')");
    expect(src).toContain("t('dasbor.panduanHematBiaya')");
    expect(src).toContain("t('dasbor.panduanAntiGangguan')");
  });
});

// --------------------------------------------------------------------- T-04
describe('T-04: dialog di luar 8 sensus mengikuti pola S-02', () => {
  it('Putar Kunci: label "Ya, Putar Kunci" + isi menyebut nama kunci dari state', () => {
    // B-1904 R7 Client tahap 4: aksi putar pindah ke hook kelola.
    const src = sumber('pages/Client.tsx') + sumber('lib/useKelolaKunciKlien.ts');
    expect(src).toContain("confirmText: t('client.yaPutarKunci')"); expect(kamusId['client.yaPutarKunci']).toBe('Ya, Putar Kunci');
    expect(src).not.toContain("confirmText: 'Putar Kunci'");
    expect(src).toContain('keys.find(');
  });
  it('Hapus Kredensial + Hapus Model: label "Ya, Hapus"', () => {
    // B-1904 R7 tahap 3: handler hapus kunci/model pindah ke hook.
    const src = sumber('pages/Providers.tsx') + sumber('lib/useDataProviders.ts');
    expect(src).not.toContain("confirmText: 'Hapus Kredensial'");
    expect(src).not.toContain("confirmText: 'Hapus Model'");
    expect(src.match(/confirmText: t\('penyedia\.yaHapus'\)/g)?.length).toBeGreaterThanOrEqual(2);
  });
  it('Parameter Sudah Ada: judul bertanda tanya', () => {
    const src = sumber('pages/Settings.tsx');
    expect(src).toContain("title: t('pengaturan.parameterSudahAdaJudul')"); expect(kamusId['pengaturan.parameterSudahAdaJudul']).toBe('Parameter Sudah Ada?');
    expect(src).not.toContain("title: 'Parameter Sudah Ada',");
  });
});

// --------------------------------------------------------------------- T-05
describe('T-05: banner sukses Konfigurasi CLI berjudul', () => {
  it('CLIToolCard merender judul "Konfigurasi CLI Disimpan" pada banner sukses', () => {
    const src = sumber('components/cli/CLIToolCard.tsx');
    expect(src).toContain("t('cli.konfigurasiCliDisimpan')"); expect(kamusId['cli.konfigurasiCliDisimpan']).toContain('Konfigurasi CLI Disimpan');
  });
});

// --------------------------------------------------------------------- T-06
describe('T-06: ruang bawah kerangka ponsel tidak tertimpa sm:p-6', () => {
  it('<main> tidak lagi memakai sm:p-6 dan padding bawahnya memuat safe-area', () => {
    const src = sumber('App.tsx');
    const barisMain = src
      .split('\n')
      .find((b) => b.includes('<main id="main" tabIndex={-1}'));
    expect(barisMain).toBeDefined();
    expect(barisMain).not.toContain('sm:p-6');
    expect(barisMain).toContain('env(safe-area-inset-bottom,0px)');
    expect(barisMain).toContain('md:pb-6');
  });
});

// --------------------------------------------------------------------- T-07
const PRINCIPAL_UJI: Principal = {
  user: {
    id: 'u-1',
    email: 'admin@routex.internal',
    display_name: 'Administrator',
    status: 'active',
    must_change_password: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    roles: ['admin'],
  },
  roles: ['admin'],
  permissions: ['*'],
  session_id: 'sess-t',
  session: {
    id: 'sess-t',
    ip: '127.0.0.1',
    user_agent: 'vitest',
    expires_at: '2026-12-31T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
  },
};

const PemeriksaSesi: React.FC = () => {
  const { principal, sesiBerakhir } = useAuth();
  return (
    <div>
      <div data-testid="t7-principal">{principal ? 'masuk' : 'keluar'}</div>
      <div data-testid="t7-sesi-berakhir">{sesiBerakhir ? 'ya' : 'tidak'}</div>
    </div>
  );
};

describe('T-07: sesi berakhir di tengah pemakaian meninggalkan penanda pesan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('401 di tengah sesi (principal ada → /me 401) menyetel sesiBerakhir', async () => {
    mockMe.mockResolvedValueOnce({ principal: PRINCIPAL_UJI, csrf_token: 'csrf' });
    render(
      <AuthProvider>
        <PemeriksaSesi />
      </AuthProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId('t7-principal')).toHaveTextContent('masuk'),
    );
    expect(screen.getByTestId('t7-sesi-berakhir')).toHaveTextContent('tidak');

    mockMe.mockRejectedValueOnce(
      Object.assign(new Error('Sesi berakhir'), { status: 401 }),
    );
    act(() => {
      window.dispatchEvent(new CustomEvent('routex:unauthorized'));
    });
    await waitFor(() =>
      expect(screen.getByTestId('t7-principal')).toHaveTextContent('keluar'),
    );
    expect(screen.getByTestId('t7-sesi-berakhir')).toHaveTextContent('ya');
  });

  it('muat awal tanpa sesi (belum pernah masuk) TIDAK menyetel sesiBerakhir', async () => {
    mockMe.mockRejectedValueOnce(
      Object.assign(new Error('Belum masuk'), { status: 401 }),
    );
    render(
      <AuthProvider>
        <PemeriksaSesi />
      </AuthProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId('t7-principal')).toHaveTextContent('keluar'),
    );
    expect(screen.getByTestId('t7-sesi-berakhir')).toHaveTextContent('tidak');
  });

  it('halaman masuk memuat banner penjelasan yang terikat penanda itu', () => {
    const src = sumber('pages/Login.tsx');
    expect(src).toContain('sesiBerakhir');
    expect(src).toContain("t('login.sesiBerakhir')");
  });
});
