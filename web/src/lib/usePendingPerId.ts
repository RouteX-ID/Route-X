import { useRef, useState } from 'react';

// CodeRabbit PR #282: operasi async per item dilacak PER ID
// (Set ref sinkron + state), bukan satu ID bersama — operasi A
// lalu B dulu mengganti state jadi B sehingga tombol A aktif
// lagi dan klik A lolos penjaga mengirim request kedua (untuk
// uji model: inferensi berbayar kedua), lalu cleanup A menghapus
// indikator B. Ref sinkron menolak ID yang sama bahkan sebelum
// render ulang menonaktifkan tombolnya; `selesai` hanya melepas
// ID milik operasi itu sendiri.
export function usePendingPerId() {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  const idsRef = useRef<Set<string>>(new Set());
  const mulai = (id: string): boolean => {
    if (idsRef.current.has(id)) return false;
    idsRef.current.add(id);
    setIds(new Set(idsRef.current));
    return true;
  };
  const selesai = (id: string) => {
    idsRef.current.delete(id);
    setIds(new Set(idsRef.current));
  };
  return { ids, mulai, selesai };
}
