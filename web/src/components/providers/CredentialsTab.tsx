import React, { useEffect, useState, useMemo, useRef } from 'react';
import type { Provider, Credential, EgressPool, OAuthSession } from '../../types';
import type { api as apiClient } from '../../api/client';
import { Button } from '../common/Button';
import { FormTambahKredensial } from './FormTambahKredensial';
import { KartuSesiOAuth } from './KartuSesiOAuth';
import { PoolKredensialStandar } from './PoolKredensialStandar';
import {
  Plus,
  KeyRound,
  Sliders,
  Layers,
  RotateCcw,
} from 'lucide-react';
import {
  type KnownProviderPreset,
} from './ProviderIcons';
import { matchPresetForProvider } from './providerMatching';
import { extractAuthTokenFromInput, type PetunjukEkstraksi } from '../../utils/authExtractor';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { pesanGalatMentah } from '../../utils/error';
import { useStatusSalin } from '../../lib/useStatusSalin';
import { usePendingPerId } from '../../lib/usePendingPerId';
import { daftarkanPenjagaKeluarDokumen } from '../../lib/penjagaNavigasi';
import type { FieldProviderTermutasi, KeadaanKuotaSesi, MuatKuotaBerjalan } from './types';

export interface CredentialsTabProps {
  selectedProvider: Provider;
  credentials: Credential[];
  oauthSessions?: OAuthSession[];
  egressPools?: EgressPool[];
  handleToggleKey: (cred: Credential) => void | Promise<void>;
  handleDeleteKey: (cred: Credential) => void | Promise<void>;
  loadProviderDetails: (providerId: string) => Promise<void>;
  // FE-22 (PR-F1, ronde 1 Neon): mutasi kredensial/sesi OAuth di tab
  // ini (buat kunci, toggle sesi, hapus sesi) mengubah hitungan
  // ['providersPoolSummary'] yang dibaca ProviderCard. Induk
  // (Providers.tsx, pemilik queryClient) meneruskan callback ini;
  // opsional agar uji unit tab ini tanpa QueryClientProvider tetap
  // sah. Review 6446646794: dipanggil SEGERA sesudah mutasi API
  // berhasil — invalidasi yang menunggu muat ulang selesai ikut
  // membuang uji konfigurasi baru yang dimulai sesudah muat
  // ulang itu tiba. Review 6447791558: generasi hasil uji
  // diinvalidasi sinkron saat callback dipanggil, lalu refetch
  // invalidasi dan loadProviderDetails berjalan PARALEL
  // (Promise.all) — reload rincian tidak menunggu refetch
  // ringkasan selesai. Galat mutasi yang mungkin mengubah
  // server-side memakai jalur invalidasi + reload yang sama.
  // Review 6445528173: ID provider pemrakarsa ikut diteruskan —
  // penyelesaian mutasi A sesudah operator membuka B wajib
  // menginvalidasi hasil uji A, bukan seleksi saat tiba.
  onMutasiKredensial?: (providerId: string) => void | Promise<void>;
  // Sapuan review 6446646794: ubah strategi kredensial mengubah
  // sidik konfigurasi halaman — dilaporkan segera sesudah API
  // berhasil agar halaman mencatat sidik + menginvalidasi
  // sekali, bukan menunggu muat ulang daftar yang bisa gagal/
  // terlambat (efek sidik sesudahnya tidak menaikkan generasi
  // kedua kali). Review 6447791558: kontraknya ID + hanya field
  // termutasi, digabung halaman ke state terbaru.
  onSidikKonfigurasiBerubah?: (
    providerId: string,
    field: FieldProviderTermutasi,
  ) => void;
  toast: {
    success: (msg: string, title?: string) => void;
    error: (msg: string, title?: string) => void;
    info?: (msg: string) => void;
  };
  confirmModal: (opts: {
    title: string;
    message: string;
    confirmText?: string;
    danger?: boolean;
  }) => Promise<boolean>;
  api: typeof apiClient;
  copyWithFeedback: (text: string, message: string, onCopied?: () => void) => Promise<void> | void;
  // Review 6447791558: ID + hanya field termutasi (bukan
  // snapshot objek lama) — penerima menggabung ke state
  // terbaru lalu memuat ulang daftar.
  onUpdateProvider?: (providerId: string, field: FieldProviderTermutasi) => void;
  // B-414: muatan rincian provider GAGAL — daftar kosong berarti
  // belum terukur, bukan "belum ada kredensial". Pemanggil sudah
  // menampilkan QueryError-nya di drawer; tab hanya wajib berhenti
  // mengklaim kosong.
  gagalMuat?: boolean;
  // B-682 (Fase 34): sumber egressPools sedang gagal dimuat
  // (basi atau belum terukur) — ketiga pemilih jalur egress di
  // tab ini menulis SEKETIKA (credentials.setEgressPool), jadi
  // selama sumber pools gagal ketiganya dinonaktifkan, sejajar
  // gerbang B-488 pada modal buat provider.
  poolsTerkunci?: boolean;
  // B-984: kredensial yang sedang ditoggle (PUT berjalan) —
  // diteruskan induk (Providers) yang memiliki handler-nya;
  // tombol alihkan kredensial itu nonaktif selama pending,
  // mengikuti pola isToggling ProviderCard.
  togglingKeyIds?: ReadonlySet<string>;
  // B-1072 (Putaran #20 K-02): kredensial yang sedang dihapus
  // (konfirmasi/DELETE berjalan) — diteruskan induk (Providers)
  // yang memiliki handler-nya; tombol Hapus kredensial itu
  // nonaktif selama pending, mengikuti pola togglingKeyIds.
  deletingKeyId?: string | null;
  // B-1236 (Putaran #27): laporan keadaan kotor form kunci inline
  // ke induk (Providers) — sejajar onKotorChange SettingsTab
  // (B-1053); drawer yang menaungi tab ini memakai laporan ini
  // untuk penjaga tutup + pindah tabnya, karena tab ini tidak
  // memiliki kendali tutup/pindah sendiri dan pindah tab
  // meng-unmount-nya.
  onKotorChange?: (kotor: boolean) => void;
  // Sapuan CodeRabbit PR #282 (review 6444390123): kuota per sesi
  // milik halaman Providers, diteruskan sebagai props — hasil
  // muat kuota (termasuk yang selesai sesudah tab ini unmount
  // karena pindah tab/provider atau laci ditutup) disampaikan
  // ke sesi pemrakarsa dan pulih saat operator kembali, bukan
  // hilang bersama state lokal tab. Opsional agar uji unit tab
  // ini tanpa induk halaman tetap sah (fallback state lokal).
  kuotaPerSesi?: Record<string, KeadaanKuotaSesi>;
  setKuotaPerSesi?: React.Dispatch<
    React.SetStateAction<Record<string, KeadaanKuotaSesi>>
  >;
  // Review 6446646794: generasi kuota per sesi milik pemilik
  // kuotaPerSesi (halaman), bukan ref lokal instance tab ini —
  // muat kuota yang dimulai instance lama (sebelum unmount)
  // wajib dibuang oleh invalidasi dari instance baru, dan itu
  // hanya terjadi bila keduanya membaca generasi yang sama.
  // Opsional: fallback ref lokal untuk uji unit tanpa induk.
  generasiKuotaRef?: React.RefObject<Map<string, number>>;
  // Review 6451829319: epoch reload rincian per provider milik
  // halaman — reload rincian (termasuk buka ulang laci)
  // menaikkannya, dan muat kuota yang dimulai sebelum reload
  // itu dibuang penyelesaiannya agar galat pra-reload (mis.
  // token lama sebelum refresh di konsol lain) tidak terbit
  // sesudah laci dibuka lagi. Opsional: fallback ref lokal.
  epochReloadKuotaRef?: React.RefObject<Map<string, number>>;
  // Review 6453040817: registri muat kuota berjalan milik
  // halaman (token generasi:epoch + promise selesai) —
  // muat epoch/generasi baru yang dimulai selagi muat lama
  // berjalan menahan fetch-nya sampai muat lama selesai lalu
  // fetch segar, karena dedup backend (cache.klaim) menyajikan
  // hasil fetch lama yang sama ke request baru walau signal
  // frontend-nya terpisah. Opsional: fallback ref lokal.
  kuotaBerjalanRef?: React.RefObject<Map<string, MuatKuotaBerjalan>>;
}

// Review 6458630649: pemilik tulis jalur egress per kredensial
// hidup di registry modul, bukan ref instance tab. Pilihan yang
// diantre selama reload pasca-PUT dicatat instance terpasang;
// bila operator pindah tab lalu kembali (remount) dan menyimpan
// pilihan berbeda sebelum rekonsiliasi lama selesai, antrean
// instance lama tidak boleh mengeluarkan PUT-nya dan menimpa
// pilihan yang lebih baru (server memperbarui per credential ID
// tanpa cek versi). Satu rantai per kredensial lintas remount:
// setiap pilihan dari instance mana pun menaikkan generasi dan
// menimpa pilihanTerakhir, rantai yang berjalan hanya menerbitkan
// PUT untuk generasi terbaru — antrean generasi lama gugur
// sebelum commit, pilihan terbaru yang dilanjutkan.
interface RantaiEgressKredensial {
  generasi: number;
  pilihanTerakhir: string | null;
  berjalan: boolean;
  // Review 6460980223: pendengar penyelesaian dari instance
  // yang menerima pilihan antrean selagi rantai instance lain
  // berjalan — instance penerima menandai pending-nya sendiri
  // (aria-busy selector-nya), dan finally rantai pemilik
  // memanggil pendengar ini agar tanda itu lepas tepat saat
  // rantai terakhir selesai, bukan menempel selamanya.
  pendengarSelesai: Set<() => void>;
}
const rantaiEgressPerKredensial = new Map<string, RantaiEgressKredensial>();

// Review 6460980223: pilihan yang diterima operator tidak
// boleh hanya hidup di registry modul tanpa jejak — muat
// ulang/tutup tab sebelum rekonsiliasi melepas antrean
// menghilangkan pilihan yang belum terkirim tanpa pernah
// mencapai server. Selama sekurang-kurangnya satu rantai
// hidup di registry (PUT terbang, antrean menunggu
// rekonsiliasi, atau verifikasi assignment berjalan —
// semuanya belum terkonfirmasi server), keluar dokumen
// ditahan penjaga beforeunload; navigasi internal SPA tidak
// ditahan karena rantai modul tetap berjalan sesudah tab
// unmount. Penjaga dipasang/dilepas mengikuti isi registry,
// bukan umur instance mana pun.
let lepasPenjagaEgress: (() => void) | null = null;
const segarkanPenjagaEgress = () => {
  if (rantaiEgressPerKredensial.size > 0 && lepasPenjagaEgress === null) {
    lepasPenjagaEgress = daftarkanPenjagaKeluarDokumen(
      () => rantaiEgressPerKredensial.size > 0,
    );
  } else if (
    rantaiEgressPerKredensial.size === 0 &&
    lepasPenjagaEgress !== null
  ) {
    lepasPenjagaEgress();
    lepasPenjagaEgress = null;
  }
};

export const CredentialsTab: React.FC<CredentialsTabProps> = ({
  selectedProvider,
  credentials,
  oauthSessions = [],
  egressPools = [],
  handleToggleKey,
  handleDeleteKey,
  loadProviderDetails,
  onMutasiKredensial,
  onSidikKonfigurasiBerubah,
  toast,
  confirmModal,
  api,
  copyWithFeedback,
  onUpdateProvider,
  gagalMuat = false,
  poolsTerkunci = false,
  // B-984: kredensial yang sedang ditoggle oleh induk (Providers)
  // — tombol alihkan kredensial itu nonaktif selama PUT berjalan.
  togglingKeyIds = new Set<string>(),
  // B-1072 (Putaran #20 K-02): kredensial yang sedang dihapus
  // oleh induk (Providers) — tombol Hapus kredensial itu
  // nonaktif selama DELETE berjalan.
  deletingKeyId = null,
  // B-1236: pelapor keadaan kotor form kunci inline ke induk.
  onKotorChange,
  kuotaPerSesi: kuotaPerSesiProp,
  setKuotaPerSesi: setKuotaPerSesiProp,
  generasiKuotaRef: generasiKuotaRefProp,
  epochReloadKuotaRef: epochReloadKuotaRefProp,
  kuotaBerjalanRef: kuotaBerjalanRefProp,
}) => {
  const { t } = useBahasa();
  const [isAddingKeyInline, setIsAddingKeyInline] = useState(false);
  const [inlineAuthTab, setInlineAuthTab] = useState<'apikey' | 'authlogin'>('apikey');
  const [newKeyForm, setNewKeyForm] = useState({ api_key: '' });
  // PR-I3 (temuan Blacksmith #2): label bawaan belum-tersentuh
  // adalah deskriptor kunci (null-state edit) — ganti bahasa saat
  // form terbuka mengubah label bawaan tampil & tersimpan; edit
  // manual dipertahankan apa adanya.
  const [labelEdit, setLabelEdit] = useState<string | null>(null);
  const [labelBawaan, setLabelBawaan] = useState<{ kunci: KunciBahasa; nomor?: number }>({
    kunci: 'penyedia.namaBawaanKunciUtama',
  });
  const labelBawaanTeks = t(labelBawaan.kunci, { nomor: labelBawaan.nomor ?? '' });
  const labelTampil = labelEdit ?? labelBawaanTeks;
  const [authFallbackInput, setAuthFallbackInput] = useState('');
  const [authExtractedToken, setAuthExtractedToken] = useState('');
  const [authExtractionHint, setAuthExtractionHint] = useState<PetunjukEkstraksi | null>(null);
  const [inlineEgressPoolId, setInlineEgressPoolId] = useState<string>('');
  const [showNewKeySecret, setShowNewKeySecret] = useState(false);
  // B-946: galat secret/token wajib tampil inline terasosiasi ke
  // field-nya (GalatField pola B-812); toast dipertahankan (B-926).
  const [galatSecret, setGalatSecret] = useState(false);
  const [isSavingKey, setIsSavingKey] = useState(false);
  const [copiedTokenId, tandaiTersalinToken] = useStatusSalin<string | null>(null);
  const [isUpdatingStrategy, setIsUpdatingStrategy] = useState(false);
  // CodeRabbit PR #282: refresh OAuth pending per ID sesi.
  const refreshingOAuth = usePendingPerId();
  // B-1045 (Putaran #19 K-04) + CodeRabbit PR #282: pending PUT
  // jalur egress per target (kredensial/sesi), dilacak per ID —
  // aria-busy target A tidak hilang saat rantai target B mulai.
  // Penjaga balapan rantainya ref di bawah.
  const egressPending = usePendingPerId();
  // B-1045: rantai serial per target — PUT yang sedang berjalan per
  // credId + pilihan TERAKHIR yang diminta operator untuk target
  // itu. Penggantian cepat tidak menerbitkan PUT balapan: pilihan
  // terakhir dikirim sesudah PUT berjalan selesai, sehingga yang
  // menang di server selalu pilihan terakhir operator (bukan
  // respons yang kebetulan tiba belakangan). Review 6458630649:
  // rantai itu kini registry modul rantaiEgressPerKredensial di
  // atas (satu pemilik tulis lintas remount), bukan ref instance.
  // B-1051 (K-10): ref sinkron penjaga lapis 1 untuk strategi —
  // state pending saja tidak menahan klik kedua yang tiba sebelum
  // render ulang menonaktifkan tombolnya.
  const strategiBerjalanRef = useRef(false);
  // (refresh OAuth kini dijaga ref Set di dalam refreshingOAuth.)
  // Review 6452445830: guard muat kuota terikat token
  // generasi:epoch muat pemiliknya, bukan sekadar ID sesi —
  // epoch reload/generasi invalidasi yang membersihkan bendera
  // memuat tampil mengaktifkan lagi tombolnya, jadi klik
  // berikutnya wajib benar-benar memuat (bukan no-op oleh guard
  // muat lama), dan finally muat lama tidak boleh menghapus
  // guard muat penggantinya. Review 6453040817: registri ini
  // milik halaman bila diteruskan (fallback lokal di bawah,
  // sesudah kuotaPerSesi/generasi/epoch) dan entri-nya membawa
  // promise selesai muat pemiliknya untuk penahanan fetch
  // epoch baru (lihat handleMuatKuota).
  // B-984 + CodeRabbit PR #282: sesi OAuth yang sedang dialihkan
  // (PUT berjalan) dilacak per ID — tombol Siaga/Aktifkan sesi itu
  // nonaktif selama pending, toggle sesi lain tidak
  // mengaktifkannya lagi.
  const togglingSession = usePendingPerId();
  // B-1072 (Putaran #20 K-02): sesi OAuth yang sedang dihapus —
  // pola B-1050: ref sinkron menahan klik kedua bahkan sebelum
  // render ulang; state-nya menonaktifkan tombol Hapus sesi.
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const deletingSessionIdRef = useRef<string | null>(null);
  // B-967: detak waktu kini agar lencana kedaluwarsa sesi/token OAuth
  // dinilai ulang dalam sesi panjang (tab ini tidak memolling data).
  // Interval 60 dtk mengikuti APIKeyCard (B-925) — permukaan lencana
  // kedaluwarsa yang sama: teks kedaluwarsa beresolusi menit dengan
  // ambang "segera" 15 menit, jadi detak semenit menjamin status
  // berbalik paling lambat ±1 menit sesudah batas dilewati.
  const [sekarang, setSekarang] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setSekarang(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  // Kuota per sesi OAuth: diambil SESUAI PERMINTAAN per sesi (klik tombol
  // Kuota), tidak pernah otomatis untuk semua sesi saat tab dibuka —
  // sesuai desain backend dan agar upstream tidak dibebani.
  // Sapuan review 6444390123: state-nya milik halaman (props di
  // atas) agar awet lintas unmount tab ini; state lokal di sini
  // hanya fallback uji unit tanpa induk halaman. Setter halaman
  // tetap sah dipanggil dari closure tab yang sudah unmount —
  // penyelesaian muat kuota mendarat di sesi pemrakarsanya.
  const [kuotaPerSesiLokal, setKuotaPerSesiLokal] = useState<
    Record<string, KeadaanKuotaSesi>
  >({});
  const kuotaPerSesi = kuotaPerSesiProp ?? kuotaPerSesiLokal;
  const setKuotaPerSesi = setKuotaPerSesiProp ?? setKuotaPerSesiLokal;
  // Sapuan review 6445528173: panel kuota awet di halaman tidak
  // boleh basi melewati mutasi sesinya sendiri — refresh token
  // (panel galat token lama), hapus sesi, dan ganti jalur egress
  // kredensial sesi (panel galat jalur lama) menginvalidasi
  // entri + menaikkan generasi sesi agar muat kuota yang sedang
  // berjalan tidak menghidupkan panel lama sesudahnya. Toggle
  // sesi TIDAK menginvalidasi: kuota adalah data akun berlabel
  // waktu ambil (diambil_pada di panel), bukan klaim sesi aktif.
  const generasiKuotaRefLokal = useRef<Map<string, number>>(new Map());
  const generasiKuotaRef = generasiKuotaRefProp ?? generasiKuotaRefLokal;
  const epochReloadKuotaRefLokal = useRef<Map<string, number>>(new Map());
  const epochReloadKuotaRef =
    epochReloadKuotaRefProp ?? epochReloadKuotaRefLokal;
  const kuotaBerjalanRefLokal = useRef<Map<string, MuatKuotaBerjalan>>(
    new Map(),
  );
  const kuotaBerjalanRef = kuotaBerjalanRefProp ?? kuotaBerjalanRefLokal;
  const invalidasiKuotaSesi = (sessionId: string) => {
    generasiKuotaRef.current.set(
      sessionId,
      (generasiKuotaRef.current.get(sessionId) ?? 0) + 1,
    );
    setKuotaPerSesi((prev) => {
      if (!(sessionId in prev)) return prev;
      const berikut = { ...prev };
      delete berikut[sessionId];
      return berikut;
    });
  };
  // Review 6447791558: invalidasi global dimulai segera
  // (generasi hasil uji naik sinkron di dalam callback) dan
  // reload rincian berjalan paralel dengannya — bukan sesudah
  // refetch invalidasi selesai.
  const invalidasiDanMuatUlang = async (provId: string) => {
    await Promise.all([
      onMutasiKredensial?.(provId),
      loadProviderDetails(provId),
    ]);
  };
  // B-1236 (perbaikan presisi): potret keadaan form tepat saat
  // dibuka — {api_key, authFallbackInput, inlineEgressPoolId}
  // (B-1244: pool egress inline ikut payload simpan, jadi wajib
  // ikut dinilai). Kekotoran label dinilai dari null-state edit
  // (PR-I3 #2): label bawaan TIDAK selalu label utama (provider
  // berkredensial 'Akun Cadangan #N', Antigravity 'Token Sesi
  // Antigravity'), dan label belum-tersentuh tidak pernah kotor
  // walau bahasanya berganti di tengah form terbuka.
  const potretFormAwalRef = useRef<{
    api_key: string;
    authFallbackInput: string;
    inlineEgressPoolId: string;
  } | null>(null);
  const formInlineTerbukaRef = useRef(false);
  useEffect(() => {
    if (isAddingKeyInline && !formInlineTerbukaRef.current) {
      // Transisi buka (false → true): tombol pembuka memasang
      // label awal dan isAddingKeyInline dalam satu batch render,
      // jadi pada efek sesudah render ini label awal final sudah
      // terpasang dan aman ditangkap sebagai potret. Efek lanjutan
      // selama form terbuka TIDAK menangkap ulang (penjaga ref
      // terbuka), agar ketikan pengguna tidak menjadi potret baru.
      potretFormAwalRef.current = {
        api_key: newKeyForm.api_key,
        authFallbackInput,
        inlineEgressPoolId,
      };
    }
    formInlineTerbukaRef.current = isAddingKeyInline;
    if (!isAddingKeyInline) potretFormAwalRef.current = null;
  }, [isAddingKeyInline, newKeyForm.api_key, authFallbackInput, inlineEgressPoolId]);

  // Form kotor hanya selama terbuka dan keadaannya menyimpang
  // dari potret saat dibuka; sebelum potret tertangkap (render
  // pembuka itu sendiri) form dinilai bersih. Membatalkan/
  // menyimpan tetap lewat resetInlineForm seperti sebelumnya —
  // perilaku reset itu tidak diubah.
  const potretFormAwal = potretFormAwalRef.current;
  const formKotor =
    isAddingKeyInline &&
    potretFormAwal !== null &&
    ((labelEdit !== null && labelEdit !== labelBawaanTeks) ||
      newKeyForm.api_key !== potretFormAwal.api_key ||
      authFallbackInput !== potretFormAwal.authFallbackInput ||
      inlineEgressPoolId !== potretFormAwal.inlineEgressPoolId);
  useEffect(() => {
    onKotorChange?.(formKotor);
  }, [formKotor, onKotorChange]);


  const matchedPreset = useMemo<KnownProviderPreset | null>(() => {
    return matchPresetForProvider(selectedProvider);
  }, [selectedProvider]);

  const isAntigravity =
    matchedPreset?.id === 'antigravity' ||
    (selectedProvider?.name || '').toLowerCase().includes('antigravity') ||
    (selectedProvider?.display_name || '').toLowerCase().includes('antigravity') ||
    (oauthSessions && oauthSessions.length > 0);
  const isCustomProvider = !matchedPreset;

  const directCredentials = useMemo(
    () => (credentials || []).filter(
      (c: Credential) => !c.label.startsWith('oauth:') && !(oauthSessions || []).some((s: OAuthSession) => s.credential_id === c.id)
    ),
    [credentials, oauthSessions]
  );

  // B-1293: nomor "Cadangan #N" mengikuti urutan failover Active()
  // untuk strategi 'priority' — priority asc, auth_failures asc,
  // created_at asc — BUKAN posisi pada daftar tampil. Backend
  // mengirim daftar terbaru-dulu (created_at desc), jadi penomoran
  // dari posisi daftar terbalik dari urutan failover sebenarnya:
  // cadangan yang paling dulu diambil alih justru bernomor besar.
  // Kredensial is_primary tidak dinomori (berlabel "Utama").
  const peringkatCadangan = useMemo(() => {
    const urut = [...(credentials || [])].sort((a, b) =>
      (a.priority ?? 0) - (b.priority ?? 0) ||
      (a.auth_failures ?? 0) - (b.auth_failures ?? 0) ||
      a.created_at.localeCompare(b.created_at));
    const peta = new Map<string, number>();
    let n = 0;
    for (const c of urut) {
      if (c.is_primary) continue;
      n += 1;
      peta.set(c.id, n);
    }
    return peta;
  }, [credentials]);

  const handleInlineFallbackChange = (val: string) => {
    // Sapuan feedback review 6445528173: galat secret kosong
    // tidak menempel sesudah operator mulai mengisi.
    if (galatSecret) setGalatSecret(false);
    setAuthFallbackInput(val);
    const res = extractAuthTokenFromInput(val);
    setAuthExtractedToken(res.token);
    setAuthExtractionHint(res.petunjuk ?? null);
    // B-1727 (ronde 1 Neon): api_key SELALU diselaraskan dengan token
    // hasil ekstraksi — termasuk saat textarea dikosongkan (res.token
    // ''). Tanpa ini, token lama tetap tersimpan di newKeyForm.api_key
    // dan bisa tersubmit dari textarea kosong.
    setNewKeyForm((prev) => ({ ...prev, api_key: res.token }));
  };

  const resetInlineForm = () => {
    setGalatSecret(false);
    // B-1915: visibilitas kunci ikut direset — tanpa ini, sesudah
    // Tampilkan lalu Batal, pembukaan berikutnya mengetik kunci
    // sebagai teks terbuka.
    setShowNewKeySecret(false);
    setIsAddingKeyInline(false);
    setInlineAuthTab(isAntigravity ? 'authlogin' : 'apikey');
    setAuthFallbackInput('');
    setAuthExtractedToken('');
    setAuthExtractionHint(null);
    setInlineEgressPoolId('');
    setLabelEdit(null);
    setLabelBawaan(
      isAntigravity
        ? { kunci: 'penyedia.tokenSesiAntigravity' }
        : directCredentials.length === 0
          ? { kunci: 'penyedia.namaBawaanKunciUtama' }
          : { kunci: 'penyedia.akunCadanganNomor', nomor: directCredentials.length + 1 },
    );
    setNewKeyForm({
      api_key: '',
    });
  };

  // B-1727 (ronde 1 Neon): pembuka form inline TUNGGAL — tombol header
  // dan CTA keadaan kosong wajib menjalankan inisialisasi yang sama
  // (tab + label awal + api_key kosong + token tempel bersih). CTA lama
  // hanya memanggil setIsAddingKeyInline(true), sehingga tab/label basi
  // dari interaksi sebelumnya ikut terbuka (untuk Antigravity: tab
  // 'apikey' padahal seharusnya 'authlogin', dan token lama bisa
  // tersubmit lewat cabang 'apikey' handleCreateKey).
  const bukaFormTambahInline = () => {
    resetInlineForm();
    setIsAddingKeyInline(true);
  };

  const handleUpdateAccountEgress = async (credId: string, poolId: string | null) => {
    // B-682: pertahanan lapis kedua di belakang Select yang
    // nonaktif — tidak ada tulis jalur egress di atas daftar
    // pool yang gagal dimuat.
    if (poolsTerkunci) return;
    if (!selectedProvider) return;
    const provId = selectedProvider.id;
    // B-1045: catat pilihan terakhir untuk target ini. Bila rantai
    // PUT target ini sudah berjalan, pilihan ini TIDAK diterbitkan
    // sebagai PUT balapan — rantai yang berjalan mengambilnya
    // sesudah PUT-nya selesai (pilihan terakhir yang menang).
    // Review 6458630649: catatan itu di registry modul per
    // kredensial — pilihan dari instance hasil remount menaikkan
    // generasi rantai yang sama, sehingga antrean instance lama
    // gugur dan tidak menimpa pilihan yang lebih baru.
    let rantai = rantaiEgressPerKredensial.get(credId);
    if (!rantai) {
      rantai = {
        generasi: 0,
        pilihanTerakhir: poolId,
        berjalan: false,
        pendengarSelesai: new Set(),
      };
      rantaiEgressPerKredensial.set(credId, rantai);
      segarkanPenjagaEgress();
    }
    rantai.generasi += 1;
    rantai.pilihanTerakhir = poolId;
    if (rantai.berjalan) {
      // Review 6460980223: pilihan antrean ini diterima
      // instance INI (termasuk hasil remount selagi
      // rekonsiliasi ringkasan pool sebelumnya pending) —
      // pending wajib terlihat di instance penerima ini juga,
      // bukan hanya instance pemilik rantai yang mungkin
      // sudah unmount. Finally rantai pemilik melepas tanda
      // ini lewat pendengarSelesai; penjaga beforeunload
      // registry (segarkanPenjagaEgress) mencegah pilihan
      // antrean ini hilang senyap oleh muat ulang/tutup tab
      // sebelum PUT-nya terkirim.
      egressPending.mulai(credId);
      rantai.pendengarSelesai.add(() => egressPending.selesai(credId));
      return;
    }
    rantai.berjalan = true;
    egressPending.mulai(credId);
    let galatTerakhir: unknown = null;
    try {
      let target = poolId;
      let generasiTarget = rantai.generasi;
      // Review 6459848875: pilihan yang lebih baru bernilai SAMA
      // dengan target yang sedang/sudah dikirim tidak boleh
      // dilebur hanya berdasar perbandingan target — PUT pertama
      // bisa tidak commit, atau tulis sah bersamaan memindahkan
      // kredensial ke pool lain sebelum reload rincian
      // membacanya, sehingga keadaan server hasil rekonsiliasi
      // tidak memenuhi pilihan terbaru itu. Koalesensi target-sama
      // wajib diverifikasi terhadap assignment server terbaca
      // sesudah reload (di bawah); bendera ini mencatat adanya
      // generasi lebih baru yang dilebur di putaran PUT agar
      // pemeriksaan sesudah reload tetap berjalan walau
      // generasiTarget sudah dimajukan menyamainya.
      let perluVerifikasiServer = false;
      for (;;) {
        perluVerifikasiServer = false;
        for (;;) {
          // PUT antrean hanya untuk generasi terbaru kredensial
          // ini: pilihan yang lebih baru (instance mana pun)
          // menggantikan target sebelum commit, bukan sesudahnya.
          if (rantai.generasi !== generasiTarget) {
            target = rantai.pilihanTerakhir;
            generasiTarget = rantai.generasi;
          }
          try {
            await api.credentials.setEgressPool(provId, credId, target);
            galatTerakhir = null;
          } catch (err: unknown) {
            galatTerakhir = err;
          }
          if (rantai.generasi === generasiTarget) break;
          if (rantai.pilihanTerakhir === target) {
            // Pilihan terbaru sama dengan target terkirim:
            // jangan putuskan lebur di sini — assignment server
            // sesudah reload yang menentukan (review 6459848875).
            perluVerifikasiServer = true;
            generasiTarget = rantai.generasi;
            break;
          }
          target = rantai.pilihanTerakhir;
          generasiTarget = rantai.generasi;
        }
        // Jalur kredensial berubah — atau, pada galat, mungkin
        // berubah: PUT rantai sebelumnya bisa sudah sukses dan
        // PUT gagal bisa terapan tanpa respons (sapuan review
        // 6447791558). Hasil uji jalur lama + panel kuota sesi
        // pemilik kredensial ini basi pada kedua keadaan.
        const sesiPemilik = oauthSessions.find(
          (s) => s.credential_id === credId,
        );
        if (sesiPemilik) invalidasiKuotaSesi(sesiPemilik.id);
        await invalidasiDanMuatUlang(provId);
        // Review 6457592944: Select pool tetap aktif selama reload
        // ini — pilihan yang dicatat operator selagi reload
        // berjalan masuk registry rantai lalu handler-nya keluar
        // karena rantai ini masih berjalan. Pilihan itu TIDAK
        // boleh dibuang finally di bawah (select kembali ke nilai
        // server tanpa PUT/toast): sesudah reload selesai periksa
        // generasi/pilihan terakhir, dan bila generasi lebih baru
        // dengan pilihan beda dari target terkirim lanjutkan
        // rantai PUT+reload sebelum registry/pending dibersihkan.
        // Hanya penyelesaian rantai terakhir yang mengumumkan
        // hasil — penyelesaian PUT usang tidak menimpa keadaan
        // pilihan terakhir. Review 6458630649: pemeriksaan yang
        // sama menutup pilihan instance hasil remount — generasi
        // barunya menggantikan antrean lama di registry yang sama.
        if (rantai.pilihanTerakhir !== target) {
          target = rantai.pilihanTerakhir;
          generasiTarget = rantai.generasi;
          continue;
        }
        if (rantai.generasi === generasiTarget && !perluVerifikasiServer) {
          break;
        }
        // Review 6459848875: pilihan terbaru bernilai sama dengan
        // target sebelumnya (mis. operator memilih pool X lagi
        // dari tab hasil remount selagi kredensial menampilkan
        // pool Y karena PUT pertama ke X tidak commit atau tulis
        // bersamaan memindahkannya ke Y, dan rekonsiliasi
        // ringkasan masih pending). Melebur hanya berdasar
        // kesamaan target membuang pilihan itu dan melaporkan
        // hasil percobaan sebelumnya — Y bisa tetap aktif walau
        // notifikasi sukses. Lebur hanya bila assignment server
        // terbaca sesudah reload benar-benar memenuhi pilihan
        // terbaru; bila tidak (atau tidak terbaca), bawa pilihan
        // terbaru lewat PUT + reload berikutnya. Assignment yang
        // terbukti memenuhi pilihan juga membersihkan galat
        // percobaan sebelumnya (PUT terapan tanpa respons) agar
        // toast jujur terhadap hasil akhir.
        // Review 6460980223: generasi diambil SEBELUM GET
        // verifikasi dan dibandingkan lagi sesudahnya.
        // Membandingkan nilai saja tidak cukup: operator yang
        // memilih X lagi selagi GET berjalan menaikkan
        // generasi tetapi nilainya tetap X, dan GET yang tiba
        // belakangan bisa membawa X dari snapshot sebelum
        // konsol lain menulis Y — melebur atas snapshot itu
        // mengakhiri rantai dengan toast sukses padahal server
        // tetap Y. Generasi berubah berarti pilihan terbaru
        // belum terverifikasi snapshot ini: lanjutkan PUT +
        // reload, jangan lebur.
        const generasiSebelumVerifikasi = rantai.generasi;
        let assignmentServer: string | null | undefined;
        try {
          const daftar = await api.credentials.list(provId);
          const kredensial = daftar.items?.find((k) => k.id === credId);
          assignmentServer = kredensial
            ? (kredensial.egress_pool_id ?? null)
            : undefined;
        } catch {
          assignmentServer = undefined;
        }
        if (
          rantai.generasi !== generasiSebelumVerifikasi ||
          rantai.pilihanTerakhir !== target
        ) {
          // Pilihan bergerak lagi selagi verifikasi berjalan
          // (termasuk memilih nilai yang sama lagi) — pilihan
          // terbaru itu yang dilanjutkan lewat PUT + reload,
          // bukan hasil verifikasi atas snapshot lama.
          target = rantai.pilihanTerakhir;
          generasiTarget = rantai.generasi;
          continue;
        }
        if (assignmentServer === rantai.pilihanTerakhir) {
          galatTerakhir = null;
          break;
        }
        target = rantai.pilihanTerakhir;
        generasiTarget = rantai.generasi;
      }
      if (galatTerakhir) {
        const errMsg = pesanGalatMentah(galatTerakhir);
        toast.error(t('penyedia.gagalUbahJalurKeluar', { pesan: errMsg }));
      } else {
        toast.success(t('penyedia.jalurKeluarDiperbaruiPesan'), t('penyedia.jalurKeluarDiperbarui'));
      }
    } finally {
      rantai.berjalan = false;
      if (rantaiEgressPerKredensial.get(credId) === rantai) {
        rantaiEgressPerKredensial.delete(credId);
      }
      // Review 6460980223: rantai terakhir selesai — penjaga
      // keluar-dokumen dilepas bila registry kosong, dan
      // tanda pending instance penerima antrean dilepas
      // bersama tanda pemilik rantai ini.
      segarkanPenjagaEgress();
      for (const pendengar of rantai.pendengarSelesai) pendengar();
      rantai.pendengarSelesai.clear();
      egressPending.selesai(credId);
    }
  };

  const handleStrategyChange = async (newStrategy: 'round_robin' | 'priority') => {
    if (!selectedProvider) return;
    // B-1051 (K-10): lapis 1 di belakang tombol strategi yang
    // nonaktif selama pembaruan (pola B-1027) — ref sinkron agar
    // klik kedua sebelum render ulang pun tertahan.
    if (strategiBerjalanRef.current) return;
    strategiBerjalanRef.current = true;
    setIsUpdatingStrategy(true);
    const provId = selectedProvider.id;
    try {
      await api.providers.setCredentialStrategy(provId, newStrategy);
      // Sapuan review 6446646794: sidik strategi baru dicatat +
      // hasil uji strategi lama diinvalidasi seketika (lihat
      // onSidikKonfigurasiBerubah), sebelum muat ulang apa pun.
      onSidikKonfigurasiBerubah?.(provId, {
        credential_strategy: newStrategy,
      });
      toast.success(t('penyedia.strategiDiubahPesan', { strategi: newStrategy === 'round_robin' ? t('penyedia.roundRobinBebanSeimbang') : t('penyedia.priorityFailoverUtamaCadangan') }), t('penyedia.strategiDiubah'));
      onUpdateProvider?.(provId, { credential_strategy: newStrategy });
    } catch (err: unknown) {
      const errMsg = pesanGalatMentah(err);
      toast.error(t('penyedia.gagalPerbaruiStrategi', { pesan: errMsg }));
      // Sapuan review 6447791558: PUT gagal bisa terapan di
      // server — invalidasi hasil uji strategi lama + muat
      // ulang daftar membaca strategi sebenarnya (efek sidik
      // mencatatnya bila memang berubah).
      await onMutasiKredensial?.(provId);
      onUpdateProvider?.(provId, {});
    } finally {
      strategiBerjalanRef.current = false;
      setIsUpdatingStrategy(false);
    }
  };

  const handleRefreshOAuthSession = async (sessionId: string) => {
    if (!selectedProvider) return;
    // B-1051 (K-10) + CodeRabbit PR #282: lapis 1 per sesi di
    // belakang tombol segarkan yang nonaktif selama refresh
    // (pola B-1027, ref Set sinkron per ID).
    if (!refreshingOAuth.mulai(sessionId)) return;
    const provId = selectedProvider.id;
    try {
      await api.providers.refreshOAuth(provId, sessionId);
      // Token baru: hasil uji + panel kuota token lama basi.
      invalidasiKuotaSesi(sessionId);
      toast.success(t('penyedia.tokenDiperbaruiPesan'), t('penyedia.tokenDiperbarui'));
      await invalidasiDanMuatUlang(provId);
    } catch (err: unknown) {
      const errMsg = pesanGalatMentah(err);
      toast.error(t('penyedia.gagalSegarkanToken', { pesan: errMsg }));
      // Review 6447791558: refresh yang gagal bisa menonaktifkan
      // sesi di server-side — riwayat uji sukses lama dan panel
      // kuota tidak boleh tampil sebagai keadaan kini. Galatnya
      // tidak bisa dibedakan dari yang tidak mengubah apa pun,
      // jadi invalidasi aman + reload rincian membaca status
      // sesi sebenarnya.
      invalidasiKuotaSesi(sessionId);
      await invalidasiDanMuatUlang(provId);
    } finally {
      refreshingOAuth.selesai(sessionId);
    }
  };

  const handleMuatKuota = async (sessionId: string, refresh: boolean) => {
    if (!selectedProvider) return;
    // B-1051 (keluarga K-10, temuan enumerasi kode): tombol Kuota/
    // Segarkan kuota hanya berpenjaga lapis 2 (disabled saat
    // memuat) — lapis 1 per sesi ditambahkan dengan pola yang sama.
    const provId = selectedProvider.id;
    const generasiKuota = generasiKuotaRef.current.get(sessionId) ?? 0;
    // Review 6451829319: epoch reload rincian provider saat muat
    // dimulai — reload rincian berikutnya (buka ulang laci,
    // coba lagi, sesudah mutasi) menaikkannya dan penyelesaian
    // muat ini dibuang: keadaan sesi sudah diamati ulang
    // sesudah muat ini dimulai, jadi galatnya (mis. token lama
    // sebelum refresh konsol lain) bukan keadaan kini. Bendera
    // memuat entri ini dilepas halaman saat reload itu.
    const epochReloadKuota = epochReloadKuotaRef.current.get(provId) ?? 0;
    const muatKuotaUsang = () =>
      (generasiKuotaRef.current.get(sessionId) ?? 0) !== generasiKuota ||
      (epochReloadKuotaRef.current.get(provId) ?? 0) !== epochReloadKuota;
    // Review 6452445830: guard terikat token generasi:epoch
    // (lihat kuotaBerjalanRef). Muat berjalan pada token yang
    // sama menahan klik kedua; token berbeda berarti epoch/
    // generasi sudah bergerak dan bendera memuat tampil sudah
    // dibersihkan halaman/invalidasi — klik ini muat pengganti
    // yang sah, bukan no-op.
    // Review 6453040817: muat pengganti itu TIDAK langsung
    // fetch selagi muat lama berjalan. Signal identitas per
    // muat hanya memisahkan dedup klien; dedup backend
    // (cache.klaim) tetap menunggu fetch lama dan menyajikan
    // hasil pra-reload yang sama ke request epoch baru, dan
    // cek epoch muat baru meloloskannya sebagai keadaan kini.
    // Cara jujur terkecil tanpa ubah backend: tahan fetch
    // sampai muat lama benar-benar selesai, nilai ulang
    // keusangan sesudah penahanan (epoch/generasi yang bergerak
    // lagi selagi menahan membatalkan fetch ini tanpa biaya
    // upstream), lalu fetch dengan pilihan refresh pemanggil
    // apa adanya (review 6456531246). Retry cache-eligible
    // (tombol Kuota tanpa data, refresh=false) tidak dipaksa
    // refresh=true hanya karena sempat menahan fetch:
    // pemaksaan itu melewati cache backend yang masih valid
    // dan galat upstream-nya menghilangkan data yang cache
    // itu bisa sajikan. Verifikasi segar adalah pilihan
    // eksplisit operator (tombol Segarkan sesudah data tampil,
    // refresh=true) — hanya pilihan itu yang mengganti slot
    // cache; hasil lama yang dibuang cek epoch/generasi di
    // klien tidak dengan sendirinya mengganti slot itu.
    // Registri berjalan milik halaman membuat penahanan ini
    // tetap berlaku sesudah tab unmount/remount; fallback lokal
    // uji unit tanpa induk: bendera memuat halaman tanpa entri
    // registri tetap menahan muat kedua.
    const tokenKuota = `${generasiKuota}:${epochReloadKuota}`;
    const berjalan = kuotaBerjalanRef.current.get(sessionId);
    if (berjalan?.token === tokenKuota) return;
    if (kuotaPerSesi[sessionId]?.memuat && berjalan === undefined) return;
    let tandaiSelesai!: () => void;
    const selesai = new Promise<void>((resolve) => {
      tandaiSelesai = resolve;
    });
    const entriBerjalan: MuatKuotaBerjalan = { token: tokenKuota, selesai };
    kuotaBerjalanRef.current.set(sessionId, entriBerjalan);
    setKuotaPerSesi((prev) => ({
      ...prev,
      // providerId pemilik dicatat agar reload rincian provider
      // ini saja yang membersihkan galat entri ini (halaman).
      [sessionId]: {
        ...prev[sessionId],
        memuat: true,
        galat: undefined,
        percobaanGagal: undefined,
        providerId: provId,
      },
    }));
    try {
      if (berjalan) {
        await berjalan.selesai;
        // Epoch/generasi bergerak lagi selagi menahan: muat ini
        // sudah usang sebelum fetch-nya terbit — jangan fetch,
        // jangan sentuh state (pembersih epoch/invalidasi dan
        // muat pengganti berikutnya pemilik bendera memuat).
        if (muatKuotaUsang()) return;
      }
      // Review 6452445830: signal identitas per muat memisahkan
      // request jaringan antar-epoch/generasi — GET identik
      // tanpa signal berbagi promise dedup klien, sehingga muat
      // epoch baru bisa meminjam penyelesaian (termasuk galat)
      // muat pra-reload. Signal tidak pernah diabort: cek
      // generasi+epoch di bawah tetap menilai sukses/gagalnya.
      // Pilihan refresh pemanggil diteruskan apa adanya walau
      // muat ini sempat menahan fetch (review 6456531246 di
      // atas) — penahanan memisahkan dedup backend, bukan
      // menaikkan retry cache-eligible menjadi verifikasi
      // segar paksa.
      const data = await api.providers.oauthSessionQuota(
        provId,
        sessionId,
        refresh,
        new AbortController().signal,
      );
      // Sesi di-refresh/dihapus/diganti jalurnya selagi muat
      // berjalan, atau rincian provider dimuat ulang
      // sesudahnya: hasil ini milik keadaan lama, jangan
      // hidupkan panelnya lagi.
      if (muatKuotaUsang()) return;
      // Review 6458630649: kegagalan upstream tiba sebagai DTO
      // HTTP 200 berstatus selain ok/tidak_ada_data (token
      // kedaluwarsa, akses ditolak, egress tidak tersedia,
      // gagal — lihat StatusKuotaSesi). DTO semacam itu tidak
      // boleh mengganti snapshot usable terakhir yang tampil:
      // snapshot dipertahankan (berstempel diambil_pada di
      // panelnya) dan kegagalan percobaan ini dicatat terpisah
      // sebagai percobaanGagal untuk pemberitahuan jujur di
      // atasnya, pola yang sama seperti galat transport di
      // bawah. Tanpa snapshot usable sebelumnya DTO gagal itu
      // sendiri yang tampil. Status ok/tidak_ada_data adalah
      // keadaan usable (konvensi dataSah halaman) dan
      // menggantikan snapshot seperti biasa.
      const dataUsable =
        data.status === 'ok' || data.status === 'tidak_ada_data';
      setKuotaPerSesi((prev) => {
        const lama = prev[sessionId];
        const snapshotUsable =
          lama?.data &&
          (lama.data.status === 'ok' ||
            lama.data.status === 'tidak_ada_data')
            ? lama.data
            : undefined;
        if (!dataUsable && snapshotUsable) {
          return {
            ...prev,
            [sessionId]: {
              memuat: false,
              data: snapshotUsable,
              percobaanGagal: data,
              providerId: provId,
            },
          };
        }
        return {
          ...prev,
          [sessionId]: { memuat: false, data, providerId: provId },
        };
      });
    } catch {
      if (muatKuotaUsang()) return;
      // Kegagalan jaringan/request: DTO kuota tidak tiba sama
      // sekali. Galat lokal yang jujur tampil di atas panel lama
      // bila ada (review 6457592944); status gagal DI DALAM DTO
      // (respons 200) ditangani jalur sukses di atas.
      setKuotaPerSesi((prev) => ({
        ...prev,
        [sessionId]: { ...prev[sessionId], memuat: false, galat: true },
      }));
    } finally {
      // Review 6452445830: hanya lepas guard milik muat ini —
      // finally muat lama tidak menghapus guard penggantinya.
      // Promise selesai selalu di-resolve agar muat pengganti
      // yang menahan fetch-nya terbangun pada semua jalur.
      if (kuotaBerjalanRef.current.get(sessionId) === entriBerjalan) {
        kuotaBerjalanRef.current.delete(sessionId);
      }
      tandaiSelesai();
    }
  };

  const handleToggleOAuthSession = async (session: OAuthSession) => {
    if (!selectedProvider) return;
    // B-984: pertahanan lapis kedua di belakang tombol sesi yang
    // nonaktif — tidak ada PUT toggle kedua atas sesi yang sama
    // selama PUT pertamanya berjalan.
    if (!togglingSession.mulai(session.id)) return;
    const provId = selectedProvider.id;
    try {
      await api.providers.toggleOAuthSession(provId, session.id, !session.enabled);
      toast.success(!session.enabled ? t('penyedia.akunDiaktifkan', { email: session.account_email }) : t('penyedia.akunDialihkanSiaga', { email: session.account_email }), t('penyedia.statusAkunDiubah'));
      // FE-22: hitungan akun aktif pada ringkasan pool berubah.
      // Review 6445528173: pool aktif berubah → hasil uji lama
      // provider ini diinvalidasi lewat callback yang sama.
      await invalidasiDanMuatUlang(provId);
    } catch (err: unknown) {
      const errMsg = pesanGalatMentah(err);
      toast.error(t('penyedia.gagalUbahStatusAkun', { pesan: errMsg }));
      // Sapuan review 6447791558: toggle gagal bisa terapan di
      // server — invalidasi aman + reload status sebenarnya.
      await invalidasiDanMuatUlang(provId);
    } finally {
      togglingSession.selesai(session.id);
    }
  };

  const handleDeleteOAuthSession = async (session: OAuthSession) => {
    if (!selectedProvider) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — hapus kedua selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua.
    if (deletingSessionIdRef.current !== null) return;
    deletingSessionIdRef.current = session.id;
    setDeletingSessionId(session.id);
    const provId = selectedProvider.id;
    try {
      const confirmed = await confirmModal({
        title: t('penyedia.hapusAkunJudul', { email: session.account_email }),
        message: t('penyedia.hapusAkunPesan'),
        confirmText: t('penyedia.hapusAkun'),
        danger: true,
      });
      if (!confirmed) return;
      await api.providers.deleteOAuthSession(provId, session.id);
      invalidasiKuotaSesi(session.id);
      toast.success(t('penyedia.akunDihapusPesan', { email: session.account_email }), t('penyedia.akunDihapus'));
      // FE-22: hitungan akun pada ringkasan pool berubah.
      await invalidasiDanMuatUlang(provId);
    } catch (err: unknown) {
      const errMsg = pesanGalatMentah(err);
      toast.error(t('penyedia.gagalHapusAkun', { pesan: errMsg }));
      // Sapuan review 6447791558: DELETE gagal bisa terapan di
      // server — panel kuota + hasil uji sesi itu basi.
      invalidasiKuotaSesi(session.id);
      await invalidasiDanMuatUlang(provId);
    } finally {
      deletingSessionIdRef.current = null;
      setDeletingSessionId(null);
    }
  };

  const handleCreateKey = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 — submit kedua saat
    // penyimpanan kredensial pertama berjalan ditolak di handler.
    if (isSavingKey) return;
    if (!selectedProvider) return;
    // B-690 (Fase 35): pertahanan lapis kedua di belakang tombol
    // submit yang nonaktif — submit formulir inline adalah tulis
    // yang membawa egress_pool_id pilihan operator; selama
    // sumber pools terkunci (B-682), pilihan itu bisa berasal
    // dari daftar basi, jadi tidak ada tulis kredensial dari
    // formulir ini sama sekali. Pilihan TIDAK dikosongkan
    // diam-diam: kredensial tersimpan tanpa pool yang operator
    // kira terpilih adalah sukses yang tidak jujur.
    if (poolsTerkunci) return;
    const keyLabel = labelEdit === null ? labelTampil : labelEdit.trim() || (isAntigravity ? t('penyedia.tokenSesiAntigravity') : inlineAuthTab === 'authlogin' ? t('penyedia.kredensialMasukAuth') : t('penyedia.namaBawaanKunciUtama'));
    const keySecret = inlineAuthTab === 'apikey'
      ? newKeyForm.api_key.trim()
      : (authExtractedToken.trim() || authFallbackInput.trim());

    if (!keySecret) {
      setGalatSecret(true);
      toast.error(t('penyedia.secretWajib'), t('penyedia.dataKredensialTidakLengkap'));
      return;
    }
    setGalatSecret(false);

    setIsSavingKey(true);
    const provId = selectedProvider.id;
    try {
      if (isAntigravity) {
        const oauthRes = await api.providers.oauthExchange(provId, {
          code: keySecret,
          egress_pool_id: inlineEgressPoolId || undefined,
        });
        toast.success(t('penyedia.akunGoogleDihubungkan', { email: oauthRes.account_email || 'Antigravity' }), t('penyedia.akunDihubungkan'));
      } else {
        await api.credentials.create(provId, {
          label: keyLabel,
          api_key: keySecret,
          egress_pool_id: inlineEgressPoolId || undefined,
        });
        toast.success(t('penyedia.kredensialDitambahkanEnkripsi'), t('penyedia.kredensialDitambahkan'));
      }
      resetInlineForm();
      // FE-22: kredensial/sesi baru mengubah hitungan ringkasan pool.
      await invalidasiDanMuatUlang(provId);
    } catch (err: unknown) {
      const errMsg = pesanGalatMentah(err);
      toast.error(t('penyedia.gagalTambahKredensial', { pesan: errMsg }));
      // Sapuan review 6447791558: buat kredensial/sesi yang
      // gagal bisa terapan di server — pool mungkin berubah,
      // jadi hasil uji lama diinvalidasi + rincian dimuat ulang
      // (form tetap terbuka untuk percobaan operator).
      await invalidasiDanMuatUlang(provId);
    } finally {
      setIsSavingKey(false);
    }
  };

  const formatExpiry = (expiresAtStr?: string) => {
    if (!expiresAtStr) return null;
    const expiresAt = new Date(expiresAtStr).getTime();
    // B-967: nilai terhadap state detak `sekarang`, bukan Date.now()
    // sesaat — lencana berubah status saat detak melewati kedaluwarsa.
    const diffMs = expiresAt - sekarang;
    if (diffMs <= 0) {
      return { text: t('penyedia.kedaluwarsaMenunggu'), color: 'text-red-400 bg-red-500/10 border-red-500/30' };
    }
    const diffMins = Math.round(diffMs / 60000);
    if (diffMins <= 15) {
      return { text: t('penyedia.kedaluwarsaDalamMenit', { menit: diffMins }), color: 'text-amber-400 bg-amber-500/10 border-amber-500/30' };
    }
    const hours = Math.floor(diffMins / 60);
    const mins = diffMins % 60;
    return {
      text: hours > 0 ? t('penyedia.aktifDalamJamMenit', { jam: hours, menit: mins }) : t('penyedia.aktifDalamMenit', { menit: mins }),
      color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    };
  };

  const currentStrategy = selectedProvider?.credential_strategy || 'round_robin';

  return (
    <div className="space-y-3">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-text-primary flex items-center gap-1.5 min-w-0">
          <KeyRound className="w-3.5 h-3.5 text-accent-text flex-shrink-0" />
          <span className="truncate">{t('penyedia.kredensialPoolAkun')}</span>
        </span>
        {!isAddingKeyInline && (gagalMuat || directCredentials.length > 0 || oauthSessions.length > 0) && (
          <button
            type="button"
            onClick={bukaFormTambahInline}
            className="px-2.5 py-1.5 min-h-[44px] sm:min-h-[38px] whitespace-nowrap shrink-0 rounded-lg bg-accent text-white font-bold hover:bg-accent-hover transition-colors flex items-center gap-1 text-xs"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>{isAntigravity ? t('penyedia.hubungkanAkunGoogle') : t('penyedia.tambahKunciTombol')}</span>
          </button>
        )}
      </div>

      {/* Universal Credential Strategy Control */}
      <div className="p-3 sm:p-5 rounded-xl border border-border bg-bg-surface-2/60 space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-accent-text flex-shrink-0" />
            <div>
              <span className="text-xs font-bold text-text-primary block">{t('penyedia.strategiRotasi')}</span>
              <span className="text-label text-text-muted">
                {t('penyedia.strategiRotasiDeskripsi')}
              </span>
            </div>
          </div>
          {/* Sapuan review 6459848875: dua tombol strategi
              whitespace-nowrap bersama melampaui isi panel pada
              viewport 320px — kelompoknya boleh membungkus. */}
          <div className="flex flex-wrap items-center gap-2 bg-bg-surface p-1 rounded-lg border border-border">
            <button
              type="button"
              aria-pressed={currentStrategy === 'round_robin'}
              disabled={isUpdatingStrategy}
              onClick={() => handleStrategyChange('round_robin')}
              className={`px-2 py-1 min-h-[44px] sm:min-h-[28px] rounded-md whitespace-nowrap text-label font-semibold transition-colors flex items-center gap-1.5 ${
                currentStrategy === 'round_robin'
                  ? 'bg-accent text-white shadow-sm'
                  : 'text-text-muted hover:text-white'
              }`}
            >
              <RotateCcw className="w-3 h-3 shrink-0" />
              {t('penyedia.roundRobin5050')}
            </button>
            <button
              type="button"
              aria-pressed={currentStrategy === 'priority'}
              disabled={isUpdatingStrategy}
              onClick={() => handleStrategyChange('priority')}
              className={`px-2 py-1 min-h-[44px] sm:min-h-[28px] rounded-md whitespace-nowrap text-label font-semibold transition-colors flex items-center gap-1.5 ${
                currentStrategy === 'priority'
                  ? 'bg-accent text-white shadow-sm'
                  : 'text-text-muted hover:text-white'
              }`}
            >
              <Sliders className="w-3 h-3 shrink-0" />
              {t('penyedia.priorityFailover')}
            </button>
          </div>
        </div>
        <p className="text-label text-text-secondary leading-relaxed pl-6">
          {currentStrategy === 'round_robin'
            ? t('penyedia.strategiRoundRobinDeskripsi')
            : t('penyedia.strategiPriorityDeskripsi')}
        </p>
      </div>

      {/* Form Tambah Kredensial / Akun Baru Inline */}
      {isAddingKeyInline && (
        <FormTambahKredensial
          isAntigravity={isAntigravity}
          isCustomProvider={isCustomProvider}
          inlineAuthTab={inlineAuthTab}
          setInlineAuthTab={setInlineAuthTab}
          handleCreateKey={handleCreateKey}
          labelTampil={labelTampil}
          setLabelEdit={setLabelEdit}
          matchedPreset={matchedPreset}
          showNewKeySecret={showNewKeySecret}
          setShowNewKeySecret={setShowNewKeySecret}
          newKeyForm={newKeyForm}
          setNewKeyForm={(berikut) => {
            if (galatSecret) setGalatSecret(false);
            setNewKeyForm(berikut);
          }}
          galatSecret={galatSecret}
          authFallbackInput={authFallbackInput}
          handleInlineFallbackChange={handleInlineFallbackChange}
          authExtractedToken={authExtractedToken}
          authExtractionHint={authExtractionHint}
          poolsTerkunci={poolsTerkunci}
          inlineEgressPoolId={inlineEgressPoolId}
          setInlineEgressPoolId={setInlineEgressPoolId}
          egressPools={egressPools}
          resetInlineForm={resetInlineForm}
          isSavingKey={isSavingKey}
        />
      )}

      <KartuSesiOAuth
        oauthSessions={oauthSessions}
        credentials={credentials}
        currentStrategy={currentStrategy}
        peringkatCadangan={peringkatCadangan}
        formatExpiry={formatExpiry}
        refreshingOAuthIds={refreshingOAuth.ids}
        kuotaPerSesi={kuotaPerSesi}
        togglingSessionIds={togglingSession.ids}
        deletingSessionId={deletingSessionId}
        poolsTerkunci={poolsTerkunci}
        egressPendingIds={egressPending.ids}
        egressPools={egressPools}
        handleToggleOAuthSession={handleToggleOAuthSession}
        handleRefreshOAuthSession={handleRefreshOAuthSession}
        handleMuatKuota={handleMuatKuota}
        handleDeleteOAuthSession={handleDeleteOAuthSession}
        handleUpdateAccountEgress={handleUpdateAccountEgress}
      />

      <PoolKredensialStandar
        directCredentials={directCredentials}
        oauthSessions={oauthSessions}
        currentStrategy={currentStrategy}
        peringkatCadangan={peringkatCadangan}
        copiedTokenId={copiedTokenId}
        tandaiTersalinToken={tandaiTersalinToken}
        copyWithFeedback={copyWithFeedback}
        togglingKeyIds={togglingKeyIds}
        deletingKeyId={deletingKeyId}
        handleToggleKey={handleToggleKey}
        handleDeleteKey={handleDeleteKey}
        poolsTerkunci={poolsTerkunci}
        egressPendingIds={egressPending.ids}
        egressPools={egressPools}
        handleUpdateAccountEgress={handleUpdateAccountEgress}
      />

      {/* Empty State */}
      {directCredentials.length === 0 && oauthSessions.length === 0 && !isAddingKeyInline && (
        <div className="p-3 sm:p-5 rounded-xl border border-dashed border-border text-center space-y-2">
          <KeyRound className="w-8 h-8 text-text-muted mx-auto" aria-hidden="true" />
          <p className="text-xs text-text-secondary">
            {gagalMuat
              ? t('penyedia.kredensialBelumDimuat')
              : isAntigravity
                ? t('penyedia.belumAdaAntigravity')
                : t('penyedia.belumAdaKredensialPenyedia')}
          </p>
          {!gagalMuat && (
            <Button
              variant="primary"
              size="sm"
              onClick={bukaFormTambahInline}
              icon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}
              className="min-h-[44px] sm:min-h-[38px]"
            >
              {isAntigravity ? t('penyedia.hubungkanGooglePertama') : t('penyedia.tambahKunciApiPertama')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
