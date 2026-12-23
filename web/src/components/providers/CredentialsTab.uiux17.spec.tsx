import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import type { api as ApiClient } from '../../api/client';
import type { Credential, OAuthSession, Provider } from '../../types';

// B-984 (Putaran Bersih UI/UX #17, L3-K01): dua toggle di tab
// kredensial tanpa penjaga pending — alihkan sesi OAuth dan
// alihkan kredensial. Pembanding sehat: Toggle ProviderCard
// ber-disabled={isToggling}. Spec ini mengunci penjaga yang
// sama pada keduanya: selama aksi berjalan tombol nonaktif dan
// klik ulang tidak mengirim aksi kedua; sesudah selesai tombol
// aktif kembali. Penjaga sesi OAuth hidup di tab ini; penjaga
// kredensial diteruskan dari Providers sebagai prop
// togglingKeyIds (state pending tinggal di pemilik handler).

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

const SESI_OAUTH = {
  id: 'sesi-1',
  provider_id: 'prov-uji',
  credential_id: 'cred-1',
  account_email: 'akun@example.com',
  client_id: 'client-uji',
  redirect_uri: 'https://example.com/callback',
  scopes: [],
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as OAuthSession;

const KREDENSIAL = [
  {
    // ID sengaja BUKAN 'cred-1': kredensial yang terikat ke sesi
    // OAuth (s.credential_id === c.id) tersaring dari
    // directCredentials dan tidak tampil sebagai kartu reguler.
    id: 'cred-2',
    provider_id: 'prov-uji',
    label: 'Kunci Uji Aktif',
    masked_hint: 'sk-****aaaa',
    enabled: true,
    weight: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
] as unknown as Credential[];

const mockToggleOAuthSession = vi.fn(async (): Promise<void> => {});
const mockToggleKey = vi.fn(async (_cred: Credential): Promise<void> => {});

const apiStub = {
  credentials: { setEgressPool: vi.fn(async () => ({})) },
  providers: {
    setCredentialStrategy: vi.fn(async () => ({})),
    refreshOAuth: vi.fn(async () => ({})),
    oauthSessionQuota: vi.fn(async () => ({})),
    toggleOAuthSession: (...args: unknown[]) =>
      (mockToggleOAuthSession as (...a: unknown[]) => Promise<unknown>)(...args),
    deleteOAuthSession: vi.fn(async () => ({})),
  },
} as unknown as typeof ApiClient;

function renderTab(propsTambahan: Record<string, unknown> = {}) {
  return render(
    <CredentialsTab
      selectedProvider={PROVIDER}
      credentials={KREDENSIAL}
      oauthSessions={[SESI_OAUTH]}
      handleToggleKey={(cred: Credential) => mockToggleKey(cred)}
      handleDeleteKey={vi.fn()}
      loadProviderDetails={vi.fn(async () => {})}
      toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
      confirmModal={vi.fn(async () => true)}
      api={apiStub}
      copyWithFeedback={vi.fn()}
      {...propsTambahan}
    />,
  );
}

describe('CredentialsTab — penjaga pending toggle sesi OAuth + kredensial (B-984)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockToggleOAuthSession.mockResolvedValue(undefined);
    mockToggleKey.mockResolvedValue(undefined);
  });

  it('sesi OAuth: selama toggle berjalan tombol nonaktif, klik ulang tidak mengirim PUT kedua', async () => {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    mockToggleOAuthSession.mockImplementation(() => promise);
    renderTab();

    const tombol = screen.getByRole('button', {
      name: 'Nonaktifkan akun OAuth ke mode siaga',
    });
    fireEvent.click(tombol);
    expect(mockToggleOAuthSession).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    fireEvent.click(tombol);
    expect(mockToggleOAuthSession).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve();
    });
    expect(tombol).not.toBeDisabled();
  });

  it('kredensial: saat togglingKeyIds menunjuk kredensial ini tombol nonaktif, klik tidak mengirim aksi kedua', async () => {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    mockToggleKey.mockImplementation(() => promise);
    const { rerender } = renderTab({ togglingKeyIds: new Set() });

    const tombol = screen.getByRole('button', {
      name: 'Nonaktifkan kunci API ke mode siaga',
    });
    fireEvent.click(tombol);
    expect(mockToggleKey).toHaveBeenCalledTimes(1);
    // Induk (Providers) menandai kredensial ini sedang ditoggle.
    rerender(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={KREDENSIAL}
        oauthSessions={[SESI_OAUTH]}
        handleToggleKey={(cred: Credential) => mockToggleKey(cred)}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
        togglingKeyIds={new Set(['cred-2'])}
      />,
    );
    expect(tombol).toBeDisabled();
    fireEvent.click(tombol);
    expect(mockToggleKey).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve();
    });
  });
});
