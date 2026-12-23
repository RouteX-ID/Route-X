import type { QueryClient } from '@tanstack/react-query';
import { generasiSesiKini } from './identitasSesi';
import { umumkanEntitasTerhapus } from './entitasTerhapus';
import {
  lepaskanOverlayPoolHilang,
  overlayPoolHilangAda,
} from './penerimaKonfigurasiPenyedia';
import { urutanPermintaanPoolTerakhirDiterbitkan } from './daftarPool';

// Ronde 21 temuan 5: pool yang terbukti hilang dari
// daftar egress lengkap yang diterima (dihapus konsol
// lain) merekonsiliasi assignment penyedia/akun — server
// sudah ON DELETE SET NULL, cache tidak boleh terus
// menampilkan assignment yatim sampai staleTime lewat.
// Draf pilihan operator tidak disentuh (ditandai yatim
// oleh pendengar pengumuman yang sudah ada).

interface DataPenyediaCache {
  items: Array<{ id: string; egress_pool_id?: string | null }>;
  [kunci: string]: unknown;
}
interface RingkasanCache {
  credentials?: Array<{ egress_pool_id?: string | null }>;
  oauthSessions?: Array<{ egress_pool_id?: string | null }>;
  [kunci: string]: unknown;
}

export async function rekonsiliasiPoolHilang(
  queryClient: QueryClient,
  sesi: string | null,
  generasi: number,
  hilangIds: string[],
  idsDiterima: Set<string>,
  urutanMulai: number,
  opsi?: { umumkan?: boolean | undefined },
): Promise<void> {
  const target = new Set(hilangIds);
  // Pindai assignment yatim dari cache yang lebih tua
  // dari GET daftar ini (menutup daftar pertama sesi).
  const dataPenyedia =
    queryClient.getQueryData<DataPenyediaCache>(['providers']);
  const keadaanPenyedia = queryClient.getQueryState(['providers']);
  if (
    dataPenyedia?.items &&
    (keadaanPenyedia?.dataUpdatedAt ?? 0) < urutanMulai
  ) {
    for (const p of dataPenyedia.items) {
      if (p.egress_pool_id && !idsDiterima.has(p.egress_pool_id)) {
        target.add(p.egress_pool_id);
      }
    }
  }
  for (const kueri of queryClient.getQueryCache().findAll({
    queryKey: ['providersPoolSummary'],
  })) {
    if (kueri.state.dataUpdatedAt >= urutanMulai) continue;
    const data = kueri.state.data as
      | Record<string, RingkasanCache>
      | undefined;
    if (!data || typeof data !== 'object') continue;
    for (const ringkasan of Object.values(data)) {
      for (const akun of [
        ...(ringkasan.credentials ?? []),
        ...(ringkasan.oauthSessions ?? []),
      ]) {
        if (akun.egress_pool_id && !idsDiterima.has(akun.egress_pool_id)) {
          target.add(akun.egress_pool_id);
        }
      }
    }
  }
  if (target.size === 0) return;
  // Bacaan lama yang sudah punya penerus tidak
  // mengumumkan penghapusan — daftar penerus yang
  // menilai keadaan kini (panel probe Egress ber-urutan
  // sama tidak dipangkas bacaan pra-entri).
  if (urutanMulai < urutanPermintaanPoolTerakhirDiterbitkan()) return;
  // Hanya assignment yang benar-benar direferensikan
  // cache yang membenarkan cancel+patch; tanpa itu
  // pengumuman saja (drawer/draf yatim), fetch daftar
  // penyedia yang terbang tidak dibatalkan.
  const direferensikan =
    [...target].some((id) => overlayPoolHilangAda(sesi, id)) ||
    (dataPenyedia?.items ?? []).some(
      (p) => p.egress_pool_id && target.has(p.egress_pool_id),
    ) ||
    queryClient
      .getQueryCache()
      .findAll({ queryKey: ['providersPoolSummary'] })
      .some((kueri) => {
        const data = kueri.state.data as
          | Record<string, RingkasanCache>
          | undefined;
        if (!data || typeof data !== 'object') return false;
        return Object.values(data).some((ringkasan) =>
          [
            ...(ringkasan.credentials ?? []),
            ...(ringkasan.oauthSessions ?? []),
          ].some(
            (akun) =>
              akun.egress_pool_id && target.has(akun.egress_pool_id),
          ),
        );
      });
  if (!direferensikan) {
    for (const poolId of target) {
      lepaskanOverlayPoolHilang(sesi, poolId);
      if (opsi?.umumkan !== false) {
        umumkanEntitasTerhapus('poolEgress', poolId, sesi);
      }
    }
    return;
  }
  await Promise.all([
    queryClient.cancelQueries({ queryKey: ['providers'] }),
    queryClient.cancelQueries({ queryKey: ['providersPoolSummary'] }),
  ]);
  if (generasiSesiKini() !== generasi) return;
  let patchBerubah = false;
  queryClient.setQueryData<DataPenyediaCache>(['providers'], (lama) => {
    if (!lama?.items) return undefined;
    if (
      !lama.items.some(
        (p) => p.egress_pool_id && target.has(p.egress_pool_id),
      )
    ) {
      return undefined;
    }
    patchBerubah = true;
    return {
      ...lama,
      items: lama.items.map((p) =>
        p.egress_pool_id && target.has(p.egress_pool_id)
          ? { ...p, egress_pool_id: undefined }
          : p,
      ),
    };
  });
  queryClient.setQueriesData<Record<string, RingkasanCache>>(
    { queryKey: ['providersPoolSummary'] },
    (lama) => {
      if (!lama || typeof lama !== 'object') return undefined;
      let berubah = false;
      const baru: Record<string, RingkasanCache> = {};
      for (const [kunci, ringkasan] of Object.entries(lama)) {
        const lepas = <T extends { egress_pool_id?: string | null }>(
          daftar: T[] | undefined,
        ): T[] | undefined =>
          daftar?.map((akun) => {
            if (akun.egress_pool_id && target.has(akun.egress_pool_id)) {
              berubah = true;
              return { ...akun, egress_pool_id: null };
            }
            return akun;
          });
        baru[kunci] = {
          ...ringkasan,
          credentials: lepas(ringkasan.credentials),
          oauthSessions: lepas(ringkasan.oauthSessions),
        };
      }
      if (berubah) patchBerubah = true;
      return berubah ? baru : undefined;
    },
  );
  let overlayBerubah = false;
  for (const poolId of target) {
    if (lepaskanOverlayPoolHilang(sesi, poolId)) overlayBerubah = true;
    if (opsi?.umumkan !== false) {
      umumkanEntitasTerhapus('poolEgress', poolId, sesi);
    }
  }
  // Ronde 22 temuan 1+5: query aktif yang dibatalkan
  // selalu dimuat ulang (terpisah dari patchBerubah),
  // dan perubahan overlay saja juga menginvalidasi.
  void queryClient.invalidateQueries({ queryKey: ['providers'] });
  void queryClient.invalidateQueries({
    queryKey: ['providersPoolSummary'],
  });
  void patchBerubah;
  void overlayBerubah;
}
