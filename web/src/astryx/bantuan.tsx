// Bantuan bersama permukaan Astryx (Sprint 1 penuh):
// - Pemberitahuan: tumpukan Toast Astryx di sudut kanan bawah,
//   pengganti ToastContext klasik untuk jalur Astryx. Dipakai
//   lewat kait useBeritahu() dari halaman mana pun di dalam
//   rangka; induknya <PenyediaPemberitahuan> dipasang sekali
//   di PratinjauAstryx.
// - KonfirmasiHapus: Dialog konfirmasi destruktif dengan
//   salinan jujur (nama entitas + akibat permanen), pola yang
//   sama dengan confirmModal klasik (B-1072).
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Table } from '@astryxdesign/core/Table';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { Toast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';

type JenisBerita = 'info' | 'error';
interface Berita {
  id: number;
  pesan: string;
  jenis: JenisBerita;
}

const KonteksBerita = createContext<(pesan: string, jenis?: JenisBerita) => void>(
  () => {},
);

export const useBeritahu = () => useContext(KonteksBerita);

export function PenyediaPemberitahuan({ children }: { children: ReactNode }) {
  const [daftar, setDaftar] = useState<Berita[]>([]);
  const idRef = useRef(0);

  const beritahu = useCallback((pesan: string, jenis: JenisBerita = 'info') => {
    const id = ++idRef.current;
    setDaftar((d) => [...d.slice(-2), { id, pesan, jenis }]);
  }, []);

  return (
    <KonteksBerita.Provider value={beritahu}>
      {children}
      {/* Pembungkus posisi tetap: lem aplikasi, bukan komponen
          sistem desain — tumpukan Toast-nya sendiri Astryx. */}
      <div className="fixed bottom-4 right-4 z-50 flex w-[min(360px,90vw)] flex-col gap-2">
        {daftar.map((b) => (
          <Toast
            key={b.id}
            body={b.pesan}
            type={b.jenis}
            isAutoHide
            autoHideDuration={5200}
            onDismiss={() => setDaftar((d) => d.filter((x) => x.id !== b.id))}
          />
        ))}
      </div>
    </KonteksBerita.Provider>
  );
}

export interface KolomTabel<T> {
  key: string;
  header: ReactNode;
  renderCell?: (baris: T) => ReactNode;
}

// TabelData membungkus Table Astryx: tipe generik Table menuntut
// baris Record<string, unknown>, sedangkan DTO aplikasi adalah
// interface tanpa tanda tangan indeks — pengecoran dilakukan sekali
// di sini agar halaman bisa mengetik kolomnya dengan DTO aslinya.
export function TabelData<T extends object>(props: {
  data: T[];
  idKey: string;
  columns: KolomTabel<T>[];
  emptyState?: ReactNode;
}) {
  return (
    <Table
      data={props.data as unknown as Record<string, unknown>[]}
      idKey={props.idKey}
      columns={
        props.columns as unknown as {
          key: string;
          header: ReactNode;
          renderCell?: (item: Record<string, unknown>) => ReactNode;
        }[]
      }
      emptyState={props.emptyState}
    />
  );
}

export function KonfirmasiHapus({
  terbuka,
  judul,
  isi,
  labelHapus = 'Hapus Permanen',
  sibuk = false,
  onBatal,
  onHapus,
}: {
  terbuka: boolean;
  judul: string;
  isi: string;
  labelHapus?: string;
  sibuk?: boolean;
  onBatal: () => void;
  onHapus: () => void;
}) {
  return (
    <Dialog
      isOpen={terbuka}
      onOpenChange={(o) => {
        if (!o) onBatal();
      }}
      purpose="required"
      padding={6}
    >
      <VStack gap={4}>
        <Text type="large">{judul}</Text>
        <Text>{isi}</Text>
        <HStack gap={3}>
          <Button label="Batal" variant="secondary" onClick={onBatal} />
          <Button
            label={labelHapus}
            variant="destructive"
            isLoading={sibuk}
            onClick={onHapus}
          />
        </HStack>
      </VStack>
    </Dialog>
  );
}
