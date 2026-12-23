import React, { useState } from 'react';
import { BookOpen, Boxes, Plus, Search, Server, X } from 'lucide-react';
import { api } from '../api/client';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/common/PageHeader';
import { EmptyState } from '../components/common/EmptyState';
import { QueryError } from '../components/common/QueryError';
import { Select } from '../components/common/Select';
import { Skeleton } from '../components/common/Skeleton';
import { PeringatanDaftarTerpotong } from '../components/common/PeringatanDaftarTerpotong';
import { kelasSegmen, kelasTrekSegmen } from '../components/common/kelasSegmen';
import { PricingDrawer } from '../components/providers/PricingDrawer';
import { AddModelModal } from '../components/providers/AddModelModal';
import { TabelKatalogModel } from '../components/models/TabelKatalogModel';
import { DrawerKatalogAcuan } from '../components/models/DrawerKatalogAcuan';
import { useKatalogModel } from '../components/models/useKatalogModel';
import { namaPenyedia, saringBaris, type BarisKatalog } from '../components/models/katalogModel';
import { useToast } from '../context/ToastContext';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import { RUTE } from '../lib/navigasi';
import { useIdentitasSesi } from '../lib/identitasSesi';

// Halaman Model & Harga (Refaktor UI/UX Des 2026). Dulu model dan
// harga hanya hidup di dalam laci tiap Penyedia (tab Model +
// PricingDrawer), jadi tidak ada satu tempat untuk melihat SEMUA model
// dan harganya sekaligus, atau menemukan model yang belum berharga
// (permintaannya tercatat tanpa biaya). Halaman ini adalah katalog
// lintas penyedia: satu baris per pemetaan penyedia×model, harga
// efektif dari riwayat harga (predikat sama dengan backend), dan
// PricingDrawer yang SAMA dengan laci Penyedia untuk mengubahnya.
// Laci Penyedia tetap menjadi tampilan konteks satu penyedia (tarik/
// uji/hapus model); keduanya membuka drawer harga yang satu.
export interface ModelsProps {
  onNavigate: (path: string) => void;
}

// Sapuan ronde 11 temuan 2: batas umur state halaman
// per identitas sesi — drawer harga/tambah model +
// saringan sesi lama tidak tampil di sesi pengganti.
export const Models: React.FC<ModelsProps> = ({ onNavigate }) => {
  const sesiHalaman = useIdentitasSesi();
  return (
    <IsiModels key={sesiHalaman ?? 'tanpa-sesi'} onNavigate={onNavigate} />
  );
};

const IsiModels: React.FC<ModelsProps> = ({ onNavigate }) => {
  const { t, tJamak } = useBahasa();
  const { toast } = useToast();
  const katalog = useKatalogModel();
  const [kata, setKata] = useState('');
  const [penyediaId, setPenyediaId] = useState('');
  const [hanyaTanpaHarga, setHanyaTanpaHarga] = useState(false);
  const [terpilih, setTerpilih] = useState<BarisKatalog | null>(null);
  const [tambahTerbuka, setTambahTerbuka] = useState(false);
  const [acuanTerbuka, setAcuanTerbuka] = useState(false);

  const { baris, hargaUntuk, penyedia } = katalog;
  // Saringan penyedia yang menunjuk penyedia yang sudah hilang dari
  // daftar diabaikan — bukan menyaring ke daftar kosong diam-diam.
  const penyediaIdEfektif = penyedia.some((p) => p.id === penyediaId) ? penyediaId : '';
  const tampil = saringBaris(baris, { kata, penyediaId: penyediaIdEfektif, hanyaTanpaHarga }, hargaUntuk);

  // Hitungan kelengkapan harga atas baris dalam cakupan saringan
  // kata/penyedia (tanpa saringan harga): jumlah "tanpa harga" hanya
  // dinyatakan bila semua harga di cakupan itu sudah terukur.
  const cakupan = saringBaris(baris, { kata, penyediaId: penyediaIdEfektif, hanyaTanpaHarga: false }, hargaUntuk);
  let jumlahMemuat = 0;
  let jumlahGagal = 0;
  let jumlahTanpaHarga = 0;
  for (const b of cakupan) {
    const k = hargaUntuk(b.pemetaan.id).jenis;
    if (k === 'memuat') jumlahMemuat += 1;
    else if (k === 'gagal') jumlahGagal += 1;
    else if (k === 'kosong') jumlahTanpaHarga += 1;
  }
  const tanpaHargaTerukur = jumlahMemuat === 0 && jumlahGagal === 0;

  const adaSaringan = kata.trim() !== '' || penyediaIdEfektif !== '' || hanyaTanpaHarga;
  const hapusSaringan = () => {
    setKata('');
    setPenyediaId('');
    setHanyaTanpaHarga(false);
  };

  const penyediaGagalNama = Object.keys(katalog.pemetaanGagalPer)
    .map((id) => penyedia.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => !!p)
    .map(namaPenyedia);

  // Muat awal menunggu nama kanonis juga, agar kolom Model tidak
  // berkedip dari ID upstream ke nama kanonis sesaat sesudah tampil.
  // (Ketiganya isLoading = muat PERTAMA tanpa data; muat ulang tidak
  // mengembalikan kerangka.)
  const memuatAwal =
    katalog.penyediaMemuat ||
    katalog.kanonikMemuat ||
    (katalog.pemetaanMemuat && katalog.baris.length === 0);
  const tanpaPenyedia = !katalog.penyediaMemuat && !katalog.penyediaGagal && penyedia.length === 0;
  const katalogKosong =
    !memuatAwal &&
    !katalog.penyediaGagal &&
    !katalog.pemetaanGagalTotal &&
    penyedia.length > 0 &&
    baris.length === 0 &&
    penyediaGagalNama.length === 0;
  // B-1665 (pola CTA tunggal): saat keadaan kosong membawa CTA-nya
  // sendiri, aksi header yang sama tidak ikut tampil.
  const tampilAksiTambah = penyedia.length > 0 && !katalogKosong;

  const sumberTerpotong = [
    ...(katalog.penyediaTerpotong ? [t('model.sumberPenyedia')] : []),
    ...(katalog.kanonikTerpotong ? [t('model.sumberModelKanonik')] : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        description={t('model.deskripsi')}
        actions={
          <>
            <Button
              variant="ghost"
              size="md"
              onClick={() => setAcuanTerbuka(true)}
              icon={<BookOpen className="w-3.5 h-3.5" aria-hidden="true" />}
              className="whitespace-nowrap"
            >
              {t('model.katalogAcuan')}
            </Button>
            {tampilAksiTambah && (
              <Button
                variant="secondary"
                size="md"
                onClick={() => setTambahTerbuka(true)}
                icon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}
                className="whitespace-nowrap"
              >
                {t('model.tambahModel')}
              </Button>
            )}
          </>
        }
      />

      {sumberTerpotong.length > 0 && <PeringatanDaftarTerpotong sumber={sumberTerpotong.join(', ')} />}

      {katalog.penyediaGagal ? (
        <QueryError message={katalog.penyediaGagal} onRetry={katalog.muatUlangPenyedia} />
      ) : memuatAwal ? (
        <div
          className="rounded-xl bg-bg-surface-1/40 border border-border/60 p-3 sm:p-5 space-y-3 animate-pulse"
          role="status"
          aria-label={t('model.memuatKatalog')}
        >
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center gap-4">
              <Skeleton className="h-3 w-1/4" />
              <Skeleton className="h-3 w-1/6" />
              <Skeleton className="h-3 w-1/5" />
              <Skeleton className="h-3 w-12 ml-auto" />
              <Skeleton className="h-3 w-12" />
            </div>
          ))}
        </div>
      ) : tanpaPenyedia ? (
        <EmptyState
          icon={<Server className="w-5 h-5" />}
          title={t('model.tanpaPenyediaJudul')}
          description={t('model.tanpaPenyediaDeskripsi')}
          action={
            <Button variant="primary" size="md" onClick={() => onNavigate(RUTE.penyedia)}>
              {t('model.bukaPenyedia')}
            </Button>
          }
        />
      ) : katalog.pemetaanGagalTotal ? (
        <QueryError message={katalog.pemetaanGagalTotal} onRetry={katalog.muatUlangPemetaan} />
      ) : katalogKosong ? (
        <EmptyState
          icon={<Boxes className="w-5 h-5" />}
          title={t('model.kosongJudul')}
          description={t('model.kosongDeskripsi')}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="secondary" size="md" onClick={() => onNavigate(RUTE.penyedia)}>
                {t('model.bukaPenyedia')}
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={() => setTambahTerbuka(true)}
                icon={<Plus className="w-4 h-4" aria-hidden="true" />}
              >
                {t('model.tambahModel')}
              </Button>
            </div>
          }
        />
      ) : (
        <div className="space-y-3">
          {penyediaGagalNama.length > 0 && (
            <div
              role="alert"
              className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3 flex items-center justify-between gap-3"
            >
              <span>{t('model.pemetaanGagal', { daftar: penyediaGagalNama.join(', ') })}</span>
              <Button variant="secondary" size="sm" onClick={katalog.muatUlangPemetaan}>
                {t('umum.cobaLagi')}
              </Button>
            </div>
          )}
          {katalog.kanonikGagal && (
            <p role="status" className="text-label text-amber-300">
              {t('model.kanonikGagal')}
            </p>
          )}

          {/* Bilah alat: cari, saring penyedia, saring harga — di luar
              panel tabel karena di ponsel tiap model adalah panelnya
              sendiri (tidak boleh panel bersarang). */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
            <div className="relative w-full sm:w-72">
              <Search
                className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={kata}
                onChange={(e) => setKata(e.target.value)}
                placeholder={t('model.cariPlaceholder')}
                aria-label={t('model.cariAria')}
                className="input-ringkas w-full min-h-[44px] sm:pointer-fine:min-h-[32px] pl-8 pr-8 py-1.5 bg-bg-surface-2 border border-border rounded-nav text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent transition-colors"
              />
              {kata && (
                <button
                  type="button"
                  onClick={() => setKata('')}
                  aria-label={t('model.hapusKataKunciAria')}
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] sm:pointer-fine:min-w-[28px] sm:pointer-fine:min-h-[28px] inline-flex items-center justify-center text-text-muted hover:text-white rounded-md transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="w-full sm:w-56">
              <Select
                variant="compact"
                triggerClassName="min-h-[44px] sm:pointer-fine:min-h-[32px]"
                value={penyediaIdEfektif}
                onChange={setPenyediaId}
                options={[
                  { value: '', label: t('model.semuaPenyedia') },
                  ...penyedia.map((p) => ({ value: p.id, label: namaPenyedia(p) })),
                ]}
                aria-label={t('model.saringPenyediaAria')}
              />
            </div>
            <div role="group" aria-label={t('model.saringHargaAria')} className={`${kelasTrekSegmen} self-start sm:self-auto`}>
              <button
                type="button"
                aria-pressed={!hanyaTanpaHarga}
                onClick={() => setHanyaTanpaHarga(false)}
                className={kelasSegmen(!hanyaTanpaHarga, 'min-h-[44px] sm:pointer-fine:min-h-[30px]')}
              >
                {t('model.semua')}
              </button>
              <button
                type="button"
                aria-pressed={hanyaTanpaHarga}
                onClick={() => setHanyaTanpaHarga(true)}
                className={kelasSegmen(hanyaTanpaHarga, 'min-h-[44px] sm:pointer-fine:min-h-[30px]')}
              >
                {t('model.tanpaHarga')}
                {tanpaHargaTerukur && (
                  <span className="ml-1.5 font-mono tabular-nums text-text-muted">{jumlahTanpaHarga}</span>
                )}
              </button>
            </div>
            {/* B-970 (pola Requests): jumlah hasil diumumkan sopan. */}
            <p role="status" aria-live="polite" className="sm:ml-auto text-label text-text-muted">
              {tJamak('model.jumlahModelSatu', 'model.jumlahModelLain', tampil.length)}
              {tanpaHargaTerukur && !hanyaTanpaHarga && jumlahTanpaHarga > 0
                ? ` · ${t('model.ringkasTanpaHarga', { jumlah: jumlahTanpaHarga })}`
                : ''}
            </p>
          </div>

          {/* Kelengkapan saringan harga: baris yang harganya belum
              terukur tidak diklaim "tanpa harga" — jumlahnya disebut. */}
          {hanyaTanpaHarga && jumlahMemuat > 0 && (
            <p role="status" className="text-label text-text-muted">
              {t('model.hargaSebagianMemuat', { jumlah: jumlahMemuat })}
            </p>
          )}
          {hanyaTanpaHarga && jumlahGagal > 0 && (
            <p role="status" className="text-label text-amber-300">
              {t('model.hargaSebagianGagal', { jumlah: jumlahGagal })}
            </p>
          )}

          {tampil.length > 0 ? (
            <TabelKatalogModel baris={tampil} hargaUntuk={hargaUntuk} onPilih={setTerpilih} />
          ) : baris.length === 0 ? null : (
            // Hanya "tidak cocok" bila memang ada baris yang tersaring;
            // katalog yang kosong karena pemetaan gagal dimuat sudah
            // dinyatakan oleh alert di atas, bukan diklaim tak cocok.
            <div className="rounded-xl bg-bg-surface-1/40 border border-border/60 p-3 sm:p-5 text-center">
              <p className="text-sm font-medium text-text-primary">{t('model.tidakCocokJudul')}</p>
              <p className="text-xs text-text-secondary mt-1">{t('model.tidakCocokDeskripsi')}</p>
              {adaSaringan && (
                <Button variant="ghost" size="sm" className="mt-2" onClick={hapusSaringan}>
                  {t('model.hapusSaringan')}
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Sapuan ronde 3 temuan 5: drawer harga menyegarkan
          kunci harga pemetaannya sendiri (cancel +
          invalidate terarah) — callback segarkanHarga
          halaman di sini adalah jalur kedua atas kunci
          yang sama dan keduanya saling membatalkan. */}
      <PricingDrawer
        mapping={terpilih?.pemetaan ?? null}
        provider={terpilih?.penyedia ?? null}
        onClose={() => setTerpilih(null)}
      />

      {/* Ronde 3 temuan 5: tanpa loadProviderDetails —
          halaman katalog tidak punya rincian drawer
          penyedia; modal menyegarkan kanonis + pemetaan
          penyedia tujuan saja. */}
      <AddModelModal
        isOpen={tambahTerbuka}
        onClose={() => setTambahTerbuka(false)}
        selectedProvider={null}
        pilihanPenyedia={penyedia}
        toast={toast}
        api={api}
      />

      <DrawerKatalogAcuan isOpen={acuanTerbuka} onClose={() => setAcuanTerbuka(false)} />
    </div>
  );
};
