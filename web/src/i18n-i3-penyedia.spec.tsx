import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ProviderCard } from './components/providers/ProviderCard';
import { KuotaSesiPanel } from './components/providers/KuotaSesiPanel';
import { AddModelModal } from './components/providers/AddModelModal';
import { aturBahasaAktif, t } from './lib/bahasa/inti';
import { kamusId } from './lib/bahasa/kamus-id';
import { kamusEn } from './lib/bahasa/kamus-en';
import { CredentialsTab } from './components/providers/CredentialsTab';
import { CreateProviderModal } from './components/providers/CreateProviderModal';
import { APIKeyCard } from './components/apikeys/APIKeyCard';
import { ToastProvider } from './context/ToastContext';
import type { APIKey, Credential } from './types';
import type { Provider } from './types';

// PR-I3 bagian 1: satu uji render en untuk permukaan penyedia
// (pola PR-I2) — bukan duplikasi suite id. Nilai id identik
// kata-per-kata dijaga suite lama yang tak diubah + paritas.spec.

const provider = {
  id: 'p1',
  name: 'openai-main',
  display_name: 'OpenAI Production',
  kind: 'openai',
  base_url: 'https://api.openai.com/v1',
  enabled: true,
  priority: 1,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 3,
  consecutive_failures: 0,
  credential_strategy: 'priority',
  last_health_status: 'healthy',
  last_latency_ms: 145,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as Provider;

afterEach(() => aturBahasaAktif('id'));

describe('i18n PR-I3 bagian 1: permukaan penyedia berbahasa Inggris', () => {
  it('ProviderCard: label, aria, dan ringkasan kredensial Inggris (jamak satu)', () => {
    aturBahasaAktif('en');
    render(
      <ProviderCard
        provider={provider}
        poolSummary={{
          credentials: [
            { id: 'c1', label: 'kunci-1', enabled: true },
          ] as never,
          oauthSessions: [],
        }}
        isCustom={false}
        onOpenDrawer={vi.fn()}
        onProbe={vi.fn()}
        onQuickAddAccount={vi.fn()}
        onCopyBaseUrl={vi.fn()}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByText('Direct (No Proxy)')).toBeInTheDocument();
    expect(screen.getByText('1 Active Credential · Priority')).toBeInTheDocument();
    expect(screen.getByText('Test Latency')).toBeInTheDocument();
    expect(
      screen.getByLabelText('Test connection latency for OpenAI Production'),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Manage models and accounts for provider OpenAI Production'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Kredensial Aktif|Uji Latensi|Langsung/)).not.toBeInTheDocument();
  });

  it('KuotaSesiPanel: sisa, setel ulang relatif, dan kaki Inggris', () => {
    aturBahasaAktif('en');
    render(
      <KuotaSesiPanel
        data={{
          session_id: 'sess-1',
          account_email: 'akun@example.com',
          status: 'ok',
          diambil_pada: new Date().toISOString(),
          dari_cache: true,
          groups: [
            {
              display_name: 'Gemini Models',
              buckets: [
                {
                  bucket_id: 'b1',
                  display_name: 'Gemini 5h',
                  window: '5h',
                  remaining_fraction: 0.82,
                  reset_time: new Date(Date.now() + 135 * 60000 + 30000).toISOString(),
                  disabled: false,
                },
                {
                  bucket_id: 'b2',
                  display_name: 'Gemini Weekly',
                  window: '',
                  remaining_fraction: null,
                  reset_time: '',
                  disabled: true,
                },
              ],
            },
          ],
        }}
      />,
    );
    expect(screen.getByText('82% remaining')).toBeInTheDocument();
    expect(screen.getByText('Remaining unknown')).toBeInTheDocument();
    expect(screen.getByText('Disabled')).toBeInTheDocument();
    expect(screen.getByText(/Resets .*\(in 2h 15m\)/)).toBeInTheDocument();
    expect(screen.getByText('Reset time unknown')).toBeInTheDocument();
    expect(screen.getByText(/Fetched .*· from cache/)).toBeInTheDocument();
  });

  it('AddModelModal: judul, label, placeholder, dan tombol Inggris', () => {
    aturBahasaAktif('en');
    render(
      <AddModelModal
        isOpen
        onClose={vi.fn()}
        selectedProvider={provider}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn() }}
        api={{} as never}
      />,
    );
    expect(screen.getByText('Add Model Manually — OpenAI Production')).toBeInTheDocument();
    expect(screen.getByLabelText(/Model ID/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText('e.g. gpt-4o')).toBeInTheDocument();
    expect(screen.getByText('As per the provider documentation.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save Model/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });
});

// PR-I3 bagian 2: permukaan CreateProviderModal + CredentialsTab +
// komponen apikeys. Nama bawaan kredensial mengikuti bahasa saat
// dibuat (keputusan Arpay): nilai id tetap tepat, en dari kamus.
describe('i18n PR-I3 bagian 2: kredensial & kunci API berbahasa Inggris', () => {
  const renderTab = (credentials: Credential[]) =>
    render(
      <CredentialsTab
        selectedProvider={provider}
        credentials={credentials}
        oauthSessions={[]}
        egressPools={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={{} as never}
        copyWithFeedback={vi.fn()}
      />,
    );

  it('CredentialsTab en: strategi, kosong, dan nama bawaan Primary API Key', () => {
    aturBahasaAktif('en');
    renderTab([]);
    expect(screen.getByText('Credentials & Account Pool · AES-256-GCM')).toBeInTheDocument();
    expect(screen.getByText('Inter-Account Rotation Strategy')).toBeInTheDocument();
    expect(screen.getByText('No API key credentials for this provider yet.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Add Your First API Key/ }));
    const label = screen.getByLabelText('Credential Label') as HTMLInputElement;
    expect(label.value).toBe('Primary API Key');
    expect(label.placeholder).toBe('e.g. Primary API Key');
    expect(screen.getByRole('button', { name: /Save Credential/ })).toBeInTheDocument();
    expect(screen.queryByText(/Kunci API Utama|Simpan Kredensial/)).not.toBeInTheDocument();
  });

  it('nama bawaan cadangan en: Backup Account #2 saat sudah ada kredensial', () => {
    aturBahasaAktif('en');
    renderTab([
      {
        id: 'c1', provider_id: 'p1', label: 'Existing', masked_hint: 'sk-****aaaa',
        enabled: true, priority: 0, auth_failures: 0, is_primary: true,
        created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
      } as unknown as Credential,
    ]);
    fireEvent.click(screen.getByRole('button', { name: /Add Key/ }));
    const label = screen.getByLabelText('Credential Label') as HTMLInputElement;
    expect(label.value).toBe('Backup Account #2');
  });

  it('CreateProviderModal en: judul manual dan label bawaan Primary Key', () => {
    aturBahasaAktif('en');
    render(
      <ToastProvider>
        <CreateProviderModal
          isOpen
          onClose={vi.fn()}
          selectedPreset={null}
          providers={[]}
          egressPools={[]}
          loadData={vi.fn(async () => {})}
          handleOpenDrawer={vi.fn()}
          toast={{ success: vi.fn(), error: vi.fn(), warn: vi.fn() }}
          api={{} as never}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Add AI Provider Manually')).toBeInTheDocument();
    const label = screen.getByLabelText(/Account Name \/ Credential Label/) as HTMLInputElement;
    expect(label.value).toBe('Primary Key');
    expect(label.placeholder).toBe('e.g. Office Team Account');
    expect(screen.getByRole('button', { name: /Register Provider/ })).toBeInTheDocument();
  });

  it('APIKeyCard en: status, kedaluwarsa, cakupan, dan aksi Inggris', () => {
    aturBahasaAktif('en');
    render(
      <ToastProvider>
        <APIKeyCard
          apiKey={{
            id: 'k1', name: 'Client Key', masked_key: 'sk-••••1234', prefix: 'sk_test_',
            scopes: [], allowed_models: [], allowed_providers: [], enabled: true,
            created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
          } as unknown as APIKey}
          onOpenAllowed={vi.fn()}
          onRotate={vi.fn()}
          onToggleEnabled={vi.fn()}
          onDelete={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('No Expiry')).toBeInTheDocument();
    expect(screen.getByText('TEST')).toBeInTheDocument();
    expect(screen.getAllByText('Allowed Scope')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Disable API key Client Key' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rotate the API key for Client Key' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Permanently delete API key Client Key' })).toBeInTheDocument();
    expect(screen.queryByText(/Tanpa Kedaluwarsa|Cakupan yang Diizinkan/)).not.toBeInTheDocument();
  });

  it('nama bawaan kamus: id tepat kata-per-kata, en mengikuti bahasa', () => {
    expect(kamusId['penyedia.namaBawaanKunciUtama']).toBe('Kunci API Utama');
    expect(kamusEn['penyedia.namaBawaanKunciUtama']).toBe('Primary API Key');
    expect(kamusId['penyedia.tokenSesiAntigravity']).toBe('Token Sesi Antigravity');
    expect(kamusEn['penyedia.tokenSesiAntigravity']).toBe('Antigravity Session Token');
    expect(kamusId['penyedia.kredensialMasukAuth']).toBe('Kredensial Masuk Auth');
    expect(t('penyedia.akunCadanganNomor', { nomor: 3 })).toBe('Akun Cadangan #3');
    aturBahasaAktif('en');
    expect(t('penyedia.akunCadanganNomor', { nomor: 3 })).toBe('Backup Account #3');
    expect(t('penyedia.kredensialMasukAuth')).toBe('Auth Sign-in Credential');
  });
});
