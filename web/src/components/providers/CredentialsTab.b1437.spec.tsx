import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import type { api as ApiClient } from '../../api/client';
import type { OAuthSession, Provider } from '../../types';

// B-1437 (Putaran Bersih Logika #38, K38-05): backend tidak pernah
// menerbitkan avatar_url pada sesi OAuth (OAuthSessionMeta tak punya
// bidang itu) — cabang <img> di kartu sesi adalah kode mati yang tak
// pernah terjangkau. Kini avatar selalu inisial huruf dari email akun;
// spek ini mengunci tidak adanya <img> avatar dan tampilnya inisial.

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

// Bentuk persis yang diterbitkan backend: tanpa avatar_url.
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

describe('CredentialsTab — avatar sesi OAuth selalu inisial (B-1437)', () => {
  it('tidak merender <img> avatar; inisial dari email tampil', () => {
    const { container } = render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={[]}
        oauthSessions={[SESI_OAUTH]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
      />,
    );
    expect(screen.getByText('akun@example.com')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('A')).toBeInTheDocument();
  });
});
