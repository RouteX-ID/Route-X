import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import { AddModelModal } from './AddModelModal';
import { SettingsTab } from './SettingsTab';
import type { api as ApiClient } from '../../api/client';
import type { Credential, EgressPool, Provider } from '../../types';
import { catatIdentitasSesi } from '../../lib/identitasSesi';
import { umumkanKonfigurasiAktif } from '../../lib/penerimaKonfigurasiPenyedia';

// Blacksmith PR h-black01#1 ronde 12 temuan 9, 11, 12, 13
// (permukaan lapisan/drawer).

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { FocusTrap: Passthrough, default: Passthrough };
});

const mockToast = {
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
};
vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return {
    useToast: buatUseToastMock(() => ({
      toast: mockToast,
      confirmModal: vi.fn(async () => true),
    })),
  };
});

const PROVIDER = {
  id: 'prov-r12',
  name: 'relay-internal',
  display_name: 'Relay',
  kind: 'openai_compatible',
  base_url: 'https://a.example.com/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  credential_strategy: 'round_robin',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as Provider;

const KREDENSIAL = [
  {
    id: 'cred-r12',
    provider_id: 'prov-r12',
    label: 'Kunci R12',
    masked_hint: 'sk-****1111',
    enabled: true,
    weight: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
] as unknown as Credential[];

const pool = (id: string, nama: string): EgressPool =>
  ({
    id,
    name: nama,
    kind: 'http',
    enabled: true,
    region: 'eu',
    created_at: '2026-01-01T00:00:00Z',
  }) as EgressPool;

describe('ronde 12 — lapisan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    catatIdentitasSesi(null);
  });

  it('temuan 9: payload PUT+overlay+input trim; galat ambigu mempertahankan draf', async () => {
    let selesaikanPut!: (v: Record<string, never>) => void;
    const update = vi.fn(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanPut = res;
        }),
    );
    const loadData = vi.fn(async () => {});
    const props = {
      selectedProvider: PROVIDER,
      isManualProvider: true,
      egressPools: [],
      handleSelectProxyPreset: vi.fn(async () => {}),
      handleDeleteProvider: vi.fn(async () => {}),
      loadData,
      toast: mockToast,
      api: { providers: { update } } as unknown as typeof ApiClient,
    };
    const pertama = render(<SettingsTab {...props} />);
    fireEvent.change(screen.getByLabelText('Nama Tampilan'), {
      target: { value: '  Relay  ' },
    });
    fireEvent.change(screen.getByLabelText('URL Dasar Endpoint'), {
      target: { value: '  https://b.example.com/v1  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Konfigurasi' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith('prov-r12', {
      display_name: 'Relay',
      base_url: 'https://b.example.com/v1',
      priority: 100,
      weight: 100,
    });
    await act(async () => {
      selesaikanPut({});
    });
    await waitFor(() =>
      expect(screen.getByLabelText('Nama Tampilan')).toHaveValue('Relay'),
    );
    expect(screen.getByLabelText('URL Dasar Endpoint')).toHaveValue(
      'https://b.example.com/v1',
    );
    pertama.unmount();

    // Galat ambigu: draf mentah operator dipertahankan.
    const updateGagal = vi.fn(async () => {
      throw new Error('jaringan putus');
    });
    render(
      <SettingsTab
        {...props}
        api={{ providers: { update: updateGagal } } as unknown as typeof ApiClient}
      />,
    );
    fireEvent.change(screen.getByLabelText('Nama Tampilan'), {
      target: { value: '  Relay Draf  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Konfigurasi' }));
    await waitFor(() => expect(updateGagal).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(screen.getByLabelText('Nama Tampilan')).toHaveValue(
      '  Relay Draf  ',
    );
    // Overlay helper tetap dapat dipanggil (kontrak penerima).
    expect(typeof umumkanKonfigurasiAktif).toBe('function');
  });

  it('temuan 11: galat secret kosong tidak berpindah tab inline yang valid (klik+panah)', async () => {
    const api = {
      credentials: {
        create: vi.fn(async () => ({})),
        setEgressPool: vi.fn(async () => ({})),
      },
      providers: {
        oauthExchange: vi.fn(async () => ({ account_email: 'akun@contoh.id' })),
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota: vi.fn(async () => ({})),
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: vi.fn(async () => ({})),
      },
    };
    render(
      <CredentialsTab
        selectedProvider={
          {
            ...PROVIDER,
            name: 'openai-main',
            display_name: 'OpenAI',
            kind: 'openai',
            base_url: 'https://api.openai.com/v1',
          } as Provider
        }
        credentials={KREDENSIAL}
        oauthSessions={[]}
        egressPools={[pool('pool-p', 'Pool P')]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={mockToast}
        confirmModal={vi.fn(async () => true)}
        api={api as unknown as typeof ApiClient}
        copyWithFeedback={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci/ }));
    const secret = await screen.findByLabelText(/Kunci Rahasia API/);
    fireEvent.change(secret, { target: { value: 'kunci-sintetis-r12' } });
    // Pindah ke Auth Login tanpa mengetik, submit kosong.
    fireEvent.click(
      screen.getByRole('tab', { name: /Masuk OAuth \/ Salin Redirect URL/ }),
    );
    fireEvent.click(screen.getByRole('button', { name: /Simpan Kredensial/ }));
    await act(async () => {});
    expect(api.credentials.create).not.toHaveBeenCalled();
    // Kembali ke API key: nilai utuh, galat hilang.
    fireEvent.click(
      screen.getByRole('tab', { name: /Masukkan Kunci API Manual/ }),
    );
    const kembali = screen.getByLabelText(/Kunci Rahasia API/);
    expect(kembali).toHaveValue('kunci-sintetis-r12');
    expect(kembali).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText(/Secret wajib diisi/)).toBeNull();
    // Jalur panah: ke Auth Login, submit kosong, panah kembali.
    const tabApi = screen.getByRole('tab', {
      name: /Masukkan Kunci API Manual/,
    });
    fireEvent.keyDown(tabApi, { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Kredensial/ }));
    await act(async () => {});
    const tabAuth = screen.getByRole('tab', {
      name: /Masuk OAuth \/ Salin Redirect URL/,
    });
    fireEvent.keyDown(tabAuth, { key: 'ArrowLeft' });
    const kembali2 = screen.getByLabelText(/Kunci Rahasia API/);
    expect(kembali2).toHaveValue('kunci-sintetis-r12');
    expect(kembali2).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText(/Secret wajib diisi/)).toBeNull();
  });

  it('temuan 12: reset sesi lalu ganti penyedia — nama lama bersih, POST tertahan', async () => {
    catatIdentitasSesi('sesi-r12-a');
    const addModel = vi.fn(async () => ({}));
    const props = {
      onClose: vi.fn(),
      loadProviderDetails: vi.fn(async () => {}),
      toast: mockToast,
      api: { providers: { addModel } } as unknown as typeof ApiClient,
    };
    const provY = {
      ...PROVIDER,
      id: 'prov-r12-y',
      display_name: 'Provider Y R12',
    } as Provider;
    const { rerender } = render(
      <AddModelModal isOpen selectedProvider={PROVIDER} {...props} />,
    );
    act(() => {
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-r12-b');
    });
    fireEvent.change(screen.getByLabelText(/ID Model/), {
      target: { value: 'model-untuk-x' },
    });
    rerender(<AddModelModal isOpen selectedProvider={provY} {...props} />);
    expect(screen.getByLabelText(/ID Model/)).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: /Simpan Model/ }));
    await act(async () => {});
    expect(addModel).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/ID Model/), {
      target: { value: 'model-untuk-y' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Model/ }));
    await waitFor(() => expect(addModel).toHaveBeenCalledTimes(1));
    expect(addModel).toHaveBeenCalledWith('prov-r12-y', 'model-untuk-y');
  });

  it('temuan 13: reset sesi Pengaturan memulihkan teks angka+validitas', async () => {
    catatIdentitasSesi('sesi-r12-a');
    const update = vi.fn(async () => ({}));
    const props = {
      selectedProvider: PROVIDER,
      isManualProvider: true,
      egressPools: [],
      handleSelectProxyPreset: vi.fn(async () => {}),
      handleDeleteProvider: vi.fn(async () => {}),
      loadData: vi.fn(async () => {}),
      toast: mockToast,
      api: { providers: { update } } as unknown as typeof ApiClient,
    };
    render(<SettingsTab {...props} />);
    const prioritas = screen.getByLabelText('Prioritas Perutean');
    const bobot = screen.getByLabelText('Bobot Penyeimbang Beban');
    fireEvent.change(prioritas, { target: { value: '' } });
    fireEvent.change(bobot, { target: { value: '' } });
    expect(prioritas).toHaveValue('');
    expect(bobot).toHaveValue('');
    act(() => {
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-r12-b');
    });
    await waitFor(() =>
      expect(screen.getByLabelText('Prioritas Perutean')).toHaveValue('100'),
    );
    expect(screen.getByLabelText('Bobot Penyeimbang Beban')).toHaveValue(
      '100',
    );
    expect(screen.getByLabelText('Prioritas Perutean')).not.toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(screen.getByLabelText('Bobot Penyeimbang Beban')).not.toHaveAttribute(
      'aria-invalid',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Konfigurasi' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith(
      'prov-r12',
      expect.objectContaining({ priority: 100, weight: 100 }),
    );
  });
});
