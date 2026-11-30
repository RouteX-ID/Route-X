import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CredentialsTab } from '../components/providers/CredentialsTab';
import type { api as ApiClient } from '../api/client';
import type { Credential, EgressPool, Provider } from '../types';

// Spec pengunci B-1244 (Putaran Bersih UI/UX #28): field
// inlineEgressPoolId pada form kunci inline CredentialsTab ikut
// payload simpan (egress_pool_id pada oauthExchange &
// credentials.create), tetapi TIDAK dihitung formKotor — potret
// awal dan perbandingannya hanya memuat {label, api_key,
// authFallbackInput}. Akibatnya memilih pool egress saja tetap
// dilaporkan bersih oleh onKotorChange, sehingga pindah tab /
// menutup drawer membuang pilihan itu diam-diam.
// Perbaikan: inlineEgressPoolId masuk potret awal (nilai aktual
// saat transisi buka, mengikuti pola field lain) DAN perbandingan
// formKotor. Harness diadaptasi dari probe Lane 3 Sensus #28
// (PR-D) mengikuti pola spec CredentialsTab yang sudah ada.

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

const POOLS = [
  { id: 'pool-a', name: 'Pool Alpha', kind: 'http', region: 'sg' },
] as unknown as EgressPool[];

// Satu kredensial yang sudah ada: label awal form inline menjadi
// "Akun Cadangan #2", BUKAN label bawaan "Kunci API Utama" —
// keadaan negatif yang wajib tetap bersih (pola kunci B-1236).
const KREDENSIAL_ADA = [
  {
    id: 'cred-1',
    provider_id: 'prov-uji',
    label: 'Kunci API Utama',
    masked_hint: 'sk-****1234',
    enabled: true,
    weight: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
] as unknown as Credential[];

const apiStub = {} as unknown as typeof ApiClient;

const renderTab = (onKotorChange: Mock<(kotor: boolean) => void>, credentials: Credential[] = []) =>
  render(
    <CredentialsTab
      selectedProvider={PROVIDER}
      credentials={credentials}
      oauthSessions={[]}
      egressPools={POOLS}
      handleToggleKey={vi.fn()}
      handleDeleteKey={vi.fn()}
      loadProviderDetails={vi.fn(async () => {})}
      toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
      confirmModal={vi.fn(async () => true)}
      api={apiStub}
      copyWithFeedback={vi.fn()}
      onKotorChange={onKotorChange}
    />,
  );

const bukaFormInline = async () => {
  // B-1727: tombol header hanya tampil bila daftar tak kosong;
  // di keadaan kosong buka lewat CTA 'Tambah Kunci API Pertama'.
  const header = screen.queryByRole('button', { name: 'Tambah Kunci' });
  fireEvent.click(
    header ?? screen.getByRole('button', { name: 'Tambah Kunci API Pertama' }),
  );
  await screen.findByLabelText(/Kunci Rahasia API/);
};

const pilihPoolAlpha = async () => {
  fireEvent.click(screen.getByLabelText(/Jalur Keluar \/ Proksi Egress/));
  fireEvent.click(await screen.findByRole('option', { name: /Pool Alpha/ }));
};

const kotorTerakhir = (onKotorChange: Mock<(kotor: boolean) => void>) =>
  onKotorChange.mock.calls.length > 0
    ? onKotorChange.mock.calls[onKotorChange.mock.calls.length - 1][0]
    : undefined;

describe('CredentialsTab — formKotor menghitung inlineEgressPoolId (B-1244)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('(a) memilih pool egress SAJA (tanpa ketikan apa pun) → onKotorChange melaporkan true', async () => {
    const onKotorChange = vi.fn<(kotor: boolean) => void>();
    renderTab(onKotorChange);
    await bukaFormInline();
    await waitFor(() => expect(kotorTerakhir(onKotorChange)).toBe(false));

    await pilihPoolAlpha();

    await waitFor(() => expect(kotorTerakhir(onKotorChange)).toBe(true));
    expect(onKotorChange.mock.calls.some((c) => c[0] === true)).toBe(true);
  });

  it('(b) NEGATIF: form dibuka tanpa perubahan apa pun → tetap bersih, termasuk label awal Akun Cadangan #2', async () => {
    const onKotorChange = vi.fn<(kotor: boolean) => void>();
    renderTab(onKotorChange, KREDENSIAL_ADA);
    await bukaFormInline();

    // Bukti label awal memang label cadangan, bukan bawaan utama.
    expect((document.getElementById('cred-label') as HTMLInputElement).value).toBe(
      'Akun Cadangan #2',
    );
    await waitFor(() => expect(onKotorChange.mock.calls.length).toBeGreaterThan(0));
    expect(onKotorChange.mock.calls.some((c) => c[0] === true)).toBe(false);
    expect(kotorTerakhir(onKotorChange)).toBe(false);
  });

  it('(b2) NEGATIF: provider tanpa kredensial, form dibuka tanpa perubahan → tetap bersih', async () => {
    const onKotorChange = vi.fn<(kotor: boolean) => void>();
    renderTab(onKotorChange);
    await bukaFormInline();

    await waitFor(() => expect(onKotorChange.mock.calls.length).toBeGreaterThan(0));
    expect(onKotorChange.mock.calls.some((c) => c[0] === true)).toBe(false);
    expect(kotorTerakhir(onKotorChange)).toBe(false);
  });

  it('(c) memilih pool lalu mengembalikan ke pilihan awal (kosong) → bersih lagi', async () => {
    const onKotorChange = vi.fn<(kotor: boolean) => void>();
    renderTab(onKotorChange);
    await bukaFormInline();
    await waitFor(() => expect(kotorTerakhir(onKotorChange)).toBe(false));

    await pilihPoolAlpha();
    await waitFor(() => expect(kotorTerakhir(onKotorChange)).toBe(true));

    // Kembalikan ke pilihan bawaan (nilai '').
    fireEvent.click(screen.getByLabelText(/Jalur Keluar \/ Proksi Egress/));
    fireEvent.click(
      await screen.findByRole('option', { name: /Ikuti Penyedia \/ Langsung/ }),
    );

    await waitFor(() => expect(kotorTerakhir(onKotorChange)).toBe(false));
  });

  it('(d) KONTROL: mengetik secret → kotor (perilaku lama tetap)', async () => {
    const onKotorChange = vi.fn<(kotor: boolean) => void>();
    renderTab(onKotorChange);
    await bukaFormInline();
    await waitFor(() => expect(kotorTerakhir(onKotorChange)).toBe(false));

    fireEvent.change(document.getElementById('cred-secret')!, {
      target: { value: 'sk-kontrol' },
    });

    await waitFor(() => expect(kotorTerakhir(onKotorChange)).toBe(true));
  });
});
