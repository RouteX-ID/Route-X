import { useEffect, useRef, useSyncExternalStore } from 'react';
import { identitasSesiKini, useIdentitasSesi } from './identitasSesi';

// Ronde 15 temuan 10: pending per ID tingkat MODUL per
// namespace operasi — pindah tab/remount tidak
// mengosongkan dedup PUT yang masih berjalan.
const registri = new Map<string, Set<string>>();
const pendengar = new Set<() => void>();
let versi = 0;
const umumkan = () => {
  versi += 1;
  for (const fn of [...pendengar]) fn();
};
const snapshotCache = new Map<string, { versi: number; set: ReadonlySet<string> }>();
const EMPTY_IDS: ReadonlySet<string> = new Set();

let penghitungInstance = 0;
export function usePendingPerId(namespaceArg?: string) {
  const namespaceRef = useRef<string | null>(null);
  if (!namespaceRef.current) {
    penghitungInstance += 1;
    namespaceRef.current = namespaceArg ?? `instance-${penghitungInstance}`;
  }
  const sesiKini = useIdentitasSesi();
  const namespaceDasar = namespaceRef.current;
  const namespace = namespaceArg
    ? JSON.stringify([namespaceDasar, sesiKini])
    : namespaceDasar;
  const namespaceMulaiRef = useRef(new Map<string, string[]>());
  useEffect(() => {
    if (namespaceArg) return;
    return () => {
      snapshotCache.delete(namespaceDasar);
      if ((registri.get(namespaceDasar)?.size ?? 0) === 0) {
        registri.delete(namespaceDasar);
      }
    };
  }, [namespaceArg, namespaceDasar]);
  const ids = useSyncExternalStore(
    (fn) => {
      pendengar.add(fn);
      return () => pendengar.delete(fn);
    },
    () => {
      const aktif = registri.get(namespace);
      // Ronde 17 temuan 12: namespace tanpa operasi
      // mengembalikan EMPTY_IDS stabil dan tidak
      // menyimpan snapshot kosong per sesi.
      if (!aktif || aktif.size === 0) return EMPTY_IDS;
      const cache = snapshotCache.get(namespace);
      if (cache && cache.versi === versi) return cache.set;
      const set = new Set(aktif);
      snapshotCache.set(namespace, { versi, set });
      return set;
    },
    () => EMPTY_IDS,
  );
  const mulai = (id: string): boolean => {
    const ns = namespaceArg
      ? JSON.stringify([namespaceDasar, identitasSesiKini()])
      : namespaceDasar;
    let set = registri.get(ns);
    if (!set) {
      set = new Set();
      registri.set(ns, set);
    }
    if (set.has(id)) return false;
    const antre = namespaceMulaiRef.current.get(id) ?? [];
    antre.push(ns);
    namespaceMulaiRef.current.set(id, antre);
    set.add(id);
    umumkan();
    return true;
  };
  const selesai = (id: string) => {
    const antre = namespaceMulaiRef.current.get(id) ?? [];
    const indeks = antre.indexOf(namespace);
    const ns = indeks >= 0 ? antre.splice(indeks, 1)[0] : antre.shift() ?? namespace;
    if (antre.length === 0) namespaceMulaiRef.current.delete(id);
    else namespaceMulaiRef.current.set(id, antre);
    const set = registri.get(ns);
    if (set?.delete(id)) {
      if (set.size === 0) {
        registri.delete(ns);
        snapshotCache.delete(ns);
      }
      umumkan();
    }
  };
  return { ids, mulai, selesai };
}
