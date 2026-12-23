import { useRef, useSyncExternalStore } from 'react';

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

let penghitungInstance = 0;
export function usePendingPerId(namespaceArg?: string) {
  const namespaceRef = useRef<string>();
  if (!namespaceRef.current) {
    penghitungInstance += 1;
    namespaceRef.current = namespaceArg ?? `instance-${penghitungInstance}`;
  }
  const namespace = namespaceRef.current;
  const ids = useSyncExternalStore(
    (fn) => {
      pendengar.add(fn);
      return () => pendengar.delete(fn);
    },
    () => {
      const cache = snapshotCache.get(namespace);
      if (cache && cache.versi === versi) return cache.set;
      const set = new Set(registri.get(namespace) ?? []);
      snapshotCache.set(namespace, { versi, set });
      return set;
    },
    () => new Set<string>(),
  );
  const mulai = (id: string): boolean => {
    let set = registri.get(namespace);
    if (!set) {
      set = new Set();
      registri.set(namespace, set);
    }
    if (set.has(id)) return false;
    set.add(id);
    umumkan();
    return true;
  };
  const selesai = (id: string) => {
    if (registri.get(namespace)?.delete(id)) umumkan();
  };
  return { ids, mulai, selesai };
}
