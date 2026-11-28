import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Zap, Trash2, CheckCircle2 } from 'lucide-react';
import { api } from '../../api/client';
import type { ResponseCacheStats } from '../../types';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { GalatField } from '../common/GalatField';
import { Tooltip } from '../common/Tooltip';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from './utils';
import { InfoBanner } from '../common/InfoBanner';
import { QueryError } from '../common/QueryError';
import { keadaanMuat } from '../../lib/keadaanMuat';
import { formatDesimal } from '../../lib/formatToken';

// Tab "Performa & Cache" di Settings (Fase 2 R3) — rumah tunggal kontrol
// cache respons. Sebelumnya kontrol ini tinggal di halaman Diagnostics,
// jauh dari pengaturan lain, dan tombol "Aktifkan Cache"-nya selalu gagal
// diam-diam membingungkan: server menolak aktivasi dengan kode
// cache_policy_unsafe (keputusan keamanan audit F3 — cache belum boleh
// menyala sampai kebijakan fingerprint tenant/routing/policy diterapkan,
// karena kunci cache belum membedakan konteks tersebut).
//
// Sejak Batch C1 kebijakan itu diterapkan di server — kunci cache
// terisolasi per API key (identitas ter-hash), memuat permukaan dan
// sidik rute, dan tahap awal hanya menyimpan respons sukses
// non-streaming tanpa tool — jadi aktivasi kini DITERIMA dan tab ini
// menawarkan kontrol yang berfungsi penuh: aktifkan, nonaktifkan
// (berlaku seketika), atur TTL, lihat statistik, dan kosongkan cache.
// Batas tahap awal dinyatakan apa adanya di banner, bukan disembunyikan.

const TTL_MAKS_MENIT = 1440; // Batas server: TTLSeconds ≤ 86400 (24 jam).

export interface CacheTabProps {
  // B-1188 (Putaran #23): laporkan kekotoran draf TTL ke induk
  // (Settings) — draf hidup di state lokal tab ini dan tab di-unmount
  // saat ditinggalkan, jadi tanpa sinyal ini pindah tab membuang edit
  // tanpa tanya. Induk memakai sinyal ini untuk penjaga pindah tab
  // (usePenjagaPerubahan B-1069).
  onKotorChange?: (kotor: boolean) => void;
}

export const CacheTab: React.FC<CacheTabProps> = ({ onKotorChange }) => {
  const { toast, confirmModal } = useToast();
  const [cache, setCache] = useState<ResponseCacheStats | null>(null);
  const [memuat, setMemuat] = useState<boolean>(true);
  const [gagalMuat, setGagalMuat] = useState<string | null>(null);
  // TTL dipegang sebagai TEKS mentah (audit3 V-FF-18): versi lama menjepit
  // nilai di luar rentang secara diam-diam saat simpan (ketik 2000 -> 1440)
  // dan mengosongkan kolom pun mustahil. Kini nilai di luar 1..1440 DITOLAK
  // dengan pesan galat yang terlihat; yang tersimpan selalu yang diketik.
  const [ttlTeks, setTtlTeks] = useState<string>('60');
  // B-1188: potret TTL server terakhir (teks yang sama persis dengan
  // yang ditulis muat() ke ttlTeks) — pembanding kekotoran draf.
  const [ttlAwal, setTtlAwal] = useState<string>('');
  const [ttlGalat, setTtlGalat] = useState<string | null>(null);
  const [menyimpan, setMenyimpan] = useState<boolean>(false);
  // B-1046 (Putaran #19 K-05): ref sinkron kembaran flag `menyimpan`
  // — lapis 1 untuk ketiga aksi yang berbagi flag itu (Simpan TTL,
  // Aktifkan, Nonaktifkan). State saja tidak menahan klik silang
  // yang tiba sebelum render ulang menonaktifkan tombol.
  const menyimpanRef = useRef<boolean>(false);
  const mulaiMenyimpan = (): boolean => {
    if (menyimpanRef.current) return false;
    menyimpanRef.current = true;
    setMenyimpan(true);
    return true;
  };
  const selesaiMenyimpan = () => {
    menyimpanRef.current = false;
    setMenyimpan(false);
  };
  const [mengosongkan, setMengosongkan] = useState<boolean>(false);

  const muat = useCallback(async () => {
    setMemuat(true);
    try {
      const stats = await api.system.cacheStats();
      setCache(stats);
      // B-1188: potret ikut diperbarui bersama draf — sesudah muat
      // (termasuk muat ulang pasca-simpan) draf bersih kembali.
      const teksTtl = String(Math.max(1, Math.round((stats.ttl_seconds || 0) / 60) || 60));
      setTtlTeks(teksTtl);
      setTtlAwal(teksTtl);
      setTtlGalat(null);
      setGagalMuat(null);
    } catch (err: unknown) {
      setGagalMuat(getErrorMessage(err));
    } finally {
      setMemuat(false);
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  // B-1188: draf kotor = teks TTL berbeda dari potret server terakhir.
  // `cache != null` menggerbang sebelum statistik pertama termuat —
  // saat itu ttlTeks masih bawaan '60' dan ttlAwal masih kosong, yang
  // bukan edit operator.
  const ttlKotor = cache != null && ttlTeks !== ttlAwal;
  useEffect(() => {
    onKotorChange?.(ttlKotor);
  }, [ttlKotor, onKotorChange]);

  // Kegagalan simpan cukup toast: server tidak lagi menolak aktivasi
  // dengan kode kebijakan (Batch C1), jadi tidak ada penjelasan menetap
  // yang perlu ditampilkan.
  const tanganiGagalSimpan = (err: unknown, konteks: string) => {
    toast.error(`${konteks}: ${getErrorMessage(err)}`);
  };

  // Mengurai teks TTL menjadi menit yang sah, atau pesan galat. Tidak ada
  // penjepitan senyap: di luar rentang berarti ditolak (V-FF-18).
  const uraiTtl = (): { ttl: number } | { galat: string } => {
    const t = ttlTeks.trim();
    if (!/^\d+$/.test(t)) {
      return { galat: 'TTL harus berupa bilangan bulat menit (tanpa desimal).' };
    }
    const ttl = Number(t);
    if (ttl < 1 || ttl > TTL_MAKS_MENIT) {
      return { galat: `TTL harus antara 1 dan ${TTL_MAKS_MENIT} menit (maks 24 jam) — nilai ${ttl} menit tidak disimpan.` };
    }
    return { ttl };
  };

  const handleSimpanTTL = async () => {
    if (!cache) return;
    const hasil = uraiTtl();
    if ('galat' in hasil) {
      setTtlGalat(hasil.galat);
      toast.error(hasil.galat, 'TTL Tidak Valid');
      return;
    }
    const ttl = hasil.ttl;
    setTtlGalat(null);
    // B-1046: lapis 1 — aksi lain (atau aksi ini) yang sedang
    // berjalan menahan penerbitan update kedua.
    if (!mulaiMenyimpan()) return;
    try {
      // enabled selalu dikirim apa adanya dari statistik terakhir —
      // menyimpan TTL tidak mengubah status aktif/nonaktif.
      await api.system.updateCacheSettings(cache.enabled, ttl * 60);
      toast.success(`TTL cache respons tersimpan: ${ttl} menit.`, 'TTL Tersimpan');
      void muat();
    } catch (err: unknown) {
      tanganiGagalSimpan(err, 'Gagal menyimpan TTL');
    } finally {
      selesaiMenyimpan();
    }
  };

  const handleNonaktifkan = async () => {
    // B-1046: lapis 1 pada flag bersama (lihat handleSimpanTTL).
    if (!mulaiMenyimpan()) return;
    try {
      await api.system.updateCacheSettings(false, cache?.ttl_seconds ?? 3600);
      toast.info('Cache respons dinonaktifkan.', 'Pengaturan Cache');
      void muat();
    } catch (err: unknown) {
      tanganiGagalSimpan(err, 'Gagal menonaktifkan cache');
    } finally {
      selesaiMenyimpan();
    }
  };

  // Mengaktifkan dengan TTL dari kolom yang sedang tampil (divalidasi
  // dengan pengurai yang sama seperti simpan TTL — tidak ada nilai yang
  // terkirim tanpa terlihat operator).
  const handleAktifkan = async () => {
    const hasil = uraiTtl();
    if ('galat' in hasil) {
      setTtlGalat(hasil.galat);
      toast.error(hasil.galat, 'TTL Tidak Valid');
      return;
    }
    setTtlGalat(null);
    // B-1046: lapis 1 pada flag bersama (lihat handleSimpanTTL).
    if (!mulaiMenyimpan()) return;
    try {
      await api.system.updateCacheSettings(true, hasil.ttl * 60);
      toast.success('Cache respons diaktifkan.', 'Pengaturan Cache');
      void muat();
    } catch (err: unknown) {
      tanganiGagalSimpan(err, 'Gagal mengaktifkan cache');
    } finally {
      selesaiMenyimpan();
    }
  };

  const handleFlush = async () => {
    // B-718 (Fase 36): flush ikut gerbang basi B-650 — Fase 35
    // membekukan Nonaktifkan/Simpan TTL tetapi tombol ini
    // tertinggal, memberi rasa aman parsial di tab yang sama.
    if (basi) return;
    const ok = await confirmModal({
      title: 'Kosongkan Cache Respons?',
      message:
        'Apakah Anda yakin ingin mengosongkan seluruh entri cache inferensi di Redis? Permintaan berikutnya akan langsung menuju ke upstream.',
      confirmText: 'Ya, Kosongkan',
      cancelText: 'Batal',
      danger: true,
    });
    if (!ok) return;
    setMengosongkan(true);
    try {
      const res = await api.system.flushCache();
      toast.success(res.message || 'Cache respons berhasil dibersihkan.', 'Cache Dikosongkan');
      void muat();
    } catch (err: unknown) {
      toast.error('Gagal membersihkan cache: ' + getErrorMessage(err));
    } finally {
      setMengosongkan(false);
    }
  };

  const totalReq = (cache?.hits || 0) + (cache?.misses || 0);
  // B-1673: desimal koma id-ID ("75,0%") — toFixed(1) lama mencetak
  // titik ("75.0") di luar kaidah format terpusat Q-04.
  const hitRatio = totalReq > 0 ? formatDesimal(((cache?.hits || 0) / totalReq) * 100, 1) : '0,0';
  // B-405: cache === null berarti statistik BELUM TERUKUR (muatan
  // gagal atau masih berjalan) — badge, ringkasan, dan angka wajib
  // netral pada keadaan itu, bukan "NONAKTIF"/"0.0% hijau"/0 yang
  // definitif. Perlakuan yang sama dengan statistik cache di
  // Observability (B-225/B-313). Fase 19: keadaan ini kini diturunkan
  // dari modul keadaanMuat bersama, bukan pola manual lokal.
  const keadaanCache = keadaanMuat({
    memuat,
    gagal: gagalMuat != null,
    jumlah: cache ? 1 : 0,
  });
  const terukur = keadaanCache === 'ada';
  // B-650: keadaan BASI — data lama tampil (cache != null) tetapi
  // muat terakhir GAGAL (gagalMuat != null). Angka/badge di bawah
  // wajib ditandai sebagai data terakhir (pola B-638/B-546), dan
  // tombol yang bertindak atas keadaan itu (Nonaktifkan mengirim
  // ttl_seconds lama, Simpan TTL mengirim enabled lama) digerbang
  // sampai segarkan berhasil. B-405/B-453 hanya menggerbang muat
  // PERTAMA (cache === null); jalur muat-ulang-gagal-sesudah-sukses
  // ini yang luput (PB17-09).
  const basi = cache != null && gagalMuat != null;
  // B-453: rasio hanya bermakna bila penyebutnya terukur > 0 —
  // penyebut nol bukan "0.0%" (dan tidak boleh berwarna emerald,
  // semantik B-384: emerald hanya untuk nilai terukur bermakna).
  const rasioBermakna = terukur && totalReq > 0;

  return (
    // Sisa W4-B03 (Tahap Redesain): baris setelan (set-row)
    // dibatasi ±660px seperti patokan mockup Calm Console —
    // lihat catatan yang sama di DomainTab.
    <div className="max-w-[660px] bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Zap className="w-5 h-5 text-accent-text shrink-0" aria-hidden="true" />
          <div>
            <div className="flex items-center gap-2">
              {/* B-865: judul tab = h2, sejajar DomainTab/BackupTab/
                  AdvancedSettingsTab (sebelumnya h3 sendiri). */}
              <h2 className="text-base font-semibold text-text-primary">Cache Respons Redis</h2>
              <Badge variant={terukur && cache?.enabled ? 'success' : 'neutral'}>
                {!terukur ? (memuat ? 'MEMUAT…' : 'BELUM TERUKUR') : cache?.enabled ? 'AKTIF' : 'NONAKTIF'}
              </Badge>
            </div>
            <p className="text-[11px] text-text-muted mt-0.5">
              Respons identik dilayani dari Redis tanpa memanggil upstream.
            </p>
          </div>
        </div>
        {/* B-1673: whitespace-nowrap + shrink-0 — label tombol
            header dulu membungkus 2 baris di desktop karena baris
            header berbagi ruang dengan blok judul. */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto shrink-0">
          {cache?.enabled ? (
            <Button variant="danger" size="sm" isLoading={menyimpan} disabled={basi} onClick={() => void handleNonaktifkan()} className="whitespace-nowrap">
              Nonaktifkan Cache
            </Button>
          ) : (
            <Button variant="primary" size="sm" isLoading={menyimpan} disabled={!cache || basi} onClick={() => void handleAktifkan()} className="whitespace-nowrap">
              Aktifkan Cache
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            isLoading={mengosongkan}
            disabled={basi}
            onClick={() => void handleFlush()}
            className="text-red-400 hover:text-red-300 border-red-900/40 hover:bg-red-950/20 whitespace-nowrap"
            icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            Kosongkan Cache
          </Button>
        </div>
      </div>

      {/* Penjelasan perilaku & batas tahap awal aktivasi (Batch C1):
          ringkasan selalu tampil; rincian di balik Detail (InfoBanner). */}
      <InfoBanner
        variant="info"
        className="mt-4"
        summary={
          !terukur
            ? 'Statistik cache belum dapat dimuat — keadaan cache belum terukur.'
            : cache?.enabled
              ? 'Cache aktif — hanya respons sukses non-streaming tanpa tool yang disimpan.'
              : 'Cache nonaktif — aktifkan untuk melayani respons identik dari Redis.'
        }
      >
        Kunci cache terisolasi per API key: respons untuk satu kunci tidak pernah melayani kunci lain.
        Yang disimpan hanya respons sukses (2xx) non-streaming dari chat completions dan permukaan
        Anthropic; streaming, respons error, jawaban yang ditolak penyaring konten, dan permintaan
        yang mendeklarasikan tool tidak pernah di-cache. Perubahan provider, routing, atau pemetaan
        model membuat entri lama tidak terjangkau dan kedaluwarsa mengikuti TTL; perubahan kredensial
        mengosongkan cache. Menonaktifkan cache menghentikan penyajian dari cache seketika.
      </InfoBanner>


      {/* B-1031: galat muat memakai pola kanonis QueryError
          (role="alert" + aria-live="assertive") seperti semua
          permukaan galat muat lain — sebelumnya <p> polos tanpa
          jalur pengumuman apa pun ke teknologi bantu, pada muat
          awal maupun muat-ulang. */}
      {gagalMuat && (
        <div className="mt-4">
          <QueryError
            message={`Gagal memuat statistik cache: ${gagalMuat}`}
            onRetry={() => void muat()}
          />
        </div>
      )}

      {/* B-650: penanda "data terakhir" PERSISTEN ala B-638/B-546 —
          saat muat ulang gagal, badge/rasio/angka di bawah berasal
          dari muatan sukses terakhir; tanpa penanda ini "AKTIF" dan
          "75.0%" dibaca sebagai keadaan terukur saat ini. Hanya
          tampil bila memang ada data lama yang ditampilkan. */}
      {basi && (
        <p
          role="status"
          className="mt-4 text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3"
        >
          Angka di bawah adalah data terakhir yang berhasil dimuat, bukan keadaan terukur saat ini.
        </p>
      )}

      <div className="divide-y divide-border/60 mt-4">
        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <span className="text-[11px] text-text-muted block">Rasio Kena Cache</span>
            <span className="text-[11px] text-text-secondary block mt-0.5 font-mono">
              {terukur ? `${cache?.hits || 0} kena / ${totalReq} total` : 'belum terukur'}
            </span>
          </div>
          <span
            className={`text-xl font-bold font-mono ${rasioBermakna ? 'text-emerald-400' : 'text-text-muted'}`}
          >
            {memuat && !terukur ? '…' : rasioBermakna ? `${hitRatio}%` : '—'}
          </span>
        </div>

        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <span className="text-[11px] text-text-muted block">Kena Cache (Hemat Biaya)</span>
            <span className="text-[11px] text-emerald-400/80 block mt-0.5">
              Dilayani lokal, tanpa upstream
            </span>
          </div>
          <span className="text-xl font-bold font-mono text-text-primary">
            {terukur ? cache?.hits || 0 : '—'}
          </span>
        </div>

        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <span className="text-[11px] text-text-muted block">Total Entri di Redis</span>
            <span className="text-[11px] text-text-secondary block mt-0.5">
              Prompt aktif tersimpan
            </span>
          </div>
          <span className="text-xl font-bold font-mono text-text-primary">
            {terukur ? cache?.total_entries || 0 : '—'}
          </span>
        </div>

        <div className="py-3 flex items-start justify-between gap-4">
          <div className="flex-1">
            <span className="text-[11px] font-medium uppercase tracking-wider text-text-muted block">Durasi Simpan (TTL)</span>
            <div className="flex items-center gap-1.5 mt-1">
              <input
                id="cache-ttl-minutes"
                aria-label="Durasi simpan cache dalam menit"
                type="number"
                min="1"
                max={TTL_MAKS_MENIT}
                value={ttlTeks}
                aria-invalid={ttlGalat !== null}
                aria-describedby={ttlGalat ? 'cache-ttl-galat' : undefined}
                onChange={(e) => {
                  setTtlTeks(e.target.value);
                  setTtlGalat(null);
                }}
                className="w-16 bg-bg-base border border-border/80 rounded px-1.5 py-0.5 min-h-[44px] sm:min-h-[38px] text-xs text-text-primary font-mono focus:border-accent focus:outline-none"
              />
              <span className="text-xs text-text-secondary">menit</span>
              <Tooltip content="Simpan TTL" position="left">
                <button
                  type="button"
                  onClick={() => void handleSimpanTTL()}
                  disabled={menyimpan || !cache || basi}
                  className="p-1.5 rounded bg-accent/20 hover:bg-accent/30 text-accent-text ml-auto text-xs min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] flex items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                  aria-label="Simpan TTL"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </Tooltip>
            </div>
          </div>
          {ttlGalat ? (
            <GalatField id="cache-ttl-galat" className="text-[11px] text-red-400 mt-1 block">
              {ttlGalat}
            </GalatField>
          ) : (
            <span className="text-[11px] text-text-muted mt-1 block">
              {(() => {
                const n = Number(ttlTeks);
                if (!Number.isInteger(n) || n < 1) {
                  return `Rentang sah 1–${TTL_MAKS_MENIT} menit (maks 24 jam)`;
                }
                return n >= 60
                  ? `Sekitar ${formatDesimal(n / 60, 1)} jam masa berlaku (rentang sah 1–${TTL_MAKS_MENIT} menit)`
                  : `Sekitar ${n} menit masa berlaku`;
              })()}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
