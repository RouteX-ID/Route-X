import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { api, setCsrfToken, ApiError } from '../api/client';
import { queryClient } from '../lib/queryClient';
import { catatIdentitasSesi, identitasSesiKini } from '../lib/identitasSesi';
import type { Principal, User } from '../types';

// FE-16 (issue #49): sesi yang berakhir — logout manual maupun
// kematian sesi (401) — wajib membuang seluruh cache TanStack Query.
// Cache ber-staleTime 5 menit; tanpa pembersihan ini, sesi berikutnya
// (atau pengguna lain di peramban yang sama) disajikan data sesi lama
// sampai staleTime lewat.
const bersihkanCacheSesi = () => {
  queryClient.clear();
};

// Ronde 12 temuan 2: penerapan principal terpusat untuk
// refresh /me + login. Pergantian identitas nyata A->B
// langsung (tanpa logout/401 di antaranya) membersihkan
// cache TanStack SEBELUM identitas baru diterbitkan —
// query ber-staleTime 5 menit milik A tidak tampil di B.
// Refresh A->A dan masuk pertama dari null tidak
// membersihkan (cache sesi yang sama tetap sah).
const terapkanIdentitasPrincipal = (p: Principal) => {
  const berikut = p.session_id ?? p.session?.id ?? null;
  const sebelumnya = identitasSesiKini();
  if (sebelumnya !== null && sebelumnya !== berikut) {
    bersihkanCacheSesi();
  }
  catatIdentitasSesi(berikut);
};

interface AuthContextType {
  principal: Principal | null;
  user: User | null;
  isLoading: boolean;
  // T-07: benar HANYA bila sesi yang sedang aktif mati di tengah
  // pemakaian (verifikasi /me menjawab 401 sesudah principal ada) —
  // halaman masuk menampilkannya sebagai banner penjelasan. Muat
  // awal tanpa sesi dan logout manual TIDAK menyetelnya.
  sesiBerakhir: boolean;
  login: (email: string, pass: string, keep?: boolean) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  can: (perm: string) => boolean;
  hasRole: (role: string) => boolean;
}

interface AuthResponse extends Partial<Principal> {
  principal?: Principal;
  csrf_token?: string;
}

function extractHttpStatus(err: unknown): number | undefined {
  if (err instanceof ApiError) return err.status;
  if (typeof err === 'object' && err !== null && 'status' in err) {
    const s = (err as Record<string, unknown>).status;
    if (typeof s === 'number') return s;
  }
  return undefined;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [principal, setPrincipal] = useState<Principal | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // T-07: penanda sesi berakhir di tengah pemakaian + ingatan apakah
  // sesi ini pernah benar-benar masuk (membedakan kematian sesi dari
  // keadaan awal "belum pernah masuk").
  const [sesiBerakhir, setSesiBerakhir] = useState(false);
  const pernahAdaPrincipalRef = useRef(false);
  // Penanda retry refresh non-401 agar tidak infinite loop (maksimal 1x).
  const refreshRetriedRef = useRef(false);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Penanda unmount: refresh async yang selesai setelah unmount tidak boleh setState.
  const mountedRef = useRef(true);
  // Penanda generasi sesi (audit3 V-FF-25): refresh() yang dimulai SEBELUM
  // login/logout tidak boleh menimpa hasil login/logout ketika ia selesai
  // belakangan — versi lama hanya memeriksa mounted, sehingga refresh basi
  // bisa menghidupkan lagi sesi yang baru saja logout (atau menghapus sesi
  // yang baru saja login). login()/logout() menaikkan generasi; refresh
  // membuang hasilnya bila generasi sudah bergerak.
  const generasiRef = useRef(0);
  // Verifikasi sesi akibat event 401 global sedang berjalan (V-FF-26).
  const verifikasiRef = useRef(false);

  const refresh = useCallback(async () => {
    const generasiAwal = generasiRef.current;
    try {
      const res = (await api.auth.me()) as AuthResponse;
      if (!mountedRef.current || generasiRef.current !== generasiAwal) return;
      if (res) {
        const p: Principal = (res.principal || res) as Principal;
        if (!p.session_id && p.session?.id) {
          p.session_id = p.session.id;
        }
        if (res.csrf_token) {
          setCsrfToken(res.csrf_token);
        }
        // Review 6462316853: identitas sesi dicatat ke registri
        // modul SEBELUM principal tampil — kerja tertunda
        // registry modul (rantai egress) mengikat pilihannya ke
        // identitas ini dan membuangnya bila sesi berganti.
        terapkanIdentitasPrincipal(p);
        setPrincipal(p);
        pernahAdaPrincipalRef.current = true;
        refreshRetriedRef.current = false;
      } else {
        // /me menjawab kosong: sesi yang pernah ada kini mati.
        if (pernahAdaPrincipalRef.current) {
          setSesiBerakhir(true);
          bersihkanCacheSesi();
        }
        pernahAdaPrincipalRef.current = false;
        catatIdentitasSesi(null);
        setPrincipal(null);
      }
    } catch (err: unknown) {
      if (!mountedRef.current || generasiRef.current !== generasiAwal) return;
      // Hanya 401 yang berarti sesi benar-benar mati -> logout.
      const status = extractHttpStatus(err);
      if (status === 401) {
        // T-07: kematian sesi di tengah pemakaian (bukan muat awal
        // tanpa sesi) meninggalkan penanda untuk banner masuk.
        if (pernahAdaPrincipalRef.current) {
          setSesiBerakhir(true);
          bersihkanCacheSesi();
        }
        pernahAdaPrincipalRef.current = false;
        catatIdentitasSesi(null);
        setPrincipal(null);
      } else if (!refreshRetriedRef.current) {
        // Error non-401 (misal jaringan): pertahankan state, coba sekali lagi setelah 2 detik.
        refreshRetriedRef.current = true;
        if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = setTimeout(() => {
          refreshTimerRef.current = null;
          refresh().catch(() => {
            // Biarkan state lama bila retry pun gagal; jangan logout paksa.
          });
        }, 2000);
      }
    } finally {
      if (mountedRef.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    refresh();
    // Dengarkan 401 global dari api client. Audit3 V-FF-26: 401 dari request
    // LATAR (polling, widget) TIDAK lagi berarti logout seketika — sesi
    // diverifikasi dulu lewat /api/auth/me; hanya bila /me sendiri menjawab
    // 401 barulah refresh() di atas membersihkan principal. Dulu satu 401
    // dari polling yang basi langsung membuang sesi yang sebenarnya sehat.
    const handleUnauthorized = () => {
      if (verifikasiRef.current) return;
      verifikasiRef.current = true;
      void refresh().finally(() => {
        verifikasiRef.current = false;
      });
    };
    window.addEventListener('routex:unauthorized', handleUnauthorized);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('routex:unauthorized', handleUnauthorized);
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, [refresh]);

  const login = useCallback(async (email: string, pass: string, keep = false) => {
    // Generasi baru: refresh lama yang masih terbang tidak boleh menimpa
    // principal hasil login ini (V-FF-25).
    generasiRef.current += 1;
    const res = (await api.auth.login({ email, password: pass, keep_signed_in: keep })) as AuthResponse;
    const p: Principal = (res.principal || res) as Principal;
    if (!p.session_id && p.session?.id) {
      p.session_id = p.session.id;
    }
    if (res.csrf_token) {
      setCsrfToken(res.csrf_token);
    }
    terapkanIdentitasPrincipal(p);
    setPrincipal(p);
    pernahAdaPrincipalRef.current = true;
    setSesiBerakhir(false);
  }, []);

  const logout = useCallback(async () => {
    // Generasi baru SEJAK AWAL logout: refresh yang selesai di tengah proses
    // logout tidak boleh menghidupkan kembali principal (V-FF-25).
    generasiRef.current += 1;
    // Review 6462316853: sesi berakhir sejak logout DIMULAI —
    // pilihan tertunda registry modul milik sesi ini dibuang
    // sekarang, bukan sesudah logout selesai, agar tidak ada
    // PUT antrean yang terbit di tengah pergantian sesi.
    catatIdentitasSesi(null);
    try {
      await api.auth.logout();
    } finally {
      // Logout manual bukan sesi berakhir: penanda T-07 dibersihkan.
      pernahAdaPrincipalRef.current = false;
      setSesiBerakhir(false);
      setPrincipal(null);
      setCsrfToken('');
      // FE-16: cache query sesi lama tidak boleh bocor ke sesi
      // berikutnya di peramban yang sama.
      bersihkanCacheSesi();
      window.location.hash = '#/login';
    }
  }, []);

  const can = useCallback((_perm: string): boolean => {
    // Single-admin architecture: all authenticated principals have full access.
    return !!principal;
  }, [principal]);

  const hasRole = useCallback((_role: string): boolean => {
    // Single-admin architecture: all authenticated principals have full admin rights.
    return !!principal;
  }, [principal]);

  const user = useMemo(() => principal?.user || null, [principal]);

  const value = useMemo<AuthContextType>(
    () => ({
      principal,
      user,
      isLoading,
      sesiBerakhir,
      login,
      logout,
      refresh,
      can,
      hasRole,
    }),
    [principal, user, isLoading, sesiBerakhir, login, logout, refresh, can, hasRole]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
