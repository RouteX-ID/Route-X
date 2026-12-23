import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, fireEvent, act, waitFor } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import type { api as ApiClient } from '../../api/client';
import type { Credential, OAuthSession, Provider } from '../../types';

// B-899 (Putaran Bersih UI/UX #8): title tombol segarkan sesi OAuth
// disamakan persis dengan aria-labelnya — "Segarkan token akses
// OAuth sekarang" (B-1195, Putaran #24: "access token" generik menjadi
// "token akses"). Title lama "Refresh Access Token Sekarang via
// Google OAuth" memberi nama berbeda untuk kontrol yang sama dan
// tidak boleh kembali.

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

describe('CredentialsTab — tooltip tombol segarkan OAuth (B-899)', () => {
  it('title tombol segarkan persis sama dengan aria-labelnya', () => {
    render(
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

    const tombol = screen.getByRole('button', {
      name: 'Segarkan token akses OAuth sekarang',
    });
    expect(tombol).toHaveAttribute('title', 'Segarkan token akses OAuth sekarang');
    expect(tombol.getAttribute('title')).toBe(tombol.getAttribute('aria-label'));
  });
});

// B-902 (Putaran Bersih UI/UX #10): status aktif/siaga pada daftar
// API Key Reguler sebelumnya disampaikan WARNA SEMATA — titik
// emerald/abu di samping label + opasitas kartu — tanpa kata status,
// sementara pola benar titik+teks "Aktif/Siaga" ada di berkas yang
// sama (lencana sesi OAuth). Kata status wajib terbaca sebagai teks
// di baris kredensial itu sendiri, selalu tampil (tidak tersembunyi
// di lebar ponsel seperti teks tombol aksi), di samping titiknya.
// Tombol aksi di kartu menuliskan kata yang BERLAWANAN (aksi
// "Siaga" pada kartu aktif, aksi "Aktif" pada kartu siaga),
// sehingga teks status di dalam kartu tidak dapat tertukar dengannya.
const KREDENSIAL_UJI = [
  {
    id: 'cred-aktif',
    provider_id: 'prov-uji',
    label: 'Kunci Uji Aktif',
    masked_hint: 'sk-****aaaa',
    enabled: true,
    weight: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'cred-standby',
    provider_id: 'prov-uji',
    label: 'Kunci Uji Standby',
    masked_hint: 'sk-****bbbb',
    enabled: false,
    weight: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
] as unknown as Credential[];

describe('CredentialsTab — kata status kredensial reguler (B-902)', () => {
  const renderDaftar = () =>
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={KREDENSIAL_UJI}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
      />,
    );

  const kartuUntuk = (label: string): HTMLElement => {
    const kartu = screen.getByText(label).closest('div.rounded-xl');
    if (!kartu) throw new Error(`kartu untuk ${label} tidak ditemukan`);
    return kartu as HTMLElement;
  };

  it('kredensial aktif membawa kata status "Aktif" di samping titiknya', () => {
    renderDaftar();
    const kartu = kartuUntuk('Kunci Uji Aktif');
    const status = within(kartu).getByText('Aktif');
    expect(status.querySelector('span.rounded-full')).not.toBeNull();
    expect(status.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });

  it('kredensial standby membawa kata status "Siaga" di samping titiknya', () => {
    renderDaftar();
    const kartu = kartuUntuk('Kunci Uji Standby');
    const status = within(kartu).getByText('Siaga');
    expect(status.querySelector('span.rounded-full')).not.toBeNull();
    expect(status.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });
});

// B-907 (Putaran Bersih UI/UX #11): textarea tempel URL redirect /
// kode OAuth pada formulir hubungkan akun sebelumnya hanya
// didahului paragraf instruksi tanpa asosiasi programatik — nama
// aksesibelnya kosong. Kembarannya di CreateProviderModal
// berlabel htmlFor sungguhan ("Salin URL Redirect / Kode
// Otorisasi:"); textarea ini kini ber-aria-label dengan rumusan
// yang sama, tanpa mengubah rupa.
describe('CredentialsTab — nama aksesibel textarea OAuth (B-907)', () => {
  it('textarea tempel URL/kode bernama "Salin URL redirect atau kode otorisasi"', async () => {
    render(
      <CredentialsTab
        selectedProvider={{ ...PROVIDER, kind: 'google', base_url: 'https://daily-cloudcode-pa.googleapis.com' } as unknown as Provider}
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

    fireEvent.click(screen.getByRole('button', { name: /Hubungkan Akun Google/ }));

    const area = await screen.findByLabelText('Salin URL redirect atau kode otorisasi');
    expect(area.tagName).toBe('TEXTAREA');
  });
});

// B-911 (Putaran Bersih UI/UX #12): Select jalur keluar per baris
// sebelumnya tanpa label/aria-label — keterangan visual "Jalur
// Keluar (Proxy):" hanya <span> tak terasosiasi, sehingga nama
// aksesibel pemicu hanya nilai terpilihnya dan Select antarbaris
// tak terbedakan bagi teknologi bantu. Kini ber-aria-label dinamis
// per entitas (akun sesi / label kredensial).
describe('CredentialsTab — nama aksesibel Select egress per entitas (B-911)', () => {
  it('Select sesi bernama per akun dan Select kredensial bernama per label', () => {
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={KREDENSIAL_UJI}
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

    expect(
      screen.getByRole('button', { name: 'Jalur Keluar (Proksi) untuk akun akun@example.com' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Jalur Keluar (Proksi) untuk kredensial Kunci Uji Aktif' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Jalur Keluar (Proksi) untuk kredensial Kunci Uji Standby' }),
    ).toBeInTheDocument();
  });
});

// B-1024 (Putaran #18) MENGGANTIKAN penguncian B-916 untuk field ini:
// asterisk B-916 terbukti penanda wajib SEMU — handler mengganti label
// kosong dengan nama bawaan, jadi perilaku nyata adalah
// opsional-berbawaan. Penanda disamakan dengan perilaku: tanpa '*',
// tanpa required, bawaan dinyatakan di teks bantu. (Secret di formulir
// yang sama tetap wajib sungguhan dan tetap berasterisk.)
describe('CredentialsTab — penanda label kredensial jujur (B-1024)', () => {
  it('label tanpa asterisk, input tanpa required, teks bantu menyatakan bawaan', () => {
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={[]}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
        egressPools={[]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }));
    expect(screen.getByText('Label Kredensial')).toBeInTheDocument();
    expect(screen.queryByText('Label Kredensial *')).toBeNull();
    const input = document.getElementById('cred-label') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.required).toBe(false);
    expect(screen.getByText(/Boleh dikosongkan/)).toBeInTheDocument();
  });
});

// B-952 → B-1878 (supersesi sadar): sub-tab autentikasi inline
// (API key / auth login) adalah tab sejati (panel berganti), jadi
// pola tablist baku repo menggantikan aria-pressed B-952:
// role=tab + aria-selected + tabpanel terhubung.
describe('CredentialsTab — tablist sub-tab autentikasi inline (B-1878)', () => {
  it('sub-tab aktif ber-aria-selected true, yang lain false, dan berganti saat diklik', () => {
    render(
      <CredentialsTab
        selectedProvider={{
          ...PROVIDER,
          name: 'openai-main',
          base_url: 'https://api.openai.com/v1',
        }}
        credentials={[]}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
        egressPools={[]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }));
    const tabApiKey = screen.getByRole('tab', { name: /Masukkan Kunci API Manual/ });
    const tabAuthLogin = screen.getByRole('tab', { name: /Masuk OAuth \/ Salin Redirect URL/ });
    expect(tabApiKey).toHaveAttribute('aria-selected', 'true');
    expect(tabAuthLogin).toHaveAttribute('aria-selected', 'false');
    // B-1879: pasangan awal apikey ikut terkunci sebelum berpindah.
    expect(tabApiKey).toHaveAttribute('aria-controls', 'cred-tabpanel-apikey');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'cred-tabpanel-apikey');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'cred-tab-apikey');
    fireEvent.click(tabAuthLogin);
    expect(tabAuthLogin).toHaveAttribute('aria-selected', 'true');
    expect(tabApiKey).toHaveAttribute('aria-selected', 'false');
    // B-1879: pasangan aria-controls tab ↔ role=tabpanel terkunci.
    expect(tabAuthLogin).toHaveAttribute('aria-controls', 'cred-tabpanel-authlogin');
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('id', 'cred-tabpanel-authlogin');
    expect(panel).toHaveAttribute('aria-labelledby', 'cred-tab-authlogin');
  });
});

// B-921: menyalin kredensial B dalam <2 dtk setelah A tidak boleh
// dihapus timer milik A — umpan-balik mengikuti salin terakhir.
describe('CredentialsTab — timer salin lintas-item (B-921)', () => {
  it('salin B sebelum timer A selesai: centang B bertahan sampai 2 dtk setelah salin B', async () => {
    vi.useFakeTimers();
    try {
      render(
        <CredentialsTab
          selectedProvider={PROVIDER}
          credentials={KREDENSIAL_UJI}
          oauthSessions={[]}
          handleToggleKey={vi.fn()}
          handleDeleteKey={vi.fn()}
          loadProviderDetails={vi.fn(async () => {})}
          toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
          confirmModal={vi.fn(async () => true)}
          api={apiStub}
          copyWithFeedback={async (_t: string, _m: string, onCopied?: () => void) => { onCopied?.(); }}
          egressPools={[]}
        />,
      );
      const barisA = screen.getByText('Kunci Uji Aktif').closest('div');
      const barisB = screen.getByText('Kunci Uji Standby').closest('div');
      const tombolA = within(barisA as HTMLElement).getByRole('button', { name: 'Salin petunjuk token' });
      const tombolB = within(barisB as HTMLElement).getByRole('button', { name: 'Salin petunjuk token' });
      fireEvent.click(tombolA);
      await act(async () => {});
      act(() => { vi.advanceTimersByTime(1500); });
      fireEvent.click(tombolB);
      await act(async () => {});
      act(() => { vi.advanceTimersByTime(1500); });
      // Timer A (t=2000) sudah lewat; centang B wajib masih tampil.
      expect((barisB as HTMLElement).querySelector('svg.lucide-check, svg[class*="check"]')).toBeTruthy();
      act(() => { vi.advanceTimersByTime(600); });
      expect((barisB as HTMLElement).querySelector('svg.lucide-check, svg[class*="check"]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

// B-967: lencana kedaluwarsa sesi/token OAuth beku sejak render —
// formatExpiry() menilai Date.now() saat render tanpa detak, jadi
// lencana terus mengklaim "Kedaluwarsa dlm Nm (Segera disegarkan)"
// lama sesudah token sesungguhnya kedaluwarsa. Pola B-924/B-925:
// detak periodik menilai ulang status temporal tanpa render ulang
// dari induk. Spec fake-timer ini membuktikan lencana BERUBAH
// status saat waktu melewati kedaluwarsa.
describe('CredentialsTab — lencana kedaluwarsa sesi OAuth berdetak (B-967)', () => {
  it('melewati batas kedaluwarsa: lencana berubah menjadi Kedaluwarsa tanpa render ulang induk', () => {
    vi.useFakeTimers();
    try {
      const dasar = new Date('2026-11-12T00:00:00Z').getTime();
      vi.setSystemTime(dasar);
      const sesi = {
        ...SESI_OAUTH,
        expires_at: new Date(dasar + 10 * 60_000).toISOString(),
      } as unknown as OAuthSession;
      render(
        <CredentialsTab
          selectedProvider={PROVIDER}
          credentials={[]}
          oauthSessions={[sesi]}
          handleToggleKey={vi.fn()}
          handleDeleteKey={vi.fn()}
          loadProviderDetails={vi.fn(async () => {})}
          toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
          confirmModal={vi.fn(async () => true)}
          api={apiStub}
          copyWithFeedback={vi.fn()}
        />,
      );
      expect(screen.getByText('Kedaluwarsa dlm 10m (Segera disegarkan)')).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(11 * 60_000); });
      expect(screen.getByText('Kedaluwarsa (Menunggu Segarkan-Otomatis)')).toBeInTheDocument();
      expect(screen.queryByText('Kedaluwarsa dlm 10m (Segera disegarkan)')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

// B-946 (Putaran Bersih UI/UX #16): secret/token wajib pada form tambah
// kredensial wajib tampil sebagai galat inline GalatField terasosiasi ke
// field-nya (pola B-812) — bukan toast saja. Pesan persis pesan toast lama.
describe('CredentialsTab — galat inline secret wajib (B-946)', () => {
  it('secret kosong saat simpan → galat terhubung ke cred-secret', async () => {
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={[]}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }));
    const secret = await screen.findByLabelText(/Kunci Rahasia API/);
    fireEvent.click(screen.getByRole('button', { name: /Simpan Kredensial/ }));
    const galat = await screen.findByText(
      'Secret token atau URL redirect / kode otorisasi wajib diisi'
    );
    expect(galat.id).toBe('cred-secret-galat');
    expect(galat).toHaveAttribute('role', 'alert');
    expect(secret).toHaveAttribute('aria-invalid', 'true');
    expect(secret.getAttribute('aria-describedby')).toContain('cred-secret-galat');
  });
});

// B-998 (Putaran #17, L4-K11): email sesi + nama akun + label kredensial
// terpotong tanpa jalur baca penuh — nilai penuhnya tidak tampil di mana
// pun (tidak ada permukaan detail, tidak ada UI ubah label), jadi ketiga
// span truncate itu wajib membawa title dengan nilai penuhnya.
describe('CredentialsTab — title pengenal terpotong (B-998)', () => {
  const EMAIL_PANJANG = 'akun-sangat-panjang-yang-membedakan-dua-sesi-mirip@example.com';
  const NAMA_AKUN_PANJANG = 'Nama Akun Sangat Panjang Sekali';
  const SESI_PANJANG = {
    ...SESI_OAUTH,
    account_email: EMAIL_PANJANG,
    account_name: NAMA_AKUN_PANJANG,
  } as unknown as OAuthSession;

  const LABEL_PANJANG = 'Kunci API Produksi Cadangan Kedua Provider Utama Sekali';
  const KREDENSIAL_PANJANG = [
    {
      id: 'cred-panjang',
      provider_id: 'prov-uji',
      label: LABEL_PANJANG,
      masked_hint: 'sk-****cccc',
      enabled: true,
      weight: 1,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
  ] as unknown as Credential[];

  function renderTab(credentials: Credential[], oauthSessions: OAuthSession[]) {
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={credentials}
        oauthSessions={oauthSessions}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
      />,
    );
  }

  it('B-998: email sesi membawa title == email penuh', () => {
    renderTab([], [SESI_PANJANG]);
    expect(screen.getByText(EMAIL_PANJANG).getAttribute('title')).toBe(EMAIL_PANJANG);
  });

  it('B-998: nama akun sesi membawa title == nama akun penuh', () => {
    renderTab([], [SESI_PANJANG]);
    expect(screen.getByText(`(${NAMA_AKUN_PANJANG})`).getAttribute('title')).toBe(
      NAMA_AKUN_PANJANG,
    );
  });

  it('B-998: label kredensial membawa title == label penuh', () => {
    renderTab(KREDENSIAL_PANJANG, []);
    expect(screen.getByText(LABEL_PANJANG).getAttribute('title')).toBe(LABEL_PANJANG);
  });
});

// B-1007 (Putaran Bersih UI/UX #17, Lane 5 K-07): hasil kuota sesi
// OAuth cabang SUKSES dan MEMUAT wajib live region sopan
// (role="status" + aria-live="polite"); cabang galat SUDAH
// role="alert" dan tidak disentuh.
describe('CredentialsTab — live region hasil kuota (B-1007)', () => {
  const KUOTA_OK = {
    session_id: 'sesi-1',
    account_email: 'akun@example.com',
    status: 'ok',
    diambil_pada: new Date().toISOString(),
    dari_cache: false,
    groups: [],
  };

  const buatApiKuota = (oauthSessionQuota: unknown) =>
    ({
      credentials: { setEgressPool: vi.fn(async () => ({})) },
      providers: {
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota,
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: vi.fn(async () => ({})),
      },
    }) as unknown as typeof ApiClient;

  const renderTab = (apiKuota: ReturnType<typeof buatApiKuota>, sesiId = 'sesi-1') =>
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={[]}
        oauthSessions={[{ ...SESI_OAUTH, id: sesiId } as unknown as OAuthSession]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiKuota}
        copyWithFeedback={vi.fn()}
      />,
    );

  it('cabang memuat kuota terumumkan lewat role=status aria-live=polite', async () => {
    renderTab(buatApiKuota(vi.fn(() => new Promise(() => {}))), 'sesi-kuota-memuat');
    fireEvent.click(
      screen.getByRole('button', { name: 'Muat kuota akun akun@example.com (boleh dari cache)' }),
    );
    const memuat = await screen.findByText('Memuat kuota…');
    expect(memuat).toHaveAttribute('role', 'status');
    expect(memuat).toHaveAttribute('aria-live', 'polite');
  });

  it('cabang sukses kuota berada di dalam live region sopan', async () => {
    renderTab(buatApiKuota(vi.fn(async () => KUOTA_OK)), 'sesi-kuota-sukses');
    fireEvent.click(
      screen.getByRole('button', { name: 'Muat kuota akun akun@example.com (boleh dari cache)' }),
    );
    const isi = await screen.findByText('Tidak ada grup kuota pada respons ini.');
    const region = isi.closest('[role="status"]');
    expect(region).not.toBeNull();
    expect(region).toHaveAttribute('aria-live', 'polite');
  });

  it('cabang galat kuota tetap role=alert (tidak berubah)', async () => {
    renderTab(
      buatApiKuota(
        vi.fn(async () => {
          throw new Error('jaringan putus');
        }),
      ),
      'sesi-kuota-galat',
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Muat kuota akun akun@example.com (boleh dari cache)' }),
    );
    const galat = await screen.findByText('Gagal memuat kuota; coba lagi');
    expect(galat).toHaveAttribute('role', 'alert');
  });
});

// B-1255: lencana "Utama" pada strategi priority wajib mengikuti
// penanda is_primary dari server (hasil logika seleksi Active()),
// BUKAN indeks daftar — daftar tampil terbaru-dulu, jadi kredensial
// cadangan yang dibuat terakhir tampil PERTAMA tetapi tidak boleh
// berlabel "Utama".
describe('CredentialsTab — lencana utama dari penanda seleksi (B-1255)', () => {
  const PROVIDER_PRIORITY = {
    ...PROVIDER,
    credential_strategy: 'priority',
  } as unknown as Provider;

  const KREDENSIAL_B1255 = [
    {
      id: 'cred-cadangan-b1255',
      provider_id: 'prov-uji',
      label: 'Kunci Cadangan B1255',
      masked_hint: 'sk-****cad1',
      enabled: true,
      is_primary: false,
      weight: 1,
      created_at: '2026-01-02T00:00:00Z',
      updated_at: '2026-01-02T00:00:00Z',
    },
    {
      id: 'cred-utama-b1255',
      provider_id: 'prov-uji',
      label: 'Kunci Utama B1255',
      masked_hint: 'sk-****uta1',
      enabled: true,
      is_primary: true,
      weight: 1,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
  ] as unknown as Credential[];

  const kartuUntuk = (label: string): HTMLElement => {
    const kartu = screen.getByText(label).closest('div.rounded-xl');
    if (!kartu) throw new Error(`kartu untuk ${label} tidak ditemukan`);
    return kartu as HTMLElement;
  };

  it('kredensial bertanda is_primary berlabel "Utama" walau tampil kedua', () => {
    render(
      <CredentialsTab
        selectedProvider={PROVIDER_PRIORITY}
        credentials={KREDENSIAL_B1255}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
      />,
    );
    expect(within(kartuUntuk('Kunci Utama B1255')).getByText('Utama')).toBeTruthy();
    expect(within(kartuUntuk('Kunci Cadangan B1255')).getByText('Cadangan #1')).toBeTruthy();
    expect(within(kartuUntuk('Kunci Cadangan B1255')).queryByText('Utama')).toBeNull();
  });
});

// B-1293: nomor "Cadangan #N" wajib mengikuti urutan failover
// Active() untuk strategi 'priority' (priority asc, auth_failures
// asc, created_at asc), BUKAN posisi pada daftar tampil yang
// terbaru-dulu. Sebelum perbaikan, cadangan prioritas terendah
// (paling akhir diambil alih) justru bernomor #1 karena ia dibuat
// paling baru dan tampil pertama.
describe('CredentialsTab — nomor cadangan mengikuti urutan failover (B-1293)', () => {
  const PROVIDER_PRIORITY = {
    ...PROVIDER,
    credential_strategy: 'priority',
  } as unknown as Provider;

  const buatKredensial = (id: string, label: string, ekstra: Record<string, unknown>) => ({
    id,
    provider_id: 'prov-uji',
    label,
    masked_hint: `sk-****${id.slice(-4)}`,
    enabled: true,
    is_primary: false,
    weight: 1,
    updated_at: '2026-01-01T00:00:00Z',
    ...ekstra,
  });

  const renderTab = (credentials: Credential[]) => render(
    <CredentialsTab
      selectedProvider={PROVIDER_PRIORITY}
      credentials={credentials}
      oauthSessions={[]}
      handleToggleKey={vi.fn()}
      handleDeleteKey={vi.fn()}
      loadProviderDetails={vi.fn(async () => {})}
      toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
      confirmModal={vi.fn(async () => true)}
      api={apiStub}
      copyWithFeedback={vi.fn()}
    />,
  );

  const kartuUntuk = (label: string): HTMLElement => {
    const kartu = screen.getByText(label).closest('div.rounded-xl');
    if (!kartu) throw new Error(`kartu untuk ${label} tidak ditemukan`);
    return kartu as HTMLElement;
  };

  it('prioritas menengah bernomor #1 walau tampil kedua (daftar terbaru-dulu)', () => {
    // Urutan backend: created_at desc → C3 (p3, terbaru), C2 (p2), C1 (p1, utama).
    // Urutan failover: C1 utama, lalu C2 (#1), lalu C3 (#2).
    const kredensial = [
      buatKredensial('cred-c3-b1293', 'Kunci C3 B1293', { priority: 3, auth_failures: 0, created_at: '2026-01-03T00:00:00Z' }),
      buatKredensial('cred-c2-b1293', 'Kunci C2 B1293', { priority: 2, auth_failures: 0, created_at: '2026-01-02T00:00:00Z' }),
      buatKredensial('cred-c1-b1293', 'Kunci C1 B1293', { priority: 1, auth_failures: 0, is_primary: true, created_at: '2026-01-01T00:00:00Z' }),
    ] as unknown as Credential[];
    renderTab(kredensial);
    expect(within(kartuUntuk('Kunci C1 B1293')).getByText('Utama')).toBeTruthy();
    expect(within(kartuUntuk('Kunci C2 B1293')).getByText('Cadangan #1')).toBeTruthy();
    expect(within(kartuUntuk('Kunci C3 B1293')).getByText('Cadangan #2')).toBeTruthy();
  });

  it('auth_failures memecah seri prioritas yang sama, bukan umur kredensial', () => {
    // Prioritas sama (2): D2 lebih tua tetapi bersih (auth_failures 0),
    // D3 lebih baru tetapi kotor (auth_failures 7). Failover memilih
    // D2 lebih dulu → D2 #1, D3 #2, walau daftar menaruh D3 pertama.
    const kredensial = [
      buatKredensial('cred-d3-b1293', 'Kunci D3 B1293', { priority: 2, auth_failures: 7, created_at: '2026-01-03T00:00:00Z' }),
      buatKredensial('cred-d2-b1293', 'Kunci D2 B1293', { priority: 2, auth_failures: 0, created_at: '2026-01-02T00:00:00Z' }),
      buatKredensial('cred-d1-b1293', 'Kunci D1 B1293', { priority: 1, auth_failures: 0, is_primary: true, created_at: '2026-01-01T00:00:00Z' }),
    ] as unknown as Credential[];
    renderTab(kredensial);
    expect(within(kartuUntuk('Kunci D2 B1293')).getByText('Cadangan #1')).toBeTruthy();
    expect(within(kartuUntuk('Kunci D3 B1293')).getByText('Cadangan #2')).toBeTruthy();
  });
});

// B-1683 (PR #26, putaran 1 Neon): penghapusan tombol Batal ganda
// dikunci juga lewat uji runtime — formulir inline yang terbuka
// menampilkan tepat satu tombol "Batal", dan klik padanya menutup
// formulir (resetInlineForm -> isAddingKeyInline false).
describe('CredentialsTab — Batal tunggal formulir inline (B-1683)', () => {
  it('tepat satu tombol Batal saat formulir terbuka; klik menutup formulir', () => {
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={[]}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
        egressPools={[]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }));
    expect(document.getElementById('cred-secret')).not.toBeNull();
    const semuaBatal = screen.getAllByRole('button', { name: /^Batal$/ });
    expect(semuaBatal).toHaveLength(1);
    fireEvent.click(semuaBatal[0]);
    expect(document.getElementById('cred-secret')).toBeNull();
  });
});

// PR-F1 — FE-22 (issue #49, ronde 1 Neon): mutasi kredensial di tab
// ini wajib memberi tahu induk lewat onMutasiKredensial agar
// ['providersPoolSummary'] diinvalidasi — buat kunci adalah salah
// satunya (toggle/hapus sesi OAuth dikunci di Providers.pr-f1.spec).
describe('CredentialsTab — callback mutasi kredensial (FE-22, PR-F1)', () => {
  it('buat kunci baru memanggil onMutasiKredensial sesudah simpan', async () => {
    const buatKunci = vi.fn(async () => ({}));
    const onMutasi = vi.fn(async () => {});
    const apiDenganBuat = {
      credentials: {
        setEgressPool: vi.fn(async () => ({})),
        create: buatKunci,
      },
      providers: {
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota: vi.fn(async () => ({})),
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: vi.fn(async () => ({})),
      },
    } as unknown as typeof ApiClient;

    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={KREDENSIAL_UJI}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        onMutasiKredensial={onMutasi}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiDenganBuat}
        copyWithFeedback={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci/ }));
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Kredensial/ }));

    await waitFor(() => expect(buatKunci).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onMutasi).toHaveBeenCalledTimes(1));
  });
});

// Disposisi Neon ronde 1 PR #81 (temuan 6): kartu sesi OAuth memakai
// p-3 di semua lebar sementara kartu kredensial langsung (B-1850)
// memakai p-3 sm:p-5 — keduanya kartu panel yang sama, padding
// diselaraskan.
describe('CredentialsTab — padding kartu sesi OAuth selaras kartu kunci langsung (B-1850)', () => {
  it('kartu sesi OAuth dan kartu kredensial langsung sama-sama p-3 sm:p-5', () => {
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={KREDENSIAL_UJI}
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
    const kartuSesi = screen
      .getByText('akun@example.com')
      .closest('div[class*="rounded-xl"]');
    expect(kartuSesi).not.toBeNull();
    const kelasSesi = (kartuSesi as HTMLElement).className.split(/\s+/);
    expect(kelasSesi).toContain('p-3');
    expect(kelasSesi).toContain('sm:p-5');
    const kartuKunci = screen
      .getByText('Kunci Uji Aktif')
      .closest('div[class*="rounded-xl"]');
    expect(kartuKunci).not.toBeNull();
    const kelasKunci = (kartuKunci as HTMLElement).className.split(/\s+/);
    expect(kelasKunci).toContain('p-3');
    expect(kelasKunci).toContain('sm:p-5');
  });
});

const renderKosong = () => {
  render(
    <CredentialsTab
      selectedProvider={PROVIDER}
      credentials={[]}
      oauthSessions={[]}
      handleToggleKey={vi.fn()}
      handleDeleteKey={vi.fn()}
      loadProviderDetails={vi.fn(async () => {})}
      toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
      confirmModal={vi.fn(async () => true)}
      api={apiStub}
      copyWithFeedback={vi.fn()}
      egressPools={[]}
    />,
  );
};

const renderFormTambah = () => {
  renderKosong();
  fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }));
};

// B-1862: tombol mata "Tampilkan kunci API" formulir inline Tambah
// Kunci disamakan ke pola keluarga B-1833 — 44px di ponsel, kembali
// h-7 w-7 di desktop (sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7).
// jsdom tidak menghitung gaya Tailwind, jadi bukti berupa kelas yang
// dirender (preseden B-1704, B-819, B-1833).
describe('CredentialsTab — lantai tombol keadaan kosong (B-1853) & tombol mata kunci 44px di ponsel (B-1862)', () => {
  // B-1853: tombol keadaan kosong berlantai primer formulir — override
  // sm:min-h-[38px] harus menang atas bawaan size="sm" Button
  // (sm:min-h-[30px]) sesudah penggabungan kelas cn().
  it('tombol "Tambah Kunci API Pertama" berlantai 44px ponsel / 38px desktop, bukan 30px', () => {
    renderKosong();
    const tombol = screen.getByRole('button', { name: /Tambah Kunci API Pertama/ });
    const kelas = tombol.className.split(/\s+/);
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('sm:min-h-[38px]');
    expect(kelas).not.toContain('sm:min-h-[30px]');
  });

  it('tombol "Tampilkan kunci API" punya lantai 44px di ponsel, 28px di desktop', () => {
    renderFormTambah();
    const tombol = screen.getByRole('button', { name: 'Tampilkan kunci API' });
    const kelas = tombol.className.split(/\s+/);
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('min-w-[44px]');
    // Audit tahap 3: penyusutan desktop hanya pointer-fine.
    expect(kelas).toContain('sm:pointer-fine:min-h-0');
    expect(kelas).toContain('sm:pointer-fine:min-w-0');
    expect(kelas).toContain('sm:pointer-fine:h-7');
    expect(kelas).toContain('sm:pointer-fine:w-7');
    // Tidak ada lagi ukuran 28px tanpa prefiks (keadaan lama B-1683).
    expect(kelas).not.toContain('min-h-[28px]');
    expect(kelas).not.toContain('min-w-[28px]');
    // Rata tengah vertikal dipertahankan.
    expect(kelas).toContain('top-1/2');
    expect(kelas).toContain('-translate-y-1/2');
    // Ronde 1 Neon PR #83: kursor penunjuk, samakan dengan tombol mata
    // CreateProviderModal.
    expect(kelas).toContain('cursor-pointer');
  });

  it('input kunci ber-padding kanan pr-12 ponsel / pr-9 desktop agar teks tak masuk bawah tombol mata 44px', () => {
    renderFormTambah();
    const tombol = screen.getByRole('button', { name: 'Tampilkan kunci API' });
    // Input adalah saudara tombol di dalam wadah relative yang sama.
    const wadah = tombol.closest('div') as HTMLElement;
    const input = wadah.querySelector('input') as HTMLInputElement;
    expect(input).not.toBeNull();
    const kelas = input.className.split(/\s+/);
    // Hitbox tombol mata ponsel 44px + right-1 (4px) = 48px; pr-12
    // (48px) menjaga teks mulai di luar jangkauan hitbox. Desktop:
    // tombol 28px + right-1 = 32px ≤ pr-9 (36px).
    expect(kelas).toContain('pr-12');
    expect(kelas).toContain('sm:pointer-fine:pr-9');
    expect(kelas).not.toContain('pr-9');
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('sm:pointer-fine:min-h-[38px]');
  });
});

// B-1915: visibilitas kunci tidak direset saat formulir kredensial
// ditutup — sesudah "Tampilkan", Batal, lalu buka lagi, kunci
// berikutnya diketik sebagai teks terbuka. resetInlineForm wajib
// mengembalikan showNewKeySecret ke false sehingga #cred-secret
// kembali type=password pada pembukaan berikutnya.
describe('CredentialsTab — visibilitas kunci direset saat formulir ditutup (B-1915)', () => {
  it('#cred-secret kembali type=password sesudah Tampilkan → Batal → buka lagi', () => {
    renderFormTambah();
    const ambilKunci = () => screen.getByLabelText<HTMLInputElement>(/Kunci Rahasia API/);
    expect(ambilKunci().type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Tampilkan kunci API' }));
    expect(ambilKunci().type).toBe('text');
    expect(screen.getByRole('button', { name: 'Sembunyikan kunci API' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    expect(screen.queryByLabelText(/Kunci Rahasia API/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }));
    expect(ambilKunci().type).toBe('password');
    const tombolMata = screen.getByRole('button', { name: 'Tampilkan kunci API' });
    expect(tombolMata).toHaveAttribute('aria-pressed', 'false');
  });
});

// Blacksmith Homebody-z ronde 14 temuan 1.
describe('CredentialsTab — Gemini biasa bawaan API key (ronde 14)', () => {
  const buatApi = () => ({
    credentials: {
      setEgressPool: vi.fn(async () => ({})),
      create: vi.fn(async () => ({})),
    },
    providers: {
      setCredentialStrategy: vi.fn(async () => ({})),
      refreshOAuth: vi.fn(async () => ({})),
      oauthSessionQuota: vi.fn(async () => ({})),
      toggleOAuthSession: vi.fn(async () => ({})),
      deleteOAuthSession: vi.fn(async () => ({})),
      oauthExchange: vi.fn(async () => ({ account_email: 'a@example.com' })),
    },
  }) as unknown as typeof ApiClient;
  const renderTab = (provider: Provider, api: typeof ApiClient) =>
    render(
      <CredentialsTab
        selectedProvider={provider}
        credentials={[]}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={api}
        copyWithFeedback={vi.fn()}
      />,
    );

  it('Gemini endpoint resmi: tambah API key via credentials.create, bukan OAuth', async () => {
    const api = buatApi();
    const gemini = {
      ...PROVIDER, id: 'prov-gemini-r14', name: 'google-gemini',
      display_name: 'Google Gemini', kind: 'google',
      base_url: 'https://generativelanguage.googleapis.com',
    } as unknown as Provider;
    renderTab(gemini, api);
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }));
    const kunci = screen.getByLabelText(/Kunci Rahasia API/);
    fireEvent.change(kunci, { target: { value: 'kunci-gemini-uji' } });
    fireEvent.click(screen.getByRole('button', { name: /^Simpan/ }));
    await waitFor(() =>
      expect(api.credentials.create).toHaveBeenCalledWith(
        'prov-gemini-r14',
        expect.objectContaining({ api_key: 'kunci-gemini-uji' }),
      ),
    );
    expect(api.providers.oauthExchange).not.toHaveBeenCalled();
  });

  it('Antigravity tetap bawaan OAuth', () => {
    const api = buatApi();
    const antigravity = {
      ...PROVIDER, id: 'prov-agy-r14', name: 'antigravity-deepmind',
      display_name: 'Google Antigravity', kind: 'google',
      base_url: 'https://daily-cloudcode-pa.googleapis.com',
    } as unknown as Provider;
    renderTab(antigravity, api);
    expect(
      screen.getByRole('button', { name: /Hubungkan Akun Google Pertama/ }),
    ).toBeInTheDocument();
  });
});

// Blacksmith Homebody-z ronde 15 temuan 2+3.
describe('CredentialsTab — tab OAuth Gemini + nama tampilan (ronde 15)', () => {
  const buatApi = () => ({
    credentials: {
      setEgressPool: vi.fn(async () => ({})),
      create: vi.fn(async () => ({})),
    },
    providers: {
      setCredentialStrategy: vi.fn(async () => ({})),
      refreshOAuth: vi.fn(async () => ({})),
      oauthSessionQuota: vi.fn(async () => ({})),
      toggleOAuthSession: vi.fn(async () => ({})),
      deleteOAuthSession: vi.fn(async () => ({})),
      oauthExchange: vi.fn(async () => ({ account_email: 'a@example.com' })),
    },
  }) as unknown as typeof ApiClient;
  const gemini = {
    ...PROVIDER, id: 'prov-gemini-r15', name: 'google-gemini',
    display_name: 'Gemini migrasi Antigravity', kind: 'google',
    base_url: 'https://generativelanguage.googleapis.com',
  } as unknown as Provider;
  const renderTab = (api: typeof ApiClient, provider: Provider = gemini) =>
    render(
      <CredentialsTab
        selectedProvider={provider}
        credentials={[]}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={api}
        copyWithFeedback={vi.fn()}
      />,
    );

  it('nama tampilan Antigravity tidak memaksa OAuth; tab OAuth mengirim oauthExchange', async () => {
    const api = buatApi();
    renderTab(api);
    // Bawaan API key walau display_name menyebut Antigravity.
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }));
    fireEvent.click(screen.getByRole('tab', { name: /Masuk OAuth/ }));
    const input = screen.getByLabelText('Salin URL redirect atau kode otorisasi');
    fireEvent.change(input, {
      target: { value: 'http://localhost:4567/?code=4/0A-r15' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verifikasi & Hubungkan Akun/ }));
    await waitFor(() =>
      expect(api.providers.oauthExchange).toHaveBeenCalledWith(
        'prov-gemini-r15',
        expect.objectContaining({ code: expect.stringContaining('4/0A-r15') }),
      ),
    );
    expect(api.credentials.create).not.toHaveBeenCalled();
  });

  it('Gemini bernama normal: tablist + panduan OAuth + draf terpisah (ronde 16)', () => {
    const api = buatApi();
    const geminiNormal = {
      ...gemini,
      id: 'prov-gemini-r16',
      display_name: 'Google Gemini',
    } as Provider;
    renderTab(api, geminiNormal);
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }));
    const kunci = screen.getByLabelText(/Kunci Rahasia API/);
    fireEvent.change(kunci, { target: { value: 'kunci-gemini-r16' } });

    fireEvent.click(screen.getByRole('tab', { name: /Masuk OAuth/ }));
    expect(screen.getByRole('tab', { name: /Kunci API Manual/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Masuk OAuth/ })).toBeInTheDocument();
    expect(screen.queryByText(/Antigravity Tambahan/)).toBeNull();
    const portal = screen.getByRole('link', { name: /Buka Portal/ });
    expect(portal.getAttribute('href')).toContain('accounts.google.com/o/oauth2');
    expect(portal.getAttribute('href')).not.toContain('aistudio.google.com');

    fireEvent.change(
      screen.getByLabelText('Salin URL redirect atau kode otorisasi'),
      { target: { value: 'http://localhost:4567/?code=4/0A-r16' } },
    );
    fireEvent.click(screen.getByRole('tab', { name: /Kunci API Manual/ }));
    expect(screen.getByLabelText(/Kunci Rahasia API/)).toHaveValue(
      'kunci-gemini-r16',
    );
  });
});

// Blacksmith ronde 17 temuan 2.
describe('CredentialsTab — portal OAuth hostname kapital (ronde 17)', () => {
  it('tab OAuth tidak tampil dan kode tidak tersimpan sebagai API key', () => {
    const api = {
      credentials: {
        setEgressPool: vi.fn(async () => ({})),
        create: vi.fn(async () => ({})),
      },
      providers: {
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota: vi.fn(async () => ({})),
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: vi.fn(async () => ({})),
        oauthExchange: vi.fn(async () => ({ account_email: 'a@example.com' })),
      },
    } as unknown as typeof ApiClient;
    const provider = {
      ...PROVIDER, id: 'prov-agy-kapital', name: 'antigravity-deepmind',
      display_name: 'Google Antigravity', kind: 'google',
      base_url: 'https://DAILY-CLOUDCODE-PA.GOOGLEAPIS.COM',
    } as unknown as Provider;
    render(
      <CredentialsTab
        selectedProvider={provider}
        credentials={[]}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={api}
        copyWithFeedback={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }));
    expect(screen.queryByRole('tab', { name: /Masuk OAuth/ })).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(/Google OAuth tidak tersedia/);
    expect(screen.getByLabelText(/Kunci Rahasia API/)).toBeInTheDocument();
    expect(api.credentials.create).not.toHaveBeenCalled();
    expect(api.providers.oauthExchange).not.toHaveBeenCalled();
  });
});
