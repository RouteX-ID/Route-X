import React, { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { RequestLog, RequestEvent, RequestPayload } from '../types';
import { getErrorMessage } from '../utils/error';
import { DataTableShell } from '../components/common/DataTableShell';
import { Button } from '../components/common/Button';
import { Toggle } from '../components/common/Toggle';
import { PageHeader } from '../components/common/PageHeader';
import { QueryError } from '../components/common/QueryError';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import { PeringatanDaftarTerpotong } from '../components/common/PeringatanDaftarTerpotong';
import { keadaanMuat } from '../lib/keadaanMuat';
import { RefreshCw, Activity } from 'lucide-react';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';
import {
  RequestFilterBar,
  ID_REGION_HASIL_PERMINTAAN,
  RequestTableSkeleton,
  RequestTableRow,
  RequestCardMobile,
  RequestInspectorDrawer,
  KepalaTabelPermintaan,
  type RequestTabFilter,
} from '../components/requests';

// Awal rentang untuk pilihan "Semua Waktu": dikirim sebagai from eksplisit
// agar backend tidak diam-diam memakai bawaan 24 jamnya di balik label itu
// (audit3 V-FJ-03). Epoch cukup lama untuk mencakup seluruh riwayat.
const AWAL_SEMUA_WAKTU = '1970-01-01T00:00:00Z';

export interface RequestsProps {
  // D04: tujuan tab dari URL (?tab=errors dari KPI Dasbor), pola
  // initialTab Anggaran (App.tsx).
  initialTab?: RequestTabFilter;
}

export const Requests: React.FC<RequestsProps> = ({ initialTab = 'all' }) => {
  const { t, tJamak } = useBahasa();
  const [requests, setRequests] = useState<RequestLog[]>([]);
  // UI12 (audit Astra): kursor terikat identitas kueri yang
  // menerbitkannya. Kursor daftar lama tidak boleh dipakai sesudah
  // filter berubah — dulu klik Muat Lebih selagi halaman pertama
  // filter baru belum tiba mengirim kursor lama bersama filter baru
  // dan membuang halaman pertama itu (penjaga urutan naik), sehingga
  // daftar dapat mencampur dua filter.
  const [nextCursor, setNextCursor] = useState<
    { nilai: string; identitas: string } | undefined
  >();
  const [activeTab, setActiveTab] = useState<RequestTabFilter>(initialTab);
  // D04: sinkron bila tujuan URL berubah selagi halaman terpasang
  // (pola Anggaran) — hanya saat initialTab berubah, klik tab
  // pengguna sesudahnya tidak ditimpa render ulang biasa.
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  // FE-13 (issue #49): backend memberi status_code prioritas mutlak
  // atas status_class, jadi tab dan filter kode wajib diselaraskan
  // di sini — tanpa ini tab Sukses bisa menampilkan baris 500.
  const ubahTab = (tab: RequestTabFilter) => {
    setActiveTab(tab);
    if (statusFilter) {
      const kode = parseInt(statusFilter, 10);
      const sukses = kode >= 200 && kode < 300;
      // Temuan Neon ronde 3 PR #53: tab 'all' juga wajib
      // membersihkan filter kode — status_code menang mutlak atas
      // status_class di backend, jadi tanpa ini tab "Semua
      // Permintaan" tetap hanya menampilkan galat 500.
      if (tab === 'all' || (tab === 'success' && !sukses) || (tab === 'errors' && sukses)) {
        setStatusFilter('');
      }
    }
  };
  const ubahStatusFilter = (kode: string) => {
    setStatusFilter(kode);
    if (kode) {
      const n = parseInt(kode, 10);
      if (n >= 200 && n < 300) setActiveTab('success');
      else if (n >= 400) setActiveTab('errors');
    }
  };
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [timeRangeFilter, setTimeRangeFilter] = useState('');
  // UI12: identitas kueri semasa — gabungan seluruh filter yang
  // menentukan isi daftar. Kursor hanya sah untuk identitas yang
  // sama persis; mengetik kata kunci baru pun langsung
  // membatalkannya, sebelum debounce sempat menembak.
  const identitasKueri = (kataKunci: string) =>
    JSON.stringify([activeTab, kataKunci, providerFilter, statusFilter, timeRangeFilter]);
  const identitasSemasa = identitasKueri(search);
  // Opsi dropdown provider adalah provider NYATA milik operator dari API —
  // bukan daftar slug vendor karangan yang tidak pernah cocok dengan
  // provider_id mana pun (audit3 V-FJ-03).
  const [providers, setProviders] = useState<Array<{ id: string; name: string }>>([]);
  // B-454: kegagalan daftar provider untuk filter dicatat — dulu
  // ditelan sehingga "tidak ada provider" dan "gagal dimuat" tidak
  // dapat dibedakan operator.
  const [providersError, setProvidersError] = useState<{ galat: unknown } | null>(null);
  // Butir 8: daftar provider filter terpotong (listAll mencapai
  // batas pengaman) ditandai, bukan tampil seolah lengkap.
  const [providersTerpotong, setProvidersTerpotong] = useState(false);
  const [selectedReq, setSelectedReq] = useState<RequestLog | null>(null);
  const [reqEvents, setReqEvents] = useState<RequestEvent[]>([]);
  const [reqPayload, setReqPayload] = useState<RequestPayload | null>(null);
  // Payload yang tidak tersimpan (404 dari endpoint payload) adalah keadaan
  // yang bisa sah — request ditolak sebelum body-nya dibaca, atau payload
  // sudah terhapus retensi — bukan kegagalan muat, jadi dibedakan dari
  // error inspector sungguhan (B-078, diluruskan Putaran #57: sejak B-1250
  // body memang direkam untuk request yang body-nya dibaca).
  const [payloadTidakTersimpan, setPayloadTidakTersimpan] = useState(false);
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);
  // B-1892: muat awal dimulai dari true — render pertama sebelum
  // efek menembak tidak boleh mengklaim "Tidak ada catatan"
  // (kilasan empty-state). Muat-lebih punya penanda sendiri agar
  // daftar yang sudah tampil tidak diganti skeleton (pola
  // AuditLogs isLoadingMore).
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isLiveFeed, setIsLiveFeed] = useState(false);
  const [loadError, setLoadError] = useState<{ galat: unknown } | null>(null);
  // PR-I4: galat inspector disimpan sebagai kunci+nilai (atau
  // pesan mentah backend apa adanya) agar tampil mengikuti
  // bahasa aktif, bukan teks terterjemah sebelum await selesai.
  const [inspectorError, setInspectorError] = useState<
    | { kunci: KunciBahasa; nilai?: Record<string, string> }
    | { mentah: string }
    // Rincian kegagalan per sumber disimpan sebagai deskriptor
    // galat mentah dan diterjemahkan saat render (getErrorMessage
    // menyelesaikan kunci galat frontend dalam bahasa aktif;
    // pesan backend tetap apa adanya).
    | { rincian: Array<{ sumber: string; galat: unknown }> }
    | { galat: unknown }
    | null
  >(null);
  // B-593: penanda kegagalan EVENTS secara terpisah dari `inspectorError`
  // gabungan (events dan/atau payload). Bila HANYA payload gagal sementara
  // events kosong secara sah, klaim kosong timeline tetap benar — jadi
  // gerbangnya harus penanda khusus ini, bukan `inspectorError`.
  const [eventsGagal, setEventsGagal] = useState(false);
  // B-612: inspector SEDANG memuat events/payload — modal menampilkan
  // "Memuat…" (bukan klaim kosong definitif) selama fetch berlangsung.
  const [inspectorMemuat, setInspectorMemuat] = useState(false);

  // Penjaga race inspector: abaikan respons basi bila user sudah klik request lain.
  const inspectorReqRef = useRef(0);
  // Butir 15: penjaga unmount loadRequests/handleInspect.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  // Butir 9: kursor benar-benar habis (respons non-senyap tanpa
  // next_cursor) dibedakan dari kursor hilang karena muatan segar
  // gagal — hanya yang terakhir boleh diadopsi refresh senyap.
  const kursorHabisRef = useRef(false);
  // Penjaga race daftar: abaikan respons basi bila user sudah ganti tab/cari.
  const listReqRef = useRef(0);
  // PR #140 (Blacksmith): reqId muatan non-senyap yang sedang
  // berjalan (segar / muat-lebih). Refresh senyap live yang
  // menembak di tengahnya dulu menaikkan listReqRef, sehingga
  // halaman muat-lebih yang pulang sesudahnya dianggap basi dan
  // dibuang, dan finally-nya tidak mereset isLoadingMore (tombol
  // terkunci selamanya). Refresh senyap kini dilewati selama
  // muatan non-senyap berjalan — siklus 4 detik berikutnya
  // menyusul. Ref (bukan state) karena closure interval tidak
  // melihat state terbaru.
  const muatSegarReqRef = useRef<number | null>(null);
  const muatLebihReqRef = useRef<number | null>(null);
  // FE-34: kata kunci muatan terakhir yang sudah ditembakkan — debounce
  // pencarian melewati kata kunci yang sama agar submit eksplisit
  // (Enter / tombol X) tidak memicu muatan kedua.
  const pencarianTerakhirRef = useRef('');
  // Handle timer debounce aktif — muatan eksplisit (Enter, tombol X,
  // Setel Ulang, ganti filter) membatalkannya agar timer yang sudah
  // terjadwal tidak menembak muatan kedua (tinjauan Neon PR #80).
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounce pencarian: mengetik tidak langsung menembak API, tunggu 400ms diam.
  const searchFirstRef = useRef(true);
  useEffect(() => {
    if (searchFirstRef.current) {
      searchFirstRef.current = false;
      return;
    }
    // FE-34: kata kunci yang baru dimuat lewat submit eksplisit tidak
    // dimuat ulang oleh debounce.
    if (search === pencarianTerakhirRef.current) return;
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      // Cek ulang saat menembak: submit eksplisit bisa saja sudah
      // memuat kata kunci ini selama timer menunggu.
      if (search === pencarianTerakhirRef.current) return;
      void loadRequests();
    }, 400);
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, [search]);

  const loadRequests = async (
    cursor?: { nilai: string; identitas: string },
    silent = false,
    kataKunci?: string,
  ) => {
    // PR #140: lewati refresh senyap selagi muatan non-senyap
    // berjalan (lihat muatSegarReqRef) — jangan naikkan
    // listReqRef di bawah muatan yang sedang ditunggu operator.
    if (silent && (muatSegarReqRef.current !== null || muatLebihReqRef.current !== null)) return;
    // UI12: muat-lebih ditolak di handler (bukan hanya tombol
    // disembunyikan) bila kursornya milik kueri lain atau halaman
    // pertama kueri semasa masih berjalan — kursor lama tidak
    // pernah terkirim bersama filter baru dan halaman pertama itu
    // tidak dibuang oleh kenaikan penjaga urutan di bawah.
    if (cursor && (muatSegarReqRef.current !== null || cursor.identitas !== identitasSemasa)) return;
    // Muatan segar eksplisit membatalkan debounce yang masih menunggu —
    // kata kuncinya sudah (atau sedang) dimuat oleh panggilan ini.
    if (!cursor && !silent && debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const reqId = ++listReqRef.current;
    if (!silent) {
      if (cursor) {
        muatLebihReqRef.current = reqId;
        setIsLoadingMore(true);
      } else {
        muatSegarReqRef.current = reqId;
        kursorHabisRef.current = false;
        setIsLoading(true);
        // UI12: muatan segar membatalkan kursor sebelumnya sejak
        // dimulai — selama halaman pertama berjalan maupun bila ia
        // gagal, tidak ada kursor lama yang dapat diklik.
        setNextCursor(undefined);
      }
    }
    try {
      const params: Record<string, string | number> = { limit: 25 };
      if (cursor) params.cursor = cursor.nilai;
      if (activeTab === 'errors') params.status_class = 'error';
      // BE-17: 'success', bukan '2xx' — kelas 2xx meloloskan stream 200
      // yang terputus (error_type terisi) ke tab Sukses; 'success' di
      // backend berarti status < 400 DAN error_type kosong.
      if (activeTab === 'success') params.status_class = 'success';
      // FE-34: override kata kunci eksplisit menang atas state — submit
      // dari tombol X membawa '' sebelum state sempat berubah, sehingga
      // muatan tidak lagi memakai kata kunci lama (stale closure).
      const kataKunciEfektif = kataKunci !== undefined ? kataKunci : search;
      if (!cursor) pencarianTerakhirRef.current = kataKunciEfektif;
      if (kataKunciEfektif) params.search = kataKunciEfektif;
      // provider_id adalah filter kanonis backend; nilai dropdown kini ID
      // provider operator, bukan slug vendor (audit3 V-FJ-03).
      if (providerFilter) params.provider_id = providerFilter;
      if (statusFilter) params.status_code = statusFilter;
      if (timeRangeFilter) {
        params.time_range = timeRangeFilter;
      } else {
        // "Semua Waktu" harus benar-benar tanpa batas bawah.
        params.from = AWAL_SEMUA_WAKTU;
      }

      const res = await api.requests.list(params);
      if (!mountedRef.current || listReqRef.current !== reqId) return;
      if (silent) {
        // Mode Live (audit3 V-FJ-14): GABUNGKAN halaman pertama yang segar
        // ke daftar yang sudah tampil, jangan menggantinya — versi lama
        // mereset daftar ke 25 baris setiap 4 detik dan membuang halaman
        // "Muat Lebih Banyak" yang sudah dimuat operator. Kursor lama
        // dipertahankan: ia menunjuk sesudah halaman terdalam yang dimuat,
        // dan halaman segar hanya berisi item yang lebih baru darinya.
        const fresh = res.items || [];
        setRequests((prev) => {
          const kunci = (x: RequestLog) => x.id || x.request_id;
          const freshKeys = new Set(fresh.map(kunci));
          return [...fresh, ...prev.filter((x) => !freshKeys.has(kunci(x)))];
        });
        // Butir 9: kursor yang hilang (muatan segar gagal) diadopsi
        // dari respons senyap beridentitas kueri sama agar tombol
        // Muat Lebih Banyak bisa muncul lagi; kursor yang memang
        // habis tidak dihidupkan kembali (halaman duplikat).
        if (res.next_cursor && !kursorHabisRef.current) {
          const kursorSenyap = res.next_cursor;
          setNextCursor(
            (prev) => prev ?? { nilai: kursorSenyap, identitas: identitasKueri(kataKunciEfektif) },
          );
        }
      } else if (cursor) {
        kursorHabisRef.current = !res.next_cursor;
        // Tinjauan CodeRabbit PR #281: halaman yang ditambahkan
        // dideduplikasi terhadap daftar yang sudah tampil (dan di
        // dalam halaman itu sendiri). Refresh eksplisit yang gagal
        // sesudah beberapa halaman termuat menghapus nextCursor
        // tetapi mempertahankan requests; refresh senyap kemudian
        // mengadopsi kembali kursor halaman pertama (butir 9), dan
        // Muat Lebih Banyak mengambil halaman kedua yang SUDAH
        // tampil. Deduplikasi id||request_id menjaga invarian
        // "setiap permintaan tampil sekali" untuk jalur kursor mana
        // pun, konsisten dengan penjaga kursorHabisRef di atas.
        setRequests((prev) => {
          const kunci = (x: RequestLog) => x.id || x.request_id;
          const sudahTampil = new Set(prev.map(kunci));
          const tambahan = (res.items || []).filter((x) => {
            const k = kunci(x);
            if (sudahTampil.has(k)) return false;
            sudahTampil.add(k);
            return true;
          });
          return [...prev, ...tambahan];
        });
        // UI12: kursor berikutnya mewarisi identitas kueri yang sama.
        setNextCursor(
          res.next_cursor ? { nilai: res.next_cursor, identitas: cursor.identitas } : undefined,
        );
      } else {
        kursorHabisRef.current = !res.next_cursor;
        setRequests(res.items || []);
        // UI12: identitas dicatat dari kata kunci EFEKTIF muatan ini
        // (override submit eksplisit bisa mendahului state search).
        setNextCursor(
          res.next_cursor
            ? { nilai: res.next_cursor, identitas: identitasKueri(kataKunciEfektif) }
            : undefined,
        );
      }
      setLoadError(null);
    } catch (err: unknown) {
      if (!mountedRef.current || listReqRef.current !== reqId) return;
      setLoadError({ galat: err });
    } finally {
      // PR #140: pemilik muat-lebih selalu mereset penandanya,
      // walau responsnya sudah basi (disusul muatan segar) —
      // tanpa ini isLoadingMore bisa terkunci true. Penanda
      // isLoading hanya dimatikan muatan non-senyap terkini.
      if (muatLebihReqRef.current === reqId) {
        muatLebihReqRef.current = null;
        if (mountedRef.current) setIsLoadingMore(false);
      }
      if (muatSegarReqRef.current === reqId) muatSegarReqRef.current = null;
      if (mountedRef.current && listReqRef.current === reqId && !silent) setIsLoading(false);
    }
  };

  // Muat daftar provider operator untuk dropdown filter (sekali).
  useEffect(() => {
    let aktif = true;
    api.providers
      // Butir 8: listAll mengikuti next_cursor — limit 100 lama
      // membuang provider ke-101+ dari filter tanpa tanda.
      .listAll()
      .then((res) => {
        if (aktif) {
          if (res == null) throw new Error('respons provider kosong');
          const items = Array.isArray(res) ? res : res.items;
          setProviders((items || []).map((p) => ({ id: p.id, name: p.name })));
          setProvidersTerpotong(!Array.isArray(res) && !!res.terpotong);
          setProvidersError(null);
        }
      })
      .catch((err: unknown) => {
        // B-454: dropdown tetap tinggal "Semua Provider" (bukan
        // daftar karangan), tetapi kegagalannya kini DITANDAI di
        // filter lewat providersError.
        if (aktif) setProvidersError({ galat: err });
      });
    return () => {
      aktif = false;
    };
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [activeTab, providerFilter, statusFilter, timeRangeFilter]);

  useEffect(() => {
    if (!isLiveFeed) return;
    const interval = setInterval(() => {
      // B-922: gerbang visibilitas (pola CircuitBreakersPanel).
      if (document.visibilityState === 'visible') void loadRequests(undefined, true);
    }, 4000);
    return () => clearInterval(interval);
  }, [isLiveFeed, activeTab, search, providerFilter, statusFilter, timeRangeFilter]);

  const handleInspect = async (req: RequestLog) => {
    const reqId = ++inspectorReqRef.current;
    setSelectedReq(req);
    // Bersihkan state lama agar modal tidak menampilkan payload request sebelumnya.
    setReqEvents([]);
    setReqPayload(null);
    setPayloadTidakTersimpan(false);
    setIsInspectorOpen(true);
    setInspectorError(null);
    setEventsGagal(false);
    setInspectorMemuat(true);
    try {
      const targetId = req.id || req.request_id;
      // allSettled TANPA catch penelan (audit F7): versi lama menangkap
      // kegagalan events/payload menjadi daftar kosong / null, sehingga
      // inspector menampilkan "tidak ada events" untuk request yang
      // datanya GAGAL dimuat — keadaan kosong karangan. Kini kegagalan
      // dilaporkan lewat inspectorError sementara bagian yang berhasil
      // tetap ditampilkan.
      const [eventsRes, payloadRes] = await Promise.allSettled([
        api.requests.events(targetId, req.created_at),
        api.requests.payload(targetId, req.created_at),
      ]);
      if (!mountedRef.current || inspectorReqRef.current !== reqId) return;
      const gagal: Array<{ sumber: string; galat: unknown }> = [];
      if (eventsRes.status === 'fulfilled') {
        setReqEvents(eventsRes.value.events || []);
        setEventsGagal(false);
      } else {
        setReqEvents([]);
        setEventsGagal(true);
        gagal.push({ sumber: 'events', galat: eventsRes.reason });
      }
      if (payloadRes.status === 'fulfilled') {
        setReqPayload(payloadRes.value);
      } else if (payloadRes.reason instanceof ApiError && payloadRes.reason.status === 404) {
        // Endpoint payload menjawab 404 (kode not_found) bila baris payload
        // tidak ada. Sejak B-1250 payload disimpan untuk setiap request
        // yang body-nya dibaca gateway, jadi 404 berarti salah satu dari:
        // request ditolak sebelum body dibaca (kunci tidak sah, batas
        // laju, body tidak sah), atau payloadnya sudah terhapus retensi
        // yang lebih pendek daripada retensi log. Keduanya keadaan sah,
        // bukan gagal dimuat — jangan laporkan sebagai error inspector
        // (B-078). Kegagalan lain (5xx, jaringan) tetap error.
        setReqPayload(null);
        setPayloadTidakTersimpan(true);
      } else {
        setReqPayload(null);
        gagal.push({ sumber: 'payload', galat: payloadRes.reason });
      }
      if (gagal.length > 0) {
        setInspectorError({ rincian: gagal });
      }
    } catch (err: unknown) {
      if (!mountedRef.current || inspectorReqRef.current !== reqId) return;
      setReqEvents([]);
      setReqPayload(null);
      setPayloadTidakTersimpan(false);
      setEventsGagal(true);
      setInspectorError({ galat: err });
    } finally {
      // B-612: hanya permintaan TERKINI yang boleh mematikan penanda
      // muat — respons basi yang pulang belakangan (early return di
      // atas) tidak boleh mematikan "Memuat…" milik klik yang lebih baru.
      if (mountedRef.current && inspectorReqRef.current === reqId) setInspectorMemuat(false);
    }
  };

  const handleResetFilters = () => {
    setActiveTab('all');
    setSearch('');
    setProviderFilter('');
    setStatusFilter('');
    setTimeRangeFilter('');
  };

  // Refaktor UI/UX Des 2026: kendali halaman pindah ke ujung kanan
  // baris perkakas. Segarkan otomatis kini Toggle sungguhan (role=
  // "switch", aria-checked) berlabel TETAP yang terlihat — dulu tombol
  // aria-pressed berbentuk pil status ("Pemantauan Berkala Nonaktif")
  // yang dibaca operator sebagai indikator, bukan sakelar. Keadaan
  // nyala tetap terbaca dari sakelarnya (B-966).
  const kendaliHalaman = (
    <>
      <label className="inline-flex items-center gap-2 min-h-[44px] sm:pointer-fine:min-h-[36px] text-xs text-text-secondary cursor-pointer select-none">
        <Toggle
          checked={isLiveFeed}
          onToggle={() => setIsLiveFeed((v) => !v)}
          ariaLabel={t('permintaan.segarkanOtomatis')}
          title={t('permintaan.segarkanOtomatisJudul')}
        />
        <span aria-hidden="true">{t('permintaan.segarkanOtomatis')}</span>
      </label>
      {/* Di bawah sm tombol tampil ikon saja (nama tetap "Segarkan"
          lewat aria-label/title) agar sakelar berlabel + tombol muat
          sebaris di 320px tanpa meluap. */}
      <Button
        variant="secondary"
        size="sm"
        className="sm:pointer-fine:min-h-[36px] min-w-[44px] sm:min-w-0"
        onClick={() => void loadRequests()}
        isLoading={isLoading}
        aria-label={t('umum.segarkan')}
        title={t('umum.segarkan')}
        icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
      >
        <span className="hidden sm:inline">{t('umum.segarkan')}</span>
      </Button>
    </>
  );

  return (
    <div className="space-y-4">
      <PageHeader description={t('permintaan.deskripsi')} />

      {loadError && (
        <QueryError message={getErrorMessage(loadError.galat)} onRetry={() => void loadRequests()} />
      )}

      {/* B-668: penanda "data terakhir" persisten standar B-650 —
          QueryError di atas tidak menyatakan daftar permintaan di
          bawahnya adalah data terakhir saat muat ulang gagal. */}
      {loadError != null && requests.length > 0 && <PenandaDataTerakhir />}

      {providersTerpotong && <PeringatanDaftarTerpotong sumber={t('dasbor.sumberProvider')} />}

      {/* B-1631 (arahan Arpay): SATU box samar mencakup keseluruhan
          hasil — daftar ponsel + tabel desktop + baris muat-lebih —
          bukan box per permintaan. Refaktor UI/UX Des 2026: baris
          perkakas (filter + kendali halaman) ikut menjadi kepala panel
          yang sama, dipisah garis tipis; dulu ia mengambang di atas
          panel dalam tiga lapis terpisah. */}
      <div className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
        <div className="pb-3 mb-1 border-b border-border/60">
          <RequestFilterBar
            activeTab={activeTab}
            onTabChange={ubahTab}
            search={search}
            onSearchChange={setSearch}
            onSearchSubmit={(kw) => void loadRequests(undefined, false, kw)}
            providerFilter={providerFilter}
            onProviderFilterChange={setProviderFilter}
            providers={providers}
            providersError={providersError ? getErrorMessage(providersError.galat) : null}
            statusFilter={statusFilter}
            onStatusFilterChange={ubahStatusFilter}
            timeRangeFilter={timeRangeFilter}
            onTimeRangeFilterChange={setTimeRangeFilter}
            onResetFilters={handleResetFilters}
            aksiKanan={kendaliHalaman}
          />
        </div>

        {/* B-876: region hasil ber-id — dirujuk aria-controls
            kelompok filter RequestFilterBar (tombol sakelar
            aria-pressed). Halaman inilah pemilik panelnya. */}
        <section id={ID_REGION_HASIL_PERMINTAAN} aria-label={t('permintaan.hasilFilterAria')}>
        {/* B-970: pengumum live sopan JUMLAH hasil filter — section
            hasil sendiri bukan live region (mengumumkan seluruh isi
            tabel akan sangat bising, apalagi saat polling), jadi
            yang diumumkan hanya perubahan hitungannya lewat
            role="status" + aria-live="polite" sr-only. */}
        <span role="status" aria-live="polite" className="sr-only">
          {isLoading
            ? t('permintaan.memuatHasil')
            : tJamak('permintaan.ditampilkanSatu', 'permintaan.ditampilkanLain', requests.length)}
        </span>
        {/* Requests List: Card List on Mobile, Table on Desktop */}
        {isLoading ? (
          <RequestTableSkeleton />
        ) : keadaanMuat({ memuat: isLoading, gagal: loadError != null, jumlah: requests.length }) === 'gagal' ? (
          // B-410: muatan gagal — daftar kosong berarti belum
          // terukur, bukan "tidak ada catatan". QueryError di atas
          // kartu membawa rincian + coba lagi.
          <div className="py-12 px-4 text-center space-y-3">
            <Activity className="w-8 h-8 mx-auto text-text-muted/40" aria-hidden="true" />
            {/* B-865: judul blok keadaan = h3, sejajar judul keadaan Egress. */}
            <h3 className="text-sm font-semibold text-text-primary">
              {t('permintaan.belumDapatDimuat')}
            </h3>
            <p className="text-xs text-text-muted max-w-sm mx-auto">
              {t('permintaan.belumTerukur')}
            </p>
          </div>
        ) : requests.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-3">
            <Activity className="w-8 h-8 mx-auto text-text-muted/40" aria-hidden="true" />
            {/* B-865: judul blok keadaan = h3. */}
            <h3 className="text-sm font-semibold text-text-primary">
              {t('permintaan.tidakAdaCatatan')}
            </h3>
            <p className="text-xs text-text-muted max-w-sm mx-auto">
              {t('permintaan.tidakAdaCocok')}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card List (sm:hidden) — baris berpemisah di dalam
                panel ini, tanpa kotak per kartu. */}
            <div className="sm:hidden -mx-3 divide-y divide-border/60">
              {requests.map((r) => (
                <RequestCardMobile
                  key={r.id || r.request_id}
                  request={r}
                  onInspect={handleInspect}
                />
              ))}
            </div>

            {/* Desktop Table (hidden sm:block) — baris padat ±29px
                (Refaktor UI/UX Des 2026; dulu 63–64px). */}
            <DataTableShell className="hidden sm:block" testId="tabel-permintaan">
                <KepalaTabelPermintaan />
                <tbody className="divide-y divide-border/50">
                  {requests.map((r) => (
                    <RequestTableRow
                      key={r.id || r.request_id}
                      request={r}
                      onInspect={handleInspect}
                    />
                  ))}
                </tbody>
            </DataTableShell>
          </>
        )}
        {/* B-1631: baris muat-lebih adalah bagian hasil — ia ikut
            di dalam box samar section hasil, sejajar pola Log Audit. */}
        {/* UI12: tombol hanya untuk kursor milik kueri semasa dan
            tidak selama halaman pertama berjalan (handler di atas
            menolaknya juga — ini lapis tampilannya). */}
        {nextCursor && nextCursor.identitas === identitasSemasa && !isLoading && (
          <div className="pt-3 border-t border-border/60 flex justify-center">
            <Button
              variant="secondary"
              size="md"
              onClick={() => void loadRequests(nextCursor)}
              disabled={isLoading}
              isLoading={isLoadingMore}
            >
              {t('permintaan.muatLebihBanyak')}
            </Button>
          </div>
        )}
        </section>
      </div>

      {/* Inspektor — Refaktor UI/UX Des 2026: drawer samping lebar
          (detail tinggal di drawer), dibuka dari baris/kartu. */}
      <RequestInspectorDrawer
        isOpen={isInspectorOpen}
        onClose={() => setIsInspectorOpen(false)}
        request={selectedReq}
        events={reqEvents}
        payload={reqPayload}
        payloadTidakTersimpan={payloadTidakTersimpan}
        eventsGagal={eventsGagal}
        memuat={inspectorMemuat}
        error={
          inspectorError
            ? 'mentah' in inspectorError
              ? inspectorError.mentah
              : 'galat' in inspectorError
                ? getErrorMessage(inspectorError.galat)
                : 'rincian' in inspectorError
                ? t('permintaan.sebagianInspectorGagal', {
                    rincian: inspectorError.rincian
                      .map((g) => `${g.sumber}: ${getErrorMessage(g.galat)}`)
                      .join('; '),
                  })
                : t(inspectorError.kunci, inspectorError.nilai)
            : null
        }
        onRetry={() => {
          if (selectedReq) void handleInspect(selectedReq);
        }}
      />
    </div>
  );
};
