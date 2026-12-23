import { useCallback, useRef } from 'react';
import { t } from './bahasa/inti';
import { identitasSesiKini } from './identitasSesi';

// Penjaga perubahan belum tersimpan (B-1053, Putaran Bersih UI/UX
// #19 Lane 3 K-12): sebelum putaran ini satu-satunya penjaga dirty
// di seluruh konsol adalah ganti-preset CreateProviderModal — semua
// drawer form lain menutup lewat Esc/klik luar/tombol Batal dan
// membuang edit tanpa tanya.
//
// Hook bersama ini membungkus pola konfirmasi yang SUDAH ada di
// repo (confirmModal dari ToastContext, pola pilihPreset
// CreateProviderModal): pemanggil meneruskan keadaan `kotor`
// (form berbeda dari potret awalnya) dan menerima `mintaTutup` —
// fungsi yang menjalankan callback tutup hanya bila form bersih
// atau operator menyetujui pembuangan perubahannya. Penanda ref
// sinkron mencegah dua konfirmasi bertumpuk bila tutup diminta dua
// kali sebelum render ulang (klik ganda pada Batal beruntun).
//
// B-1069 (Putaran #20 K-01): parameter `opsi` opsional memungkinkan
// pemakaian yang sama untuk PINDAH TAB di drawer Providers —
// pesannya menyebut pindah tab, tetapi judul + tombol batalnya
// identik dengan penjaga tutup agar perilaku konsisten. Tanpa
// `opsi`, pesan tutup drawer lama yang dipakai (seluruh pemanggil
// B-1053 tidak berubah).
//
// B-1208 (Putaran #25): `kotor` boleh berupa FUNGSI pemeriksa yang
// dievaluasi LAZIM saat tutup diminta, bukan boolean yang dijepret
// saat render. Itu yang dipakai penjaga navigasi global di App:
// kekotoran hidup di state halaman anak (Settings) dan berubah tanpa
// me-render ulang Shell — boolean yang diteruskan sekali saat mount
// akan basi selamanya. Pemanggil lama yang meneruskan boolean tidak
// berubah perilakunya.

interface OpsiKonfirmasiBuang {
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  danger: boolean;
}

export type FungsiKonfirmasiBuang = (opsi: OpsiKonfirmasiBuang) => Promise<boolean>;

// PR-I3 (temuan Blacksmith #4): opsi diurai dari kamus saat
// dialog dibuka (fungsi ini dipanggil saat tutup diminta),
// bukan literal Indonesia.
const opsiKonfirmasiBuangPerubahan = (): OpsiKonfirmasiBuang => ({
  title: t('umum.penjagaJudul'),
  message: t('umum.penjagaTutupPesan'),
  confirmText: t('umum.penjagaTutupKonfirmasi'),
  cancelText: t('umum.penjagaBatal'),
  danger: true,
});

export function usePenjagaPerubahan(
  confirmModal: FungsiKonfirmasiBuang,
  kotor: boolean | (() => boolean),
  opsi?: OpsiKonfirmasiBuang,
): (tutup: () => void) => Promise<void> {
  const konfirmasiBerjalanRef = useRef(false);

  return useCallback(
    async (tutup: () => void) => {
      // Fungsi pemeriksa dievaluasi di sini — saat tutup diminta —
      // bukan saat render, agar nilai kotor selalu segar.
      const kotorSaatIni = typeof kotor === 'function' ? kotor() : kotor;
      if (!kotorSaatIni) {
        tutup();
        return;
      }
      if (konfirmasiBerjalanRef.current) return;
      konfirmasiBerjalanRef.current = true;
      try {
        // Sapuan ronde 10 temuan 4: persetujuan buang
        // draf terikat sesi pembuka dialog.
        const sesiKonfirmasi = identitasSesiKini();
        const ok = await confirmModal(opsi ?? opsiKonfirmasiBuangPerubahan());
        if (ok && identitasSesiKini() === sesiKonfirmasi) tutup();
      } finally {
        konfirmasiBerjalanRef.current = false;
      }
    },
    [confirmModal, kotor, opsi],
  );
}
