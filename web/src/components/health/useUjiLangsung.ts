import { useRef, useState } from 'react';
import { api } from '../../api/client';
import type { BackgroundJob } from '../../types';
import { useToast } from '../../context/ToastContext';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { getErrorMessage } from '../../utils/error';
import {
  PEMERIKSAAN_AWAL,
  nilaiPemeriksaan,
  pemeriksaanSesudahUjiGagal,
  ringkasanPemeriksaan,
  type ItemPemeriksaan,
  type RingkasanPemeriksaan,
} from './pemeriksaan';

// Keadaan + aksi "Uji Langsung Gateway" (Refaktor UI/UX Des 2026):
// diangkat dari SystemHealthSection agar halaman Kesehatan Sistem
// memegang SATU sumber hasil uji yang dibaca bersama oleh strip KPI
// dan panel Pemeriksaan. Perilaku uji tidak berubah: semua masukan
// diambil SEGAR di dalam uji (B-226), toast diturunkan dari daftar
// periksa FINAL yang dirender, uji gagal meninggalkan penanda basi
// persisten (B-637), dan klik ganda ditahan ref sinkron (B-1051).

export interface UjiLangsung {
  checks: ItemPemeriksaan[];
  ringkasan: RingkasanPemeriksaan;
  sedangMenguji: boolean;
  terakhirPada: number | null;
  durasiMs: number | null;
  // B-637: pesan galat uji TERAKHIR yang gagal (null = tidak gagal).
  gagal: string | null;
  jalankan: () => Promise<void>;
}

export function useUjiLangsung(opsi: {
  // Daftar pekerja segar hasil uji diteruskan ke pemilik daftar
  // pekerja agar baris pekerja konsisten dengan hasil uji (B-226).
  onJobsSegar?: (items: BackgroundJob[], mulaiPada: number) => void;
} = {}): UjiLangsung {
  const { toast } = useToast();
  const { t } = useBahasa();
  const [checks, setChecks] = useState<ItemPemeriksaan[]>(PEMERIKSAAN_AWAL);
  const [sedangMenguji, setSedangMenguji] = useState(false);
  const [terakhirPada, setTerakhirPada] = useState<number | null>(null);
  const [durasiMs, setDurasiMs] = useState<number | null>(null);
  const [gagal, setGagal] = useState<string | null>(null);
  // B-1051 (Putaran #19 K-10): penjaga lapis 1 — state saja tidak
  // menahan klik kedua yang tiba sebelum render ulang.
  const menguji = useRef(false);
  const onJobsSegarRef = useRef(opsi.onJobsSegar);
  onJobsSegarRef.current = opsi.onJobsSegar;

  const jalankan = async () => {
    if (menguji.current) return;
    menguji.current = true;
    setSedangMenguji(true);
    const mulai = performance.now();
    const mulaiPada = performance.now();
    try {
      // B-226: semua masukan diambil SEGAR di dalam uji. Hanya
      // diagnostics yang tidak ditangkap ke null — reject-nya adalah
      // kegagalan uji (B-637) dan mendarat di catch di bawah.
      const [diag, health, cache, jobsSegar, breakersSegar] = await Promise.all([
        api.system.diagnostics(),
        api.observability.health().catch(() => null),
        api.system.cacheStats().catch(() => null),
        api.system.jobs().catch(() => null),
        // FE-15 (issue #49): keadaan pemutus dari API-nya sendiri.
        api.breakers.list().catch(() => null),
      ]);
      const durasi = Math.round(performance.now() - mulai);
      setDurasiMs(durasi);
      setTerakhirPada(Date.now());
      // B-637: uji yang selesai menghapus penanda gagal sebelumnya.
      setGagal(null);
      if (jobsSegar) onJobsSegarRef.current?.(jobsSegar.items || [], mulaiPada);

      const hasil = nilaiPemeriksaan({
        durasiMs: durasi,
        diag,
        health,
        cache,
        jobs: jobsSegar ? jobsSegar.items || [] : null,
        breakers:
          breakersSegar && Array.isArray(breakersSegar.items) ? breakersSegar.items : null,
      });
      setChecks(hasil);

      // B-226: toast diturunkan dari daftar periksa FINAL yang sama
      // dengan yang dirender.
      const luring = hasil.filter((c) => c.status === 'offline');
      const bermasalah = hasil.filter((c) => c.status === 'degraded' || c.status === 'unknown');
      if (luring.length > 0) {
        toast.error(
          t('observabilitas.toastLuring', { nama: luring.map((c) => t(c.nameKunci)).join(', ') }),
          t('observabilitas.diagnosaKritis'),
        );
      } else if (bermasalah.length > 0) {
        toast.warn(
          t('observabilitas.toastTerdegradasi', {
            durasi,
            nama: bermasalah.map((c) => t(c.nameKunci)).join(', '),
          }),
          t('observabilitas.sistemTerdegradasi'),
        );
      } else {
        toast.success(t('observabilitas.toastNominal', { durasi }), t('observabilitas.diagnosaOk'));
      }
    } catch (err: unknown) {
      // B-637: daftar periksa diturunkan ke unknown, stempel jam lama
      // disembunyikan, penanda gagal tampil sampai uji berikutnya
      // berhasil. Kegagalan sumber lain (health/cache/jobs/breakers)
      // TIDAK mendarat di sini — sudah ditangkap ke null di atas.
      const pesan = getErrorMessage(err);
      setGagal(pesan);
      setChecks((sebelumnya) => pemeriksaanSesudahUjiGagal(sebelumnya));
      toast.error(t('observabilitas.ujiGagalToast', { pesan }));
    } finally {
      menguji.current = false;
      setSedangMenguji(false);
    }
  };

  return {
    checks,
    ringkasan: ringkasanPemeriksaan(checks, {
      ujiGagal: gagal !== null,
      sudahDiuji: terakhirPada !== null || gagal !== null,
    }),
    sedangMenguji,
    terakhirPada,
    durasiMs,
    gagal,
    jalankan,
  };
}
