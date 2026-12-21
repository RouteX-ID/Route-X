import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Zap, Trash2, CheckCircle2 } from 'lucide-react';
import { api } from '../../api/client';
import type { ResponseCacheStats } from '../../types';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { GalatField } from '../common/GalatField';
import { InputBilangan } from '../common/InputBilangan';
import { Tooltip } from '../common/Tooltip';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from './utils';
import { InfoBanner } from '../common/InfoBanner';
import { QueryError } from '../common/QueryError';
import { keadaanMuat } from '../../lib/keadaanMuat';
import { formatDesimal } from '../../lib/formatToken';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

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
  const { t, tJamak } = useBahasa();
  const [cache, setCache] = useState<ResponseCacheStats | null>(null);
  const [memuat, setMemuat] = useState<boolean>(true);
  // Blacksmith ronde 3 PR #170 (P3): galat muat disimpan mentah dan
  // dirender getErrorMessage saat tampil agar ikut saklar bahasa
  // (pola loadError/domainError/backupError di Settings).
  const [gagalMuat, setGagalMuat] = useState<{ galat: unknown } | null>(null);
  // B-1782: TTL dipegang sebagai BILANGAN sah lewat komponen bersama
  // InputBilangan (audit3 V-FF-18/V-FF-02): kolom memegang teks mentah
  // secara lokal — boleh dikosongkan saat mengetik, nilai hanya
  // diteruskan ke induk bila bilangan bulat sah 1..1440, teks tak sah
  // menampilkan galat per-field tanpa mengubah state induk. Jadi yang
  // tersimpan selalu yang operator maksud; tidak ada penjepitan senyap
  // maupun simpan nilai lama diam-diam (submit ditahan selama kolom
  // tak sah, pola validitas per-field FE-21 seperti ComboBuilder).
  const [ttlMenit, setTtlMenit] = useState<number>(60);
  // B-1188: potret TTL server terakhir (menit) — pembanding kekotoran draf.
  const [ttlAwal, setTtlAwal] = useState<number | null>(null);
  // B-1782: validitas per-field dari InputBilangan (FE-21) — false
  // selama kolom menampilkan galat; submit ditahan selama false.
  const [ttlSah, setTtlSah] = useState<boolean>(true);
  // Neon ronde 1 PR #75 (temuan 1): pencacah revisi muat — pola
  // presetRev CreateBudgetDrawer. InputBilangan hanya menyinkronkan
  // ulang teks lokal bila prop value BERUBAH; bila draf tak sah
  // ("2000"/kosong) lalu muat() mengembalikan TTL server yang SAMA
  // dengan nilai sah terakhir, value tidak berubah dan draf tak sah
  // tertinggal — padahal kontrak muat() "sesudah muat draf bersih
  // kembali". key={muatRev} memaksa remount ke potret server tiap
  // muat berhasil.
  const [muatRev, setMuatRev] = useState<number>(0);
  const [ttlGalat, setTtlGalat] = useState<KunciBahasa | null>(null);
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
      const menit = Math.max(1, Math.round((stats.ttl_seconds || 0) / 60) || 60);
      setTtlMenit(menit);
      setTtlAwal(menit);
      setTtlGalat(null);
      // Neon ronde 1 PR #75 (temuan 1): muat berhasil selalu
      // mereset draf — termasuk draf tak sah saat TTL server sama
      // dengan nilai sah terakhir (remount lewat key + sah=true).
      setMuatRev((r) => r + 1);
      setTtlSah(true);
      setGagalMuat(null);
    } catch (err: unknown) {
      setGagalMuat({ galat: err });
    } finally {
      setMemuat(false);
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  // B-1188: draf kotor = menit berbeda dari potret server terakhir,
  // ATAU kolom sedang tak sah — draf tak sah itu edit operator yang
  // ikut hilang bila pindah tab (teksnya hidup di InputBilangan),
  // jadi penjaga pindah tab wajib menahannya walau nilai induk belum
  // berubah. `cache != null` menggerbang sebelum statistik pertama
  // termuat — saat itu ttlMenit masih bawaan 60 dan ttlAwal masih
  // null, yang bukan edit operator.
  const ttlKotor = cache != null && (ttlMenit !== ttlAwal || !ttlSah);
  useEffect(() => {
    onKotorChange?.(ttlKotor);
  }, [ttlKotor, onKotorChange]);

  // Kegagalan simpan cukup toast: server tidak lagi menolak aktivasi
  // dengan kode kebijakan (Batch C1), jadi tidak ada penjelasan menetap
  // yang perlu ditampilkan.
  const tanganiGagalSimpan = (err: unknown, konteks: string) => {
    toast.error(t('pengaturan.gagalSimpanCache', { konteks, pesan: getErrorMessage(err) }));
  };

  // B-1782: penahan submit saat kolom TTL tak sah (pola FE-21 seperti
  // ComboBuilder/CreateBudgetDrawer). Nilai tak sah tidak pernah sampai
  // ke state induk, jadi tanpa penahan ini simpan akan menulis nilai
  // lama diam-diam selagi kolom menampilkan galat. Galat per-field
  // ("Nilai maksimal 1440." dsb.) sudah tampil di bawah kolom lewat
  // InputBilangan; galat tingkat tab ini (id cache-ttl-galat, dirujuk
  // aria-describedby) menegaskan nilai tidak disimpan.
  const tolakSimpanTakSah = (): boolean => {
    if (ttlSah) return false;
    const galat = t('pengaturan.ttlTidakSah');
    setTtlGalat('pengaturan.ttlTidakSah');
    toast.error(galat, t('pengaturan.ttlTidakValid'));
    return true;
  };

  // B-1782: galat tingkat tab dibersihkan begitu kolom kembali sah —
  // perilaku lama membersihkan galat pada tiap perubahan kolom.
  const tanganiValiditasTtl = (sah: boolean) => {
    setTtlSah(sah);
    if (sah) setTtlGalat(null);
  };

  const handleSimpanTTL = async () => {
    if (!cache) return;
    if (tolakSimpanTakSah()) return;
    setTtlGalat(null);
    // B-1046: lapis 1 — aksi lain (atau aksi ini) yang sedang
    // berjalan menahan penerbitan update kedua.
    if (!mulaiMenyimpan()) return;
    try {
      // enabled selalu dikirim apa adanya dari statistik terakhir —
      // menyimpan TTL tidak mengubah status aktif/nonaktif.
      await api.system.updateCacheSettings(cache.enabled, ttlMenit * 60);
      toast.success(tJamak('pengaturan.ttlTersimpanPesanSatu', 'pengaturan.ttlTersimpanPesanLain', ttlMenit), t('pengaturan.ttlTersimpan'));
      void muat();
    } catch (err: unknown) {
      tanganiGagalSimpan(err, t('pengaturan.gagalSimpanTtl'));
    } finally {
      selesaiMenyimpan();
    }
  };

  const handleNonaktifkan = async () => {
    // B-1046: lapis 1 pada flag bersama (lihat handleSimpanTTL).
    if (!mulaiMenyimpan()) return;
    try {
      await api.system.updateCacheSettings(false, cache?.ttl_seconds ?? 3600);
      toast.info(t('pengaturan.cacheDinonaktifkan'), t('pengaturan.pengaturanCache'));
      void muat();
    } catch (err: unknown) {
      tanganiGagalSimpan(err, t('pengaturan.gagalNonaktifkanCache'));
    } finally {
      selesaiMenyimpan();
    }
  };

  // Mengaktifkan dengan TTL dari kolom yang sedang tampil — kolom tak
  // sah menahan aktivasi (penahan yang sama seperti simpan TTL), jadi
  // tidak ada nilai yang terkirim tanpa terlihat operator.
  const handleAktifkan = async () => {
    if (tolakSimpanTakSah()) return;
    setTtlGalat(null);
    // B-1046: lapis 1 pada flag bersama (lihat handleSimpanTTL).
    if (!mulaiMenyimpan()) return;
    try {
      await api.system.updateCacheSettings(true, ttlMenit * 60);
      toast.success(t('pengaturan.cacheDiaktifkan'), t('pengaturan.pengaturanCache'));
      void muat();
    } catch (err: unknown) {
      tanganiGagalSimpan(err, t('pengaturan.gagalAktifkanCache'));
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
      title: t('pengaturan.kosongkanCacheJudul'),
      message: t('pengaturan.kosongkanCachePesan'),
      confirmText: t('pengaturan.yaKosongkan'),
      cancelText: t('umum.batal'),
      danger: true,
    });
    if (!ok) return;
    setMengosongkan(true);
    try {
      const res = await api.system.flushCache();
      // Blacksmith ronde 1 PR #170 temuan 2: pesan sukses backend
      // selalu Indonesia — toast dirumuskan dari kamus + jumlah
      // terhapus, dan engine tak terpasang (deleted 0 juga)
      // dibedakan lewat engine_available, bukan teks pesan.
      if (res.engine_available === false) {
        toast.warn(t('pengaturan.cacheEngineTidakTerpasang'));
      } else {
        toast.success(
          tJamak('pengaturan.cacheDihapusSatu', 'pengaturan.cacheDihapusLain', res.deleted),
          t('pengaturan.cacheDikosongkan'),
        );
      }
      void muat();
    } catch (err: unknown) {
      toast.error(t('pengaturan.gagalBersihkanCache', { pesan: getErrorMessage(err) }));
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
      {/* B-1894: bertumpuk sampai xl — terukur render nyata
          768px: baris sm:flex-row menekan judul hingga 65px
          (72px tinggi, membungkus 4 baris) karena tombol
          nowrap shrink-0 memakan 289px dari panel 448px.
          Neon PR-2: baris mulai lg hanya menggeser jepit yang
          sama ke 1024px (subnavigasi Pengaturan tampil,
          panel ±496px, judul 65x72px lagi) — xl yang aman. */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Zap className="w-5 h-5 text-text-muted shrink-0" aria-hidden="true" />
          <div>
            <div className="flex items-center gap-2">
              {/* B-865: judul tab = h2, sejajar DomainTab/BackupTab/
                  AdvancedSettingsTab (sebelumnya h3 sendiri). */}
              <h2 className="text-base font-semibold text-text-primary">{t('pengaturan.cacheJudul')}</h2>
              <Badge variant={terukur && cache?.enabled ? 'success' : 'neutral'}>
                {!terukur ? (memuat ? t('pengaturan.lencanaMemuat') : t('pengaturan.lencanaBelumTerukur')) : cache?.enabled ? t('pengaturan.lencanaAktif') : t('pengaturan.lencanaNonaktif')}
              </Badge>
            </div>
            <p className="text-label text-text-muted mt-0.5">
              {t('pengaturan.cacheDeskripsi')}
            </p>
          </div>
        </div>
        {/* B-1673: whitespace-nowrap + shrink-0 — label tombol
            header dulu membungkus 2 baris di desktop karena baris
            header berbagi ruang dengan blok judul. */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full xl:w-auto shrink-0">
          {cache?.enabled ? (
            <Button variant="danger" size="sm" isLoading={menyimpan} disabled={basi} onClick={() => void handleNonaktifkan()} className="whitespace-nowrap">
              {t('pengaturan.nonaktifkanCache')}
            </Button>
          ) : (
            <Button variant="primary" size="sm" isLoading={menyimpan} disabled={!cache || basi} onClick={() => void handleAktifkan()} className="whitespace-nowrap">
              {t('pengaturan.aktifkanCache')}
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
            {t('pengaturan.kosongkanCache')}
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
            ? t('pengaturan.cacheBelumTerukur')
            : cache?.enabled
              ? t('pengaturan.cacheAktifRingkasan')
              : t('pengaturan.cacheNonaktifRingkasan')
        }
      >
        {t('pengaturan.cacheRincian')}
      </InfoBanner>


      {/* B-1031: galat muat memakai pola kanonis QueryError
          (role="alert" + aria-live="assertive") seperti semua
          permukaan galat muat lain — sebelumnya <p> polos tanpa
          jalur pengumuman apa pun ke teknologi bantu, pada muat
          awal maupun muat-ulang. */}
      {gagalMuat && (
        <div className="mt-4">
          <QueryError
            message={t('pengaturan.gagalMuatStatistikCache', { pesan: getErrorMessage(gagalMuat.galat) })}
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
          {t('pengaturan.angkaDataTerakhir')}
        </p>
      )}

      <div className="divide-y divide-border/60 mt-4">
        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <span className="text-label text-text-muted block">{t('pengaturan.rasioKenaCache')}</span>
            <span className="text-label text-text-secondary block mt-0.5 font-mono">
              {terukur ? tJamak('pengaturan.kenaTotalSatu', 'pengaturan.kenaTotalLain', cache?.hits || 0, { total: totalReq }) : t('pengaturan.belumTerukur')}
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
            <span className="text-label text-text-muted block">{t('pengaturan.kenaCacheHemat')}</span>
            {/* Refaktor UI/UX Des 2026: keterangan statis, bukan status —
                netral (dulu hijau emerald seolah nilai sehat). */}
            <span className="text-label text-text-secondary block mt-0.5">
              {t('pengaturan.dilayaniLokal')}
            </span>
          </div>
          <span className="text-xl font-bold font-mono text-text-primary">
            {terukur ? cache?.hits || 0 : '—'}
          </span>
        </div>

        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <span className="text-label text-text-muted block">{t('pengaturan.totalEntriRedis')}</span>
            <span className="text-label text-text-secondary block mt-0.5">
              {t('pengaturan.promptAktifTersimpan')}
            </span>
          </div>
          <span className="text-xl font-bold font-mono text-text-primary">
            {terukur ? cache?.total_entries || 0 : '—'}
          </span>
        </div>

        {/* Neon ronde 1 PR #75 (temuan 2 + UI 3): baris menumpuk di
            ponsel (flex-col) agar kolom kanan petunjuk/galat mendapat
            lebar penuh panel — sebelumnya terjepit 84px di 390px. */}
        <div className="py-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-4">
          <div className="flex-1">
            <span className="text-label font-medium uppercase tracking-wider text-text-muted block">{t('pengaturan.durasiSimpanTtl')}</span>
            {/* Neon ronde 1 PR #75 (temuan 2 + UI 1–2): baris kontrol
                items-start + "menit" setinggi input, agar "menit" dan
                tombol Simpan TTL tidak bergeser ke bawah saat galat
                per-field tampil di bawah input. */}
            <div className="flex items-start gap-1.5 mt-1">
              {/* B-1782: kolom TTL memakai komponen bersama InputBilangan
                  (inputMode="numeric" + galat per-field + validitas
                  FE-21) — menggantikan <input type="number"> mentah.
                  Pembungkus selebar input (w-28 = 112px, sama dengan
                  input): pesan galat per-field muat satu baris untuk
                  "Nilai maksimal 1440." (dua baris untuk pesan kosong),
                  dan tidak ada celah ke "menit" — Neon ronde 1 mengukur
                  celah 70px pada pembungkus w-36 yang lebih lebar dari
                  input w-20 sebelumnya. */}
              <div className="w-28 shrink-0">
                <InputBilangan
                  key={muatRev}
                  id="cache-ttl-minutes"
                  ariaLabel={t('pengaturan.durasiSimpanAria')}
                  value={ttlMenit}
                  onChange={setTtlMenit}
                  onValidityChange={tanganiValiditasTtl}
                  min={1}
                  max={TTL_MAKS_MENIT}
                  ariaInvalidTambahan={ttlGalat !== null}
                  ariaDescribedByTambahan={ttlGalat ? 'cache-ttl-galat' : undefined}
                  className="w-28 bg-bg-base border border-border/80 rounded px-1.5 py-0.5 min-h-[44px] sm:min-h-[38px] text-xs text-text-primary font-mono focus:border-accent focus:outline-none"
                />
              </div>
              <span className="text-xs text-text-secondary h-[44px] sm:h-[38px] inline-flex items-center">{t('pengaturan.menit')}</span>
              {/* Neon ronde 2 PR #75: pembungkus Tooltip disejajarkan
                  setinggi input (h-44 ponsel / h-38 desktop) agar tombol
                  Simpan TTL 28px sejajar tengah dengan input dan "menit"
                  di desktop — sebelumnya menempel tepi atas (sumbu tengah
                  meleset -5px). Tooltip meneruskan className ke div
                  pembungkusnya (relative inline-flex). */}
              <Tooltip content={t('pengaturan.simpanTtl')} position="left" className="h-[44px] sm:h-[38px] items-center">
                <button
                  type="button"
                  onClick={() => void handleSimpanTTL()}
                  disabled={menyimpan || !cache || basi}
                  className="p-1.5 rounded bg-accent/20 hover:bg-accent/30 text-accent-text ml-auto text-xs min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] flex items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                  aria-label={t('pengaturan.simpanTtl')}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </Tooltip>
            </div>
          </div>
          {ttlGalat ? (
            <GalatField id="cache-ttl-galat" className="text-label text-red-400 mt-1 block">
              {t(ttlGalat)}
            </GalatField>
          ) : (
            <span className="text-label text-text-muted mt-1 block">
              {(() => {
                // B-1782: petunjuk dihitung dari menit sah terakhir;
                // selama kolom tak sah, tampilkan rentang sah saja —
                // angka "Sekitar …" dari nilai lama akan menyesatkan.
                if (!ttlSah) {
                  return t('pengaturan.rentangSahTtl', { maks: TTL_MAKS_MENIT });
                }
                return ttlMenit >= 60
                  ? t('pengaturan.sekitarJam', { jam: formatDesimal(ttlMenit / 60, 1), maks: TTL_MAKS_MENIT })
                  : tJamak('pengaturan.sekitarMenitSatu', 'pengaturan.sekitarMenitLain', ttlMenit);
              })()}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
