import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { AuthProvider, useAuth } from './AuthContext';
import { queryClient } from '../lib/queryClient';
import { identitasSesiKini, catatIdentitasSesi } from '../lib/identitasSesi';
import type { Principal } from '../types';

const mockMe = vi.fn();
const mockLogin = vi.fn();
const mockLogout = vi.fn();

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    getCsrfToken: vi.fn(() => ''),
    api: {
      auth: {
        me: () => mockMe(),
        login: (creds: { email: string; password: string; keep_signed_in?: boolean }) => mockLogin(creds),
        logout: () => mockLogout(),
      },
    },
    setCsrfToken: vi.fn(),
    ApiError: ApiErrorMock,
  };
});

const MOCK_PRINCIPAL: Principal = {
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
  session_id: 'sess-123',
  session: {
    id: 'sess-123',
    ip: '127.0.0.1',
    user_agent: 'vitest',
    expires_at: '2026-12-31T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
  },
};

const TestConsumer: React.FC = () => {
  const { principal, isLoading, login, logout, can, hasRole } = useAuth();
  return (
    <div>
      <div data-testid="auth-loading">{isLoading ? 'loading' : 'ready'}</div>
      <div data-testid="auth-user">{principal ? principal.user.email : 'anonymous'}</div>
      <div data-testid="auth-can">{can('admin') ? 'allowed' : 'denied'}</div>
      <div data-testid="auth-role">{hasRole('admin') ? 'has-admin' : 'no-admin'}</div>
      <button onClick={() => void login('test@routex.internal', 'secret')}>Login</button>
      <button onClick={() => void logout()}>Logout</button>
    </div>
  );
};

describe('AuthContext — Provider & Value Memoization Spec', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // PR-F1 (ronde 1 Neon): singleton queryClient dipakai bersama antar
  // uji di berkas ini — bersihkan sesudah tiap uji agar kegagalan di
  // tengah jalan tidak membocorkan isi cache ke uji berikutnya.
  afterEach(() => {
    queryClient.clear();
    catatIdentitasSesi(null);
  });

  it('menginisialisasi sesi dari api.auth.me saat mount', async () => {
    mockMe.mockResolvedValueOnce({
      principal: MOCK_PRINCIPAL,
      csrf_token: 'csrf-token-123',
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-loading')).toHaveTextContent('ready');
      expect(screen.getByTestId('auth-user')).toHaveTextContent('admin@routex.internal');
      expect(screen.getByTestId('auth-can')).toHaveTextContent('allowed');
      expect(screen.getByTestId('auth-role')).toHaveTextContent('has-admin');
    });
  });

  it('memastikan provider value tetap ter-memoize saat rerender tanpa perubahan state', async () => {
    mockMe.mockResolvedValueOnce({
      principal: MOCK_PRINCIPAL,
      csrf_token: 'csrf-token-123',
    });

    let contextRef1: ReturnType<typeof useAuth> | null = null;
    let contextRef2: ReturnType<typeof useAuth> | null = null;

    const MemoProbe: React.FC<{ pass: number }> = ({ pass }) => {
      const ctx = useAuth();
      if (pass === 1) contextRef1 = ctx;
      if (pass === 2) contextRef2 = ctx;
      return <div>Pass: {pass}</div>;
    };

    const { rerender } = render(
      <AuthProvider>
        <MemoProbe pass={1} />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(contextRef1).not.toBeNull();
      expect(contextRef1?.isLoading).toBe(false);
    });

    rerender(
      <AuthProvider>
        <MemoProbe pass={2} />
      </AuthProvider>
    );

    expect(contextRef2).not.toBeNull();
    // Referensi value context harus tetap stabil (identik)
    expect(contextRef1).toBe(contextRef2);
    expect(contextRef1!.login).toBe(contextRef2!.login);
    expect(contextRef1!.logout).toBe(contextRef2!.logout);
    expect(contextRef1!.refresh).toBe(contextRef2!.refresh);
  });

  it('menangani login dan pembaruan state principal dengan benar', async () => {
    mockMe.mockResolvedValueOnce(null);
    mockLogin.mockResolvedValueOnce({
      principal: MOCK_PRINCIPAL,
      csrf_token: 'new-token',
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-loading')).toHaveTextContent('ready');
      expect(screen.getByTestId('auth-user')).toHaveTextContent('anonymous');
    });

    fireEvent.click(screen.getByText('Login'));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith({
        email: 'test@routex.internal',
        password: 'secret',
        keep_signed_in: false,
      });
      expect(screen.getByTestId('auth-user')).toHaveTextContent('admin@routex.internal');
    });
  });

  // Audit3 V-FF-26: event 401 global TIDAK lagi membuang sesi seketika —
  // sesi diverifikasi lewat /me; hanya 401 dari /me sendiri yang logout.
  it('event unauthorized memverifikasi sesi dulu: /me sehat berarti tetap masuk', async () => {
    mockMe.mockResolvedValue({
      principal: MOCK_PRINCIPAL,
      csrf_token: 'token-abc',
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('admin@routex.internal');
    });
    expect(mockMe).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new CustomEvent('routex:unauthorized'));
    });

    await waitFor(() => {
      expect(mockMe).toHaveBeenCalledTimes(2);
    });
    // Sesi terverifikasi sehat: principal TIDAK dibuang.
    expect(screen.getByTestId('auth-user')).toHaveTextContent('admin@routex.internal');
  });

  it('event unauthorized dengan /me menjawab 401 membersihkan sesi', async () => {
    mockMe
      .mockResolvedValueOnce({
        principal: MOCK_PRINCIPAL,
        csrf_token: 'token-abc',
      })
      // Objek berbentuk ApiError berstatus numerik — extractHttpStatus
      // membaca status dari instance ApiError maupun objek sejenis.
      .mockRejectedValueOnce(Object.assign(new Error('Sesi berakhir'), { status: 401 }));

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('admin@routex.internal');
    });

    act(() => {
      window.dispatchEvent(new CustomEvent('routex:unauthorized'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('anonymous');
    });
  });

  // Audit3 V-FF-25: refresh yang dimulai sebelum logout tidak boleh
  // menghidupkan kembali principal ketika ia selesai belakangan.
  it('refresh basi yang selesai sesudah logout tidak menghidupkan sesi lagi', async () => {
    let selesaikanMe: (v: unknown) => void = () => {};
    mockMe
      .mockResolvedValueOnce({
        principal: MOCK_PRINCIPAL,
        csrf_token: 'token-abc',
      })
      .mockImplementationOnce(
        () => new Promise((resolve) => { selesaikanMe = resolve; })
      );
    mockLogout.mockResolvedValueOnce(undefined);

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('admin@routex.internal');
    });

    // Picu refresh verifikasi yang menggantung.
    act(() => {
      window.dispatchEvent(new CustomEvent('routex:unauthorized'));
    });

    // Logout di tengah refresh itu.
    fireEvent.click(screen.getByText('Logout'));
    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('anonymous');
    });

    // Refresh basi selesai dengan principal yang sah — harus dibuang.
    await act(async () => {
      selesaikanMe({ principal: MOCK_PRINCIPAL, csrf_token: 'token-abc' });
    });
    expect(screen.getByTestId('auth-user')).toHaveTextContent('anonymous');
  });

  // PR-F1 — FE-16 (issue #49): sesi yang berakhir wajib membuang
  // seluruh cache TanStack Query (singleton lib/queryClient) agar data
  // sesi lama tidak bocor ke sesi berikutnya.
  it('logout manual membersihkan seluruh cache query', async () => {
    queryClient.clear();
    queryClient.setQueryData(['providers'], [{ id: 'sisa-sesi-lama' }]);
    expect(queryClient.getQueryCache().getAll().length).toBeGreaterThan(0);

    mockMe.mockResolvedValueOnce({
      principal: MOCK_PRINCIPAL,
      csrf_token: 'token-abc',
    });
    mockLogout.mockResolvedValueOnce(undefined);

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('admin@routex.internal');
    });

    fireEvent.click(screen.getByText('Logout'));

    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('anonymous');
    });
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('kematian sesi 401 membersihkan seluruh cache query', async () => {
    queryClient.clear();
    queryClient.setQueryData(['models'], [{ id: 'sisa-sesi-lama' }]);
    expect(queryClient.getQueryCache().getAll().length).toBeGreaterThan(0);

    mockMe
      .mockResolvedValueOnce({
        principal: MOCK_PRINCIPAL,
        csrf_token: 'token-abc',
      })
      .mockRejectedValueOnce(Object.assign(new Error('Sesi berakhir'), { status: 401 }));

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('admin@routex.internal');
    });

    act(() => {
      window.dispatchEvent(new CustomEvent('routex:unauthorized'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('anonymous');
    });
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('jalur /me menjawab kosong sesudah sesi ada membersihkan seluruh cache query', async () => {
    queryClient.clear();
    queryClient.setQueryData(['providers'], [{ id: 'sisa-sesi-lama' }]);
    expect(queryClient.getQueryCache().getAll().length).toBeGreaterThan(0);

    mockMe
      .mockResolvedValueOnce({
        principal: MOCK_PRINCIPAL,
        csrf_token: 'token-abc',
      })
      // Verifikasi berikutnya: /me menjawab kosong — sesi mati tanpa
      // galat 401 (jalur else di refresh()).
      .mockResolvedValueOnce(null);

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('admin@routex.internal');
    });

    act(() => {
      window.dispatchEvent(new CustomEvent('routex:unauthorized'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('anonymous');
    });
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  // Review 6462316853: identitas sesi registri modul mengikuti
  // sesi masuk — dicatat saat /me/login membuktikan sesi, dan
  // diakhiri sejak logout dimulai, agar kerja tertunda
  // registry modul terikat sesi pemrakarsanya.
  it('identitas sesi registri modul dicatat saat masuk dan diakhiri saat logout', async () => {
    mockMe.mockResolvedValueOnce(null);
    mockLogin.mockResolvedValueOnce({
      principal: MOCK_PRINCIPAL,
      csrf_token: 'csrf-uji',
    });
    mockLogout.mockResolvedValueOnce(undefined);

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId('auth-loading')).toHaveTextContent('ready');
    });
    expect(identitasSesiKini()).toBeNull();

    fireEvent.click(screen.getByText('Login'));
    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('admin@routex.internal');
    });
    expect(identitasSesiKini()).toBe('sess-123');

    fireEvent.click(screen.getByText('Logout'));
    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('anonymous');
    });
    expect(identitasSesiKini()).toBeNull();
  });
});
