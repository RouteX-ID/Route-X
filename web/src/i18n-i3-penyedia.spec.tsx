import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { ProviderCard } from './components/providers/ProviderCard';
import { KuotaSesiPanel } from './components/providers/KuotaSesiPanel';
import { AddModelModal } from './components/providers/AddModelModal';
import { aturBahasaAktif, t } from './lib/bahasa/inti';
import { kamusId } from './lib/bahasa/kamus-id';
import { kamusEn } from './lib/bahasa/kamus-en';
import { CredentialsTab } from './components/providers/CredentialsTab';
import { CreateProviderModal } from './components/providers/CreateProviderModal';
import { APIKeyCard } from './components/apikeys/APIKeyCard';
import { ToastProvider, useToast } from './context/ToastContext';
import { KNOWN_PROVIDERS } from './components/providers/ProviderIcons';
import { InputBilangan } from './components/common/InputBilangan';
import { CreateAPIKeyDrawer } from './components/apikeys/CreateAPIKeyDrawer';
import { parseJumlahUsd } from './utils/money';
import { pesanHasilSinkron } from './components/providers/providerMatching';
import { usePenjagaPerubahan } from './lib/usePenjagaPerubahan';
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
    // Audit tahap 3: egressTerukur eksplisit — label Direct hanya
    // sah bila daftar pool sudah terukur.
    render(
      <ProviderCard
        provider={provider}
        egressTerukur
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
    fireEvent.click(screen.getByRole('button', { name: 'Key details Client Key' }));
    expect(screen.getByText('No Expiry')).toBeInTheDocument();
    expect(screen.getByText('TEST')).toBeInTheDocument();
    expect(screen.getAllByText('Allowed Scope')).toHaveLength(1);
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

// Ronde perbaikan Blacksmith PR #167: regresi per temuan.
describe('i18n PR-I3 ronde Blacksmith: preset, label bawaan, validasi, konfirmasi, sinkron', () => {
  it('#1 preset Ollama + Antigravity tampil Inggris penuh (tag/bantuan/petunjuk/label)', () => {
    aturBahasaAktif('en');
    const ollama = KNOWN_PROVIDERS.find((preset) => preset.id === 'ollama')!;
    const { unmount } = render(
      <ToastProvider>
        <CreateProviderModal
          isOpen onClose={vi.fn()} selectedPreset={ollama} providers={[]} egressPools={[]}
          loadData={vi.fn(async () => {})} handleOpenDrawer={vi.fn()}
          toast={{ success: vi.fn(), error: vi.fn(), warn: vi.fn() }} api={{} as never}
        />
      </ToastProvider>,
    );
    expect(screen.getByText(/Dialect: openai_compatible • Offline \/ Self-Hosted/)).toBeInTheDocument();
    expect(screen.getByText('Default port: 11434')).toBeInTheDocument();
    expect(screen.getByText(/Make sure the Ollama daemon is running/)).toBeInTheDocument();
    expect(screen.queryByText(/Luring|Port bawaan|Pastikan daemon/)).not.toBeInTheDocument();
    unmount();
    const antigravity = KNOWN_PROVIDERS.find((preset) => preset.id === 'antigravity')!;
    render(
      <ToastProvider>
        <CreateProviderModal
          isOpen onClose={vi.fn()} selectedPreset={antigravity} providers={[]} egressPools={[]}
          loadData={vi.fn(async () => {})} handleOpenDrawer={vi.fn()}
          toast={{ success: vi.fn(), error: vi.fn(), warn: vi.fn() }} api={{} as never}
        />
      </ToastProvider>,
    );
    expect(screen.getByText(/Multi-Account OAuth Fallback/)).toBeInTheDocument();
    expect(screen.getByText('Sign in with a Google Antigravity Account')).toBeInTheDocument();
    expect(screen.getByText(/open the Google authorization page/)).toBeInTheDocument();
  });

  const renderTabSimpan = (create: ReturnType<typeof vi.fn>) =>
    render(
      <CredentialsTab
        selectedProvider={provider} credentials={[]} oauthSessions={[]} egressPools={[]}
        handleToggleKey={vi.fn()} handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={{ credentials: { create } } as never}
        copyWithFeedback={vi.fn()}
      />,
    );

  it('#2 label bawaan belum-tersentuh mengikuti bahasa saat simpan (ganti bahasa form terbuka)', async () => {
    const create = vi.fn(async (_id: string, _body: { label: string }) => ({}));
    renderTabSimpan(create);
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }));
    const label = screen.getByLabelText('Label Kredensial') as HTMLInputElement;
    expect(label.value).toBe('Kunci API Utama');
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), { target: { value: 'sk-uji' } });
    act(() => aturBahasaAktif('en'));
    expect((screen.getByLabelText('Credential Label') as HTMLInputElement).value).toBe('Primary API Key');
    fireEvent.click(screen.getByRole('button', { name: /Save Credential/ }));
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][1]).toMatchObject({ label: 'Primary API Key' });
  });

  it('#2 edit manual label dipertahankan saat ganti bahasa + tersimpan apa adanya', async () => {
    const create = vi.fn(async (_id: string, _body: { label: string }) => ({}));
    renderTabSimpan(create);
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }));
    fireEvent.change(screen.getByLabelText('Label Kredensial'), { target: { value: 'Label Saya' } });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), { target: { value: 'sk-uji' } });
    act(() => aturBahasaAktif('en'));
    expect((screen.getByLabelText('Credential Label') as HTMLInputElement).value).toBe('Label Saya');
    fireEvent.click(screen.getByRole('button', { name: /Save Credential/ }));
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][1]).toMatchObject({ label: 'Label Saya' });
  });

  it('#2 modal buat penyedia: bawaan mengikuti bahasa, edit manual dipertahankan', () => {
    const { unmount } = render(
      <ToastProvider>
        <CreateProviderModal
          isOpen onClose={vi.fn()} selectedPreset={null} providers={[]} egressPools={[]}
          loadData={vi.fn(async () => {})} handleOpenDrawer={vi.fn()}
          toast={{ success: vi.fn(), error: vi.fn(), warn: vi.fn() }} api={{} as never}
        />
      </ToastProvider>,
    );
    expect((screen.getByLabelText(/Nama Akun/) as HTMLInputElement).value).toBe('Kunci Utama');
    act(() => aturBahasaAktif('en'));
    expect((screen.getByLabelText(/Account Name/) as HTMLInputElement).value).toBe('Primary Key');
    unmount();
    act(() => aturBahasaAktif('id'));
    render(
      <ToastProvider>
        <CreateProviderModal
          isOpen onClose={vi.fn()} selectedPreset={null} providers={[]} egressPools={[]}
          loadData={vi.fn(async () => {})} handleOpenDrawer={vi.fn()}
          toast={{ success: vi.fn(), error: vi.fn(), warn: vi.fn() }} api={{} as never}
        />
      </ToastProvider>,
    );
    fireEvent.change(screen.getByLabelText(/Nama Akun/), { target: { value: 'Akun Kantor Saya' } });
    act(() => aturBahasaAktif('en'));
    expect((screen.getByLabelText(/Account Name/) as HTMLInputElement).value).toBe('Akun Kantor Saya');
  });

  it('#3 validasi klien berkunci: money + InputBilangan mengikuti bahasa', () => {
    aturBahasaAktif('en');
    const hasil = parseJumlahUsd('abc');
    expect(hasil.ok).toBe(false);
    if (!hasil.ok) {
      expect(hasil.kunci).toBe('umum.formatJumlahTidakValid');
      expect(hasil.pesan).toMatch(/^Invalid amount format/);
    }
    act(() => aturBahasaAktif('id'));
    render(<InputBilangan ariaLabel="Angka" value={5} onChange={vi.fn()} min={1} max={10} />);
    fireEvent.change(screen.getByLabelText('Angka'), { target: { value: '99' } });
    expect(screen.getByText('Nilai maksimal 10.')).toBeInTheDocument();
    act(() => aturBahasaAktif('en'));
    expect(screen.getByText('Maximum value 10.')).toBeInTheDocument();
  });

  it('#3/#5 drawer kunci API: galat inline anggaran + nama kosong mengikuti ganti bahasa', () => {
    // Temuan Blacksmith ronde 2 PR #167: uji lama mulai langsung
    // Inggris dan mencari teks di seluruh dokumen — bisa lolos
    // dari toast saja. Kini galat INLINE per id dibuktikan
    // berganti bahasa saat form tetap terbuka.
    aturBahasaAktif('en');
    render(
      <ToastProvider>
        <CreateAPIKeyDrawer isOpen onClose={vi.fn()} onSubmit={vi.fn(async () => {})} />
      </ToastProvider>,
    );
    fireEvent.change(screen.getByLabelText(/Client Key Name/), { target: { value: 'Klien' } });
    fireEvent.change(screen.getByLabelText(/Monthly Budget Limit/), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: /Generate API Key/ }));
    const galatAnggaran = () => document.getElementById('key-anggaran-galat');
    expect(galatAnggaran()).toHaveTextContent(/Invalid amount format/);
    act(() => aturBahasaAktif('id'));
    expect(galatAnggaran()).toHaveTextContent(/Format jumlah tidak valid/);
    // Nama kosong, pola yang sama (arah sebaliknya): kosongkan
    // nama + anggaran sah, submit dalam bahasa Indonesia, lalu
    // ganti ke Inggris selagi galat inline tampil.
    fireEvent.change(screen.getByLabelText(/Nama Kunci Klien/), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText(/Batas Anggaran Bulanan/), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: /Hasilkan Kunci API/ }));
    const galatNama = () => document.getElementById('api-key-name-galat');
    expect(galatNama()).toHaveTextContent('Nama kunci wajib diisi.');
    act(() => aturBahasaAktif('en'));
    expect(galatNama()).toHaveTextContent('Key name is required.');
  });

  it('#4 konfirmasi: tombol batal bawaan + penjaga tutup dwibahasa', async () => {
    const Pemicu = () => {
      const { confirmModal } = useToast();
      const mintaTutup = usePenjagaPerubahan(confirmModal, true);
      return (
        <>
          <button onClick={() => void confirmModal({ title: 'Delete?', message: 'Sure?', confirmText: 'Delete', danger: true })}>hapus</button>
          <button onClick={() => void mintaTutup(() => {})}>tutup</button>
        </>
      );
    };
    aturBahasaAktif('en');
    render(
      <ToastProvider>
        <Pemicu />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'hapus' }));
    expect(await screen.findByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'tutup' }));
    expect(await screen.findByText('Discard Unsaved Changes?')).toBeInTheDocument();
    expect(screen.getByText('This form has unsaved changes. Closing now will discard them.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Yes, Discard Changes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stay Here' })).toBeInTheDocument();
  });

  it('#6 jamak drawer + Direct (Tanpa Proxy) dipertahankan; #7 pesan sinkron en dari field', () => {
    expect(kamusId['penyedia.modelSatu']).toBe('Model');
    expect(kamusEn['penyedia.modelSatu']).toBe('Model');
    expect(kamusEn['penyedia.tabModel']).toBe('Models');
    expect(kamusEn['penyedia.kunciSatu']).toBe('Key');
    expect(kamusEn['penyedia.tabKunci']).toBe('Keys');
    // Keputusan kosakata Arpay: label ini dipertahankan apa adanya.
    expect(kamusId['penyedia.langsungDirect']).toBe('Direct (Tanpa Proxy)');
    expect(kamusEn['penyedia.langsungDirect']).toBe('Direct (Tanpa Proxy)');
    const res = {
      count: 1,
      failed_count: 2,
      stale_models: ['model-lama'],
      message: 'Berhasil menyinkronkan 1 model dari provider OpenAI; 2 model gagal disimpan (lihat log server); 1 model terpasang tidak lagi ada di upstream: model-lama — tidak diubah, menunggu keputusan operator',
    };
    expect(pesanHasilSinkron(res, 'OpenAI', 'id')).toBe(res.message);
    aturBahasaAktif('en');
    expect(pesanHasilSinkron(res, 'OpenAI', 'en')).toBe(
      'Successfully synced 1 model from provider OpenAI; 2 models failed to save (see server log); 1 installed model is no longer available upstream: model-lama — left unchanged, awaiting operator decision',
    );
  });
});
