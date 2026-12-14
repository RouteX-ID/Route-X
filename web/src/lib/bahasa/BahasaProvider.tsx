import React, {
  createContext,
  useCallback,
  useContext,
  useSyncExternalStore,
} from 'react';
import {
  aturBahasaAktif,
  bahasaAktif,
  langgananBahasa,
  t,
  tJamak,
  type Bahasa,
  type NilaiInterpolasi,
} from './inti';
import type { KunciBahasa } from './kamus-id';

interface BahasaContextType {
  bahasa: Bahasa;
  aturBahasa: (bahasa: Bahasa) => void;
  t: (kunci: KunciBahasa, nilai?: NilaiInterpolasi) => string;
  tJamak: (
    kunciSatu: KunciBahasa,
    kunciLain: KunciBahasa,
    jumlah: number,
    nilai?: NilaiInterpolasi,
  ) => string;
}

const BahasaContext = createContext<BahasaContextType>({
  bahasa: 'id',
  aturBahasa: aturBahasaAktif,
  t,
  tJamak,
});

/**
 * Provider bahasa: keadaan hidup di singleton inti.ts (dibaca juga
 * formatter/modul non-React); provider hanya menyiarkan perubahan
 * ke pohon React lewat useSyncExternalStore. Tanpa provider pun
 * useBahasa bekerja dari singleton — spec lama yang me-render
 * komponen kerangka tanpa provider tetap hijau.
 */
export const BahasaProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const bahasa = useSyncExternalStore(
    langgananBahasa,
    bahasaAktif,
    bahasaAktif,
  );
  const aturBahasa = useCallback((b: Bahasa) => aturBahasaAktif(b), []);
  // t/tJamak membaca singleton; identitasnya stabil, render ulang
  // dipicu perubahan `bahasa` di nilai context.
  const nilai = React.useMemo<BahasaContextType>(
    () => ({ bahasa, aturBahasa, t, tJamak }),
    [bahasa, aturBahasa],
  );
  return (
    <BahasaContext.Provider value={nilai}>{children}</BahasaContext.Provider>
  );
};

export function useBahasa(): BahasaContextType {
  const ctx = useContext(BahasaContext);
  // Di luar provider: langganan langsung ke singleton agar saklar
  // tetap mengubah tampilan (spec komponen kerangka lama).
  const bahasa = useSyncExternalStore(
    langgananBahasa,
    bahasaAktif,
    bahasaAktif,
  );
  return ctx.bahasa === bahasa ? ctx : { ...ctx, bahasa };
}
