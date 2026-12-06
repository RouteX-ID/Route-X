import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Laptop,
  KeyRound,
  Copy,
  Check,
  ExternalLink,
  ShieldAlert,
  FileCode,
  Plus,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import { Button } from '../components/common/Button';
import { Checkbox } from '../components/common/Checkbox';
import { Toggle } from '../components/common/Toggle';
import { Modal } from '../components/common/Modal';
import { Select } from '../components/common/Select';
import { PageHeader } from '../components/common/PageHeader';
import { QueryError } from '../components/common/QueryError';
import { useToast } from '../context/ToastContext';
import { copyTextToClipboard } from '../utils/clipboard';
import { formatTanggal } from '../lib/formatWaktu';
import { formatToken } from '../lib/formatToken';
import type { APIKey, BreakdownItem, CLITool, Model, Provider, User } from '../types';
import { getToolCompleteSnippet } from '../components/cli/types';
import { CLIExportModal } from '../components/cli/CLIExportModal';

// B-1639: halaman Client — orientasi klien LUAR server (laptop/PC),
// dipisah dari Integrasi CLI (murni Server Host) atas keputusan Arpay
// 23 Nov 2026. B-1640 (keputusan Arpay 23 Nov 2026 ±19:32 WITA):
// halaman ini menjadi pusat PENGELOLAAN klien — daftar kunci API
// terkelompok per pemilik dengan scope model/penyedia, batas, dan
// info pemakaiannya — sedangkan alur setup B-1639 turun menjadi
// lipatan "Hubungkan Perangkat Baru". Panel penjelasan lama dibuang
// atas permintaan Arpay (mengulang subtitel; peringatan kuncinya
// tetap di dalam lipatan wizard). Lapisan penyajian murni: tidak ada
// perilaku endpoint/DTO yang diubah; jalur ubah/cabut memakai
// endpoint kunci yang sudah ada.
// B-1644 (paket review UI Client, persetujuan Arpay 24 Nov 2026):
// siklus hidup kunci dilengkapi di halaman ini — sakelar
// aktif/nonaktif + Putar Kunci memakai endpoint toggle/rotate yang
// sama dengan halaman Kunci API (pola konfirmasi meniru halaman
// itu); penanda dorman (>30 hari) dan kedaluwarsa dini (≤7 hari)
// diturunkan dari field yang sudah ada; "Cabut" dipisah ke ujung
// kanan baris aksi; footer modal Ubah rata kanan; tombol aksi
// halaman dipatok 44px di semua lebar (mengalahkan sm:min-h-[38px]
// bawaan Button khusus halaman ini); teks peringatan wizard dipecah
// konsekuensi + tindakan.
interface KunciTerpilih {
  id: string;
  name: string;
  raw: string;
}

// Status tampil kartu: status tersimpan backend adalah
// active|disabled|revoked; "Kedaluwarsa" adalah turunan dari
// expires_at yang sudah lampau, bukan status tersimpan.
type StatusKlien = 'Aktif' | 'Nonaktif' | 'Dicabut' | 'Kedaluwarsa';

const statusKlien = (k: APIKey): StatusKlien => {
  if (k.status === 'revoked' || k.revoked_at) return 'Dicabut';
  if (k.expires_at && new Date(k.expires_at).getTime() <= Date.now()) return 'Kedaluwarsa';
  if (!k.enabled || k.status === 'disabled') return 'Nonaktif';
  return 'Aktif';
};

const kelasLencanaStatus: Record<StatusKlien, string> = {
  Aktif: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10',
  Nonaktif: 'text-text-muted border-border bg-bg-surface-2',
  Dicabut: 'text-red-300 border-red-500/30 bg-red-500/10',
  Kedaluwarsa: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
};

// Ringkasan batas: HANYA field yang terpasang (tidak nil). Batas nol
// dari DTO berarti "tidak disebut" pada kontrak backend, jadi <= 0
// diperlakukan sebagai tidak terpasang.
const ringkasanBatas = (k: APIKey): string[] => {
  const positif = (v?: number) => (typeof v === 'number' && v > 0 ? v : undefined);
  const bagian: string[] = [];
  const rps = positif(k.rate_limit_rps);
  if (rps) bagian.push(`RPS ${rps}`);
  const rpm = positif(k.rate_limit_rpm ?? k.rpm_limit);
  if (rpm) bagian.push(`RPM ${rpm}`);
  const tpm = positif(k.rate_limit_tpm ?? k.tpm_limit);
  if (tpm) bagian.push(`TPM ${formatToken(tpm)}`);
  const harian = positif(k.daily_request_limit);
  if (harian) bagian.push(`Permintaan harian ${harian.toLocaleString('id-ID')}`);
  const bulanan = positif(k.monthly_request_limit);
  if (bulanan) bagian.push(`Permintaan bulanan ${bulanan.toLocaleString('id-ID')}`);
  const tokenHarian = positif(k.daily_token_limit);
  if (tokenHarian) bagian.push(`Token harian ${formatToken(tokenHarian)}`);
  const tokenBulanan = positif(k.monthly_token_limit);
  if (tokenBulanan) bagian.push(`Token bulanan ${formatToken(tokenBulanan)}`);
  return bagian;
};

// Penanda dorman (B-1644): kunci yang tidak dipakai > 30 hari —
// belum pernah dipakai sejak dibuat, atau terakhir dipakai sudah
// lama — diberi catatan agar operator meninjau keperluannya.
// Diturunkan murni dari created_at/last_used_at; ambang 30 hari.
const catatanDorman = (k: APIKey): string | null => {
  const HARI = 86_400_000;
  const kini = Date.now();
  if (!k.last_used_at) {
    const sejakBuat = Math.floor((kini - new Date(k.created_at).getTime()) / HARI);
    return sejakBuat > 30 ? `Belum pernah dipakai sejak dibuat ${sejakBuat} hari lalu.` : null;
  }
  const sejakPakai = Math.floor((kini - new Date(k.last_used_at).getTime()) / HARI);
  return sejakPakai > 30 ? `Tidak aktif ${sejakPakai} hari terakhir.` : null;
};

// Peringatan kedaluwarsa dini (B-1644): sisa ≤ 7 hari sebelum
// expires_at (dan belum lewat) disebut eksplisit di baris
// kedaluwarsa kartu — status "Kedaluwarsa" saja terlambat memberi
// tahu. Null di luar jendela itu.
const sisaKedaluwarsa = (k: APIKey): string | null => {
  if (!k.expires_at) return null;
  const sisaMs = new Date(k.expires_at).getTime() - Date.now();
  if (sisaMs <= 0 || sisaMs > 7 * 86_400_000) return null;
  if (sisaMs < 86_400_000) return `dalam ${Math.max(1, Math.ceil(sisaMs / 3_600_000))} jam`;
  return `dalam ${Math.ceil(sisaMs / 86_400_000)} hari`;
};

// Keadaan formulir ubah: semua angka sebagai string ('' = kosong).
interface FormUbah {
  nama: string;
  rps: string;
  rpm: string;
  tpm: string;
  reqHarian: string;
  reqBulanan: string;
  tokenHarian: string;
  tokenBulanan: string;
  ip: string;
  kedaluwarsa: string;
}

const formUbahDariKunci = (k: APIKey): FormUbah => ({
  nama: k.name,
  rps: k.rate_limit_rps ? String(k.rate_limit_rps) : '',
  rpm: k.rate_limit_rpm ? String(k.rate_limit_rpm) : '',
  tpm: k.rate_limit_tpm ? String(k.rate_limit_tpm) : '',
  reqHarian: k.daily_request_limit ? String(k.daily_request_limit) : '',
  reqBulanan: k.monthly_request_limit ? String(k.monthly_request_limit) : '',
  tokenHarian: k.daily_token_limit ? String(k.daily_token_limit) : '',
  tokenBulanan: k.monthly_token_limit ? String(k.monthly_token_limit) : '',
  ip: (k.ip_allowlist || []).join('\n'),
  // B-1652: expires_at dari backend adalah RFC3339 UTC, sedangkan dua
  // input kedaluwarsa bekerja dalam zona waktu LOKAL perangkat (sesuai
  // teks petunjuknya) — semai dengan mengonversi ke tanggal + jam
  // lokal, BUKAN memotong string UTC (selisihnya sejauh offset zona).
  kedaluwarsa: semaiKedaluwarsaLokal(k.expires_at),
});

// Konversi RFC3339 (UTC) -> "TTTT-BB-HHTJJ:MM" waktu lokal perangkat
// untuk menyemai form Ubah; string kosong bila tak ada kedaluwarsa.
const semaiKedaluwarsaLokal = (iso?: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export const Client: React.FC = () => {
  const { toast, confirmModal } = useToast();
  // B-1654(c): id stabil untuk asosiasi label wizard + petunjuk
  // kedaluwarsa (aria-describedby kedua input).
  const idPilihKunciLama = useId();
  const idPetunjukKedaluwarsa = useId();
  const [keys, setKeys] = useState<APIKey[]>([]);
  const [tools, setTools] = useState<CLITool[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [pemakaian, setPemakaian] = useState<Map<string, BreakdownItem>>(new Map());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sumberGagal, setSumberGagal] = useState<string[]>([]);

  // Lipatan wizard "Hubungkan Perangkat Baru" (B-1640): bawaan
  // tertutup — isi utama halaman adalah daftar klien di bawah.
  const [wizardTerbuka, setWizardTerbuka] = useState(false);

  // Langkah kunci wizard: 'baru' (bawaan yang disarankan) atau 'lama'
  // (pilihan eksplisit atas kunci aktif yang sudah ada).
  const [modeKunci, setModeKunci] = useState<'baru' | 'lama'>('baru');
  const [namaPerangkat, setNamaPerangkat] = useState('');
  const [tambahModelsRead, setTambahModelsRead] = useState(false);
  const [membuatKunci, setMembuatKunci] = useState(false);
  const [idKunciLama, setIdKunciLama] = useState('');
  const [tempelRaw, setTempelRaw] = useState('');
  const [kunciTerpilih, setKunciTerpilih] = useState<KunciTerpilih | null>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  // Formulir ubah klien (B-1640).
  const [kunciUbah, setKunciUbah] = useState<APIKey | null>(null);
  const [formUbah, setFormUbah] = useState<FormUbah | null>(null);
  const [potretUbah, setPotretUbah] = useState<FormUbah | null>(null);
  const [modelTerpilih, setModelTerpilih] = useState<string[]>([]);
  const [penyediaTerpilih, setPenyediaTerpilih] = useState<string[]>([]);
  const [potretScope, setPotretScope] = useState<{ models: string[]; providers: string[] } | null>(
    null,
  );
  const [memuatScope, setMemuatScope] = useState(false);
  const [scopeGagal, setScopeGagal] = useState<string | null>(null);
  const [menyimpanUbah, setMenyimpanUbah] = useState(false);
  const scopeReqRef = useRef(0);
  const scopeEditedRef = useRef(false);

  // Penjaga anti cabut ganda (pola B-1072 halaman Kunci API).
  const deletingKeyIdRef = useRef<string | null>(null);
  const [deletingKeyId, setDeletingKeyId] = useState<string | null>(null);

  // Penjaga anti putar/sakelar ganda (B-1644, pola yang sama).
  const rotatingKeyIdRef = useRef<string | null>(null);
  const [rotatingKeyId, setRotatingKeyId] = useState<string | null>(null);
  const [togglingKeyId, setTogglingKeyId] = useState<string | null>(null);

  const publicBaseURL = useMemo(() => {
    if (typeof window !== 'undefined') {
      return window.location.origin;
    }
    return 'http://localhost:8080';
  }, []);

  const muatDaftarKunci = async () => {
    const segar = await api.apiKeys.listAll().catch(() => null);
    if (segar) setKeys(segar.items || []);
    return segar;
  };

  const loadData = async () => {
    setLoading(true);
    const [keysRes, cliRes, modelsRes, usersRes, providersRes, pakaiRes] =
      await Promise.allSettled([
        api.apiKeys.listAll(),
        api.cli.detected(),
        api.models.listAll(),
        api.users.listAll(),
        api.providers.listAll(),
        api.observability.breakdown('api_key', '24h'),
      ]);
    const gagal: string[] = [];
    if (keysRes.status === 'fulfilled') {
      setKeys(keysRes.value?.items || []);
    } else {
      gagal.push('kunci API');
    }
    if (cliRes.status === 'fulfilled' && cliRes.value) {
      setTools(cliRes.value.tools || []);
    } else {
      gagal.push('katalog perkakas');
    }
    if (modelsRes.status === 'fulfilled') {
      setModels(modelsRes.value?.items || []);
    } else {
      gagal.push('model');
    }
    if (usersRes.status === 'fulfilled') {
      setUsers(usersRes.value?.items || []);
    } else {
      gagal.push('pengguna');
    }
    if (providersRes.status === 'fulfilled') {
      setProviders(providersRes.value?.items || []);
    } else {
      gagal.push('penyedia');
    }
    if (pakaiRes.status === 'fulfilled') {
      const peta = new Map<string, BreakdownItem>();
      for (const item of pakaiRes.value?.items || []) peta.set(item.id, item);
      setPemakaian(peta);
    } else {
      gagal.push('pemakaian');
    }
    setSumberGagal(gagal);
    // Galat utama hanya bila sumber INTI (daftar kunci = isi utama
    // halaman) gagal; sumber lain menurunkan fiturnya secara jujur
    // lewat banner + penanda per bagian.
    if (gagal.includes('kunci API')) {
      setLoadError('Gagal memuat data halaman Client.');
    } else {
      setLoadError(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadData();
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCopy = async (text: string, key: string) => {
    if (!text) {
      toast.error('Tidak ada teks untuk disalin.', 'Tidak Ada Teks');
      return;
    }
    try {
      await copyTextToClipboard(text);
      setCopiedKey(key);
      toast.success('Teks berhasil disalin.', 'Disalin');
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedKey(null), 2000);
    } catch (err: unknown) {
      toast.error('Gagal menyalin: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  const handleBuatKunci = async () => {
    const nama = namaPerangkat.trim();
    if (!nama) {
      toast.error('Isi dulu label perangkatnya, misalnya "Laptop Pribadi".', 'Label Kosong');
      return;
    }
    if (membuatKunci) return;
    setMembuatKunci(true);
    try {
      const scopes = tambahModelsRead ? ['inference', 'models:read'] : ['inference'];
      const res = await api.apiKeys.create({ name: nama, scopes });
      const raw = res.raw_key || '';
      setKunciTerpilih({ id: res.key?.id || '', name: res.key?.name || nama, raw });
      toast.success(
        `Kunci khusus perangkat "${nama}" dibuat. Nilai mentahnya hanya tampil saat ini — salin ke laptop Anda lewat paket penyiapan di bawah.`,
        'Kunci Perangkat Dibuat',
      );
      // Segarkan daftar kunci agar kunci baru tampil juga sebagai
      // kartu klien di daftar bawah.
      await muatDaftarKunci();
    } catch (err: unknown) {
      toast.error(
        'Gagal membuat kunci: ' + (err instanceof Error ? err.message : String(err)),
        'Gagal Membuat Kunci',
      );
    } finally {
      setMembuatKunci(false);
    }
  };

  const pilihKunciLama = (id: string) => {
    setIdKunciLama(id);
    const k = keys.find((x) => x.id === id);
    if (!k) {
      setKunciTerpilih(null);
      return;
    }
    // Kunci lama TIDAK membawa nilai mentah dari daftar — pengguna
    // menempel salinannya sendiri bila punya; tanpa itu cuplikan
    // memakai penanda tempat yang harus diganti di laptop.
    setTempelRaw('');
    setKunciTerpilih({ id: k.id, name: k.name, raw: k.raw_key || '' });
  };

  const rawDipakai = kunciTerpilih?.raw || '';
  const kunciAktif = useMemo(() => keys.filter((k) => statusKlien(k) === 'Aktif'), [keys]);

  // B-1747: Ekspor Cepat memakai variabel yang benar-benar dibaca
  // perkakas (ANTHROPIC_API_KEY / OPENAI_API_KEY) — variabel lama
  // ROUTEX_API_KEY tidak dibaca perkakas mana pun. Satu-satunya
  // sumber perintah: blok tampilan merender konstanta ini juga,
  // agar yang terlihat selalu sama dengan yang disalin.
  // Ronde 2 PR #55 temuan #7: OPENAI_BASE_URL ikut diekspor —
  // dibaca Qwen Code (tools.go:188), SDK resmi OpenAI, dan
  // QuickStartGuide; OPENAI_API_BASE saja tidak cukup untuk
  // perkakas-perkakas itu.
  const perintahSatuBaris = `export ANTHROPIC_BASE_URL="${publicBaseURL}"\nexport ANTHROPIC_API_KEY="${rawDipakai || '<KUNCI_API_ROUTEX>'}"\nexport OPENAI_API_BASE="${publicBaseURL}/v1"\nexport OPENAI_BASE_URL="${publicBaseURL}/v1"\nexport OPENAI_API_KEY="${rawDipakai || '<KUNCI_API_ROUTEX>'}"`;

  // Pemilik: petakan owner_user_id ke pengguna; id kosong ATAU tak
  // ditemukan di daftar pengguna = kelompok "Tanpa Pemilik" (jujur,
  // tanpa nama karangan — termasuk saat sumber pengguna gagal).
  const petaPengguna = useMemo(() => {
    const peta = new Map<string, User>();
    for (const u of users) peta.set(u.id, u);
    return peta;
  }, [users]);

  const kelompokKlien = useMemo(() => {
    const perPemilik = new Map<string, APIKey[]>();
    const tanpaPemilik: APIKey[] = [];
    for (const k of keys) {
      const pemilik = k.owner_user_id ? petaPengguna.get(k.owner_user_id) : undefined;
      if (pemilik) {
        const daftar = perPemilik.get(pemilik.id) || [];
        daftar.push(k);
        perPemilik.set(pemilik.id, daftar);
      } else {
        tanpaPemilik.push(k);
      }
    }
    const urutNama = (a: APIKey, b: APIKey) => a.name.localeCompare(b.name, 'id-ID');
    const kelompok: { id: string; judul: string; email?: string; kunci: APIKey[] }[] = [];
    for (const [id, daftar] of perPemilik) {
      const u = petaPengguna.get(id);
      if (!u) continue;
      kelompok.push({
        id,
        judul: u.display_name || u.email,
        email: u.display_name ? u.email : undefined,
        kunci: [...daftar].sort(urutNama),
      });
    }
    kelompok.sort((a, b) => a.judul.localeCompare(b.judul, 'id-ID'));
    if (tanpaPemilik.length > 0) {
      kelompok.push({
        id: '__tanpa_pemilik',
        judul: 'Tanpa Pemilik',
        kunci: [...tanpaPemilik].sort(urutNama),
      });
    }
    return kelompok;
  }, [keys, petaPengguna]);

  const pemakaianTermuat = !sumberGagal.includes('pemakaian');

  // --- Aksi kartu: Paket Penyiapan membuka lipatan wizard dan memilih
  // kunci itu sebagai kunci lama (alur B-1639 utuh).
  const bukaPaketSetup = (k: APIKey) => {
    // B-1746: paket penyiapan hanya bermakna untuk kunci Aktif —
    // kunci Nonaktif tidak ada di opsi Select (kunciAktif = enabled)
    // sehingga memilihnya menampilkan fallback UUID mentah, dan
    // kunci Kedaluwarsa sudah mati walau masih enabled.
    if (statusKlien(k) !== 'Aktif') return;
    setWizardTerbuka(true);
    setModeKunci('lama');
    pilihKunciLama(k.id);
    setTimeout(() => {
      document.getElementById('wizard-klien')?.scrollIntoView({ behavior: 'smooth' });
    }, 50);
  };

  // --- Aksi kartu: Cabut = DELETE permanen (satu-satunya aksi
  // terminal yang ada; pola konfirmasi jujur halaman Kunci API).
  const handleCabut = async (k: APIKey) => {
    if (deletingKeyIdRef.current !== null) return;
    deletingKeyIdRef.current = k.id;
    setDeletingKeyId(k.id);
    // B-1673: kunci yang SUDAH dicabut (mis. sisa putaran) tidak
    // "dicabut" dua kali — aksi terminalnya adalah menghapus
    // catatan permanen, dan kata konfirmasinya menyebut itu.
    const sudahDicabut = statusKlien(k) === 'Dicabut';
    try {
      const ok = await confirmModal({
        title: sudahDicabut ? 'Hapus Permanen Kunci Klien?' : 'Cabut Kunci Klien?',
        message: sudahDicabut
          ? `Hapus catatan kunci "${k.name}" secara permanen? Kunci ini sudah dicabut dan tidak dapat dipakai lagi; yang dihapus adalah catatannya dari daftar. Riwayat permintaan milik kunci ini tetap tersimpan.`
          : `Cabut kunci "${k.name}" secara permanen? Tindakan ini tidak bisa dibatalkan: seluruh klien dan skrip yang memakainya akan langsung ditolak, dan kunci tidak bisa dipulihkan. Riwayat permintaan milik kunci ini tetap tersimpan. Untuk mematikan sementara tanpa menghapus, gunakan Nonaktifkan di menu Kunci API.`,
        confirmText: sudahDicabut ? 'Ya, Hapus Permanen' : 'Ya, Cabut Permanen',
        cancelText: 'Batal',
        danger: true,
      });
      if (!ok) return;
      await api.apiKeys.remove(k.id);
      toast.success(
        sudahDicabut
          ? `Catatan kunci klien "${k.name}" berhasil dihapus permanen.`
          : `Kunci klien "${k.name}" berhasil dicabut secara permanen.`,
        sudahDicabut ? 'Catatan Dihapus' : 'Kunci Dicabut',
      );
      if (kunciTerpilih?.id === k.id) setKunciTerpilih(null);
      await muatDaftarKunci();
    } catch (err: unknown) {
      toast.error(
        (sudahDicabut ? 'Gagal menghapus catatan kunci: ' : 'Gagal mencabut kunci: ') +
          (err instanceof Error ? err.message : String(err)),
        sudahDicabut ? 'Gagal Menghapus' : 'Gagal Mencabut',
      );
    } finally {
      deletingKeyIdRef.current = null;
      setDeletingKeyId(null);
    }
  };

  // --- Aksi kartu: Putar Kunci (B-1644) = rotate endpoint yang sama
  // dengan halaman Kunci API. Nilai baru tampil SATU KALI lewat
  // paket penyiapan: wizard dibuka dengan kunci ini terpilih dan nilai
  // mentah barunya, menutup alur "salinan kunci lama hilang" yang
  // dulu buntu ke cabut + buat baru.
  const handlePutar = async (k: APIKey) => {
    if (rotatingKeyIdRef.current !== null) return;
    rotatingKeyIdRef.current = k.id;
    setRotatingKeyId(k.id);
    try {
      const ok = await confirmModal({
        title: 'Putar Kunci Klien?',
        message: `Putar kunci "${k.name}"? Kunci lama langsung tidak berlaku dan klien yang memakainya harus memakai kunci baru. Nilai kunci baru hanya tampil satu kali — salin lewat paket penyiapan yang terbuka sesudah ini.`,
        confirmText: 'Ya, Putar Kunci',
        cancelText: 'Batal',
        danger: true,
      });
      if (!ok) return;
      const res = await api.apiKeys.rotate(k.id);
      const raw = res.raw_key || '';
      // Ronde 2 PR #55 temuan #6: segarkan daftar DULU sebelum
      // wizard dibuka — id kunci baru harus sudah ada di keys /
      // kunciAktif saat Select dirender, bukan sesudahnya. Bila
      // penyegaran gagal (segar null), sisipkan kunci baru ke
      // daftar lokal agar wizard tidak jatuh ke fallback.
      const segar = await muatDaftarKunci();
      if (!segar && res.key) {
        setKeys((sebelum) => [
          ...sebelum.filter((x) => x.id !== res.key!.id),
          res.key!,
        ]);
      }
      // Ronde 2 PR #55 temuan #4: rotasi MEMPERTAHANKAN status
      // backend (internal/database/repo/keys/mutate.go: statusBaru
      // diwarisi; expires_at juga) — kunci baru dari kunci
      // Nonaktif/Kedaluwarsa mewarisi status itu dan TIDAK masuk
      // opsi Select. Jangan pasang id-nya ke Select (jatuh ke
      // fallback nilai tak terdaftar, persis bug B-1745): biarkan
      // Select di placeholder, tetapi wizard tetap dibuka agar
      // nilai mentah — yang hanya tampil sekali — tetap terlihat.
      // Ronde 4 PR #55: arahan di pemberitahuan dibedakan menurut
      // status yang diwarisi — kartu Kedaluwarsa TIDAK punya sakelar
      // (bisaDisakelar hanya Aktif/Nonaktif), jadi "aktifkan dari
      // kartunya" tidak bisa dijalankan; arahannya perpanjang/hapus
      // tanggal kedaluwarsa lewat tombol Ubah di kartu itu.
      const statusBaru = res.key ? statusKlien(res.key) : 'Nonaktif';
      setWizardTerbuka(true);
      setModeKunci('lama');
      setTempelRaw('');
      setKunciTerpilih({ id: res.key?.id || '', name: res.key?.name || k.name, raw });
      if (statusBaru === 'Aktif') {
        // B-1745: kunci yang terpilih untuk paket penyiapan adalah
        // kunci BARU hasil putaran (res.key.id) — memakai id kunci lama
        // (k.id, sudah dicabut) membuat Select jatuh ke fallback nilai
        // tak terdaftar karena kunci tercabut tidak ada di kunciAktif.
        setIdKunciLama(res.key?.id || '');
        toast.success(
          `Kunci klien "${k.name}" berhasil diputar. Salin nilai barunya dari paket penyiapan di atas — nilai itu tidak tampil lagi sesudah halaman ini ditutup.`,
          'Kunci Diputar',
        );
      } else if (statusBaru === 'Kedaluwarsa') {
        setIdKunciLama('');
        toast.warn(
          `Kunci klien "${k.name}" berhasil diputar, tetapi kunci baru mewarisi status Kedaluwarsa dari kunci lama — perpanjang atau hapus tanggal kedaluwarsa lewat tombol Ubah di kartunya sebelum dipakai. Nilai barunya hanya tampil sekali: salin dari paket penyiapan di atas.`,
          'Kunci Diputar (Kedaluwarsa)',
        );
      } else {
        setIdKunciLama('');
        toast.warn(
          `Kunci klien "${k.name}" berhasil diputar, tetapi kunci baru mewarisi status ${statusBaru} dari kunci lama — aktifkan dari kartunya sebelum dipakai. Nilai barunya hanya tampil sekali: salin dari paket penyiapan di atas.`,
          'Kunci Diputar (Tidak Aktif)',
        );
      }
      setTimeout(() => {
        document.getElementById('wizard-klien')?.scrollIntoView({ behavior: 'smooth' });
      }, 50);
    } catch (err: unknown) {
      toast.error(
        'Gagal memutar kunci: ' + (err instanceof Error ? err.message : String(err)),
        'Gagal Memutar Kunci',
      );
    } finally {
      rotatingKeyIdRef.current = null;
      setRotatingKeyId(null);
    }
  };

  // --- Aksi kartu: sakelar aktif/nonaktif (B-1644) = toggle endpoint
  // yang sama dengan halaman Kunci API. Menonaktifkan berdampak
  // seketika → konfirmasi dulu (pola S-03 halaman Kunci API);
  // mengaktifkan kembali langsung tanpa dialog.
  const handleSakelar = async (k: APIKey) => {
    if (togglingKeyId === k.id) return;
    setTogglingKeyId(k.id);
    try {
      if (k.enabled) {
        const ok = await confirmModal({
          title: 'Nonaktifkan Klien?',
          message: `Nonaktifkan kunci "${k.name}"? Klien dan skrip yang memakainya akan langsung ditolak sampai kunci ini diaktifkan kembali. Kunci tidak dihapus — aktifkan lagi kapan saja dari kartu ini.`,
          confirmText: 'Ya, Nonaktifkan',
          cancelText: 'Batal',
          danger: true,
        });
        if (!ok) return;
      }
      await api.apiKeys.toggle(k.id, !k.enabled);
      toast.success(
        k.enabled
          ? `Klien "${k.name}" dinonaktifkan. Klien yang memakainya akan ditolak sampai diaktifkan kembali.`
          : `Klien "${k.name}" diaktifkan kembali.`,
        k.enabled ? 'Klien Nonaktif' : 'Klien Aktif',
      );
      await muatDaftarKunci();
    } catch (err: unknown) {
      toast.error(
        'Gagal mengubah status klien: ' + (err instanceof Error ? err.message : String(err)),
        'Gagal Mengubah Status',
      );
    } finally {
      setTogglingKeyId(null);
    }
  };

  // --- Formulir ubah: buka + semai scope dari getAllowed (penjaga
  // respons basi pola APIKeys.tsx), simpan = PUT tri-state hanya
  // field berubah + setAllowed hanya bila scope berubah.
  const bukaUbah = (k: APIKey) => {
    const form = formUbahDariKunci(k);
    setKunciUbah(k);
    setFormUbah(form);
    setPotretUbah(form);
    const modelAwal = k.allowed_models || k.model_ids || [];
    const penyediaAwal = k.allowed_providers || k.provider_ids || [];
    setModelTerpilih(modelAwal);
    setPenyediaTerpilih(penyediaAwal);
    setPotretScope({ models: modelAwal, providers: penyediaAwal });
    scopeEditedRef.current = false;
    setScopeGagal(null);
    setMemuatScope(true);
    const reqId = ++scopeReqRef.current;
    api.apiKeys
      .getAllowed(k.id)
      .then((res) => {
        if (scopeReqRef.current !== reqId) return;
        if (res && !scopeEditedRef.current) {
          const m = res.model_ids || [];
          const p = res.provider_ids || [];
          setModelTerpilih(m);
          setPenyediaTerpilih(p);
          setPotretScope({ models: m, providers: p });
        }
      })
      .catch((err: unknown) => {
        if (scopeReqRef.current !== reqId) return;
        setScopeGagal(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (scopeReqRef.current === reqId) setMemuatScope(false);
      });
  };

  const tutupUbah = () => {
    scopeReqRef.current++;
    setKunciUbah(null);
    setFormUbah(null);
    setPotretUbah(null);
    setPotretScope(null);
  };

  const ubahField = (field: keyof FormUbah, nilai: string) => {
    setFormUbah((prev) => (prev ? { ...prev, [field]: nilai } : prev));
  };

  // B-1649: kedaluwarsa modal Ubah dipecah menjadi dua input aplikasi
  // (tanggal + jam) menggantikan pemilih datetime-local yang dirender
  // bawaan browser. Nilai gabungan tetap satu string di
  // formUbah.kedaluwarsa; selama pengisian salah satu sisi boleh kosong
  // (bentuk parsial 'TTTT-BB-HHT' / 'TJJ:MM'), kesahihan diperiksa utuh
  // saat simpan.
  const [tglKedaluwarsa, jamKedaluwarsa] = (formUbah?.kedaluwarsa ?? '').split('T');
  // B-1651 + B-1654(d): kedua input diformat otomatis dari digit saja —
  // pemisah disisipkan mesin, jadi pengguna keyboard angka ponsel tetap
  // bisa mengisi, dan tempelan string ISO tidak bisa menyelipkan 'T'
  // kedua yang dulu membuat jalur simpan melempar RangeError.
  const formatDigitTanggal = (v: string): string => {
    const d = v.replace(/\D/g, '').slice(0, 8);
    if (d.length <= 4) return d;
    if (d.length <= 6) return `${d.slice(0, 4)}-${d.slice(4)}`;
    return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
  };
  const formatDigitJam = (v: string): string => {
    const d = v.replace(/\D/g, '').slice(0, 4);
    if (d.length <= 2) return d;
    return `${d.slice(0, 2)}:${d.slice(2)}`;
  };
  const setTglKedaluwarsa = (v: string) => {
    const f = formatDigitTanggal(v);
    ubahField('kedaluwarsa', jamKedaluwarsa ? `${f}T${jamKedaluwarsa}` : f);
  };
  const setJamKedaluwarsa = (v: string) => {
    const f = formatDigitJam(v);
    ubahField('kedaluwarsa', tglKedaluwarsa ? `${tglKedaluwarsa}T${f}` : f ? `T${f}` : '');
  };

  const toggleModel = (modelId: string, checked: boolean) => {
    scopeEditedRef.current = true;
    setModelTerpilih((prev) =>
      checked ? [...prev, modelId] : prev.filter((m) => m !== modelId),
    );
  };

  const togglePenyedia = (providerId: string, checked: boolean) => {
    scopeEditedRef.current = true;
    setPenyediaTerpilih((prev) =>
      checked ? [...prev, providerId] : prev.filter((p) => p !== providerId),
    );
  };

  const handleSimpanUbah = async () => {
    if (!kunciUbah || !formUbah || !potretUbah || menyimpanUbah) return;
    // Bangun muatan tri-state: hanya field yang berubah dari potret.
    const muatan: Record<string, unknown> = {};
    if (formUbah.nama.trim() !== potretUbah.nama) muatan.name = formUbah.nama.trim();
    const angka = (
      field: keyof FormUbah,
      kolom: string,
      nilaiPotret: string,
    ) => {
      const kini = (formUbah[field] as string).trim();
      if (kini === nilaiPotret) return;
      if (kini === '') {
        muatan[kolom] = null;
        return;
      }
      const n = Number(kini);
      if (!Number.isFinite(n) || n <= 0) {
        throw new Error(`Isian ${kolom} harus berupa angka lebih dari 0, atau kosongkan untuk menghapus batas.`);
      }
      muatan[kolom] = n;
    };
    try {
      angka('rps', 'rate_limit_rps', potretUbah.rps);
      angka('rpm', 'rate_limit_rpm', potretUbah.rpm);
      angka('tpm', 'rate_limit_tpm', potretUbah.tpm);
      angka('reqHarian', 'daily_request_limit', potretUbah.reqHarian);
      angka('reqBulanan', 'monthly_request_limit', potretUbah.reqBulanan);
      angka('tokenHarian', 'daily_token_limit', potretUbah.tokenHarian);
      angka('tokenBulanan', 'monthly_token_limit', potretUbah.tokenBulanan);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : String(err), 'Isian Tidak Sah');
      return;
    }
    const ipKini = formUbah.ip
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .sort();
    const ipPotret = potretUbah.ip
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .sort();
    if (ipKini.join('\n') !== ipPotret.join('\n')) muatan.ip_allowlist = ipKini;
    if (formUbah.kedaluwarsa !== potretUbah.kedaluwarsa) {
      if (!formUbah.kedaluwarsa) {
        muatan.expires_at = null;
      } else {
        // B-1649: dua input aplikasi (tanggal + jam) wajib sama-sama sah;
        // pola toast yang sama dengan validasi isian angka di atas.
        // B-1651: tanggal dirakit dari komponen lokal dan dijaga
        // isNaN SEBELUM toISOString — string aneh (segmen 'T' ganda,
        // spasi) berakhir sebagai toast, bukan RangeError tak tertangkap.
        const bagian = formUbah.kedaluwarsa.split('T');
        const tgl = (bagian[0] ?? '').trim();
        const jam = (bagian[1] ?? '').trim();
        const d = new Date(`${tgl}T00:00:00`);
        const tglSah =
          bagian.length <= 2 &&
          /^\d{4}-\d{2}-\d{2}$/.test(tgl) &&
          d.getFullYear() === Number(tgl.slice(0, 4)) &&
          d.getMonth() === Number(tgl.slice(5, 7)) - 1 &&
          d.getDate() === Number(tgl.slice(8, 10));
        const jamSah = /^([01]\d|2[0-3]):[0-5]\d$/.test(jam);
        const dt = new Date(
          Number(tgl.slice(0, 4)),
          Number(tgl.slice(5, 7)) - 1,
          Number(tgl.slice(8, 10)),
          Number(jam.slice(0, 2)),
          Number(jam.slice(3, 5)),
        );
        if (!tglSah || !jamSah || Number.isNaN(dt.getTime())) {
          toast.error(
            'Isian Kedaluwarsa harus memuat tanggal (TTTT-BB-HH) dan jam (JJ:MM) yang sah, atau kosongkan keduanya untuk menghapus kedaluwarsa.',
            'Isian Tidak Sah',
          );
          return;
        }
        muatan.expires_at = dt.toISOString();
      }
    }
    const scopeBerubah =
      potretScope !== null &&
      (modelTerpilih.slice().sort().join('\n') !== potretScope.models.slice().sort().join('\n') ||
        penyediaTerpilih.slice().sort().join('\n') !==
          potretScope.providers.slice().sort().join('\n'));
    if (Object.keys(muatan).length === 0 && !scopeBerubah) {
      toast.info('Tidak ada perubahan untuk disimpan.', 'Tanpa Perubahan');
      return;
    }
    setMenyimpanUbah(true);
    // Ronde 3 PR #59 (temuan Neon #3): jejak sukses parsial — bila
    // update() sudah tersimpan lalu setAllowed() gagal, daftar di
    // belakang modal wajib disegarkan supaya tutup modal tidak
    // meninggalkan metadata basi, dan toast membedakan keadaan itu.
    let metadataTersimpan = false;
    try {
      if (Object.keys(muatan).length > 0) {
        await api.apiKeys.update(kunciUbah.id, muatan);
        metadataTersimpan = true;
        // FE-18 (PR-F2): majukan potret ke keadaan yang baru tersimpan
        // SEBELUM setAllowed berjalan — bila setAllowed gagal, Simpan
        // ulang tidak lagi mengirim ulang muatan yang sama (backend
        // menolak nilai-sama dengan 400 no_changes dan modal macet).
        // Bentuk potret mengikuti normalisasi pembandingnya: nama &
        // angka ter-trim, ip digabung ternormalisasi, kedaluwarsa apa
        // adanya (string lokal formulir).
        setPotretUbah({
          nama: formUbah.nama.trim(),
          rps: formUbah.rps.trim(),
          rpm: formUbah.rpm.trim(),
          tpm: formUbah.tpm.trim(),
          reqHarian: formUbah.reqHarian.trim(),
          reqBulanan: formUbah.reqBulanan.trim(),
          tokenHarian: formUbah.tokenHarian.trim(),
          tokenBulanan: formUbah.tokenBulanan.trim(),
          ip: ipKini.join('\n'),
          kedaluwarsa: formUbah.kedaluwarsa,
        });
      }
      if (scopeBerubah) {
        await api.apiKeys.setAllowed(kunciUbah.id, {
          model_ids: modelTerpilih,
          provider_ids: penyediaTerpilih,
        });
        setPotretScope({ models: [...modelTerpilih], providers: [...penyediaTerpilih] });
      }
      toast.success(`Klien "${kunciUbah.name}" berhasil diperbarui.`, 'Klien Diperbarui');
      tutupUbah();
      await muatDaftarKunci();
    } catch (err: unknown) {
      const pesan = err instanceof Error ? err.message : String(err);
      if (metadataTersimpan) {
        // Metadata sudah tersimpan di server; segarkan daftar agar
        // modal yang ditutup tidak meninggalkan tampilan basi.
        void muatDaftarKunci();
        toast.error(
          'Metadata klien sudah tersimpan, tetapi pembaruan cakupan gagal: ' + pesan,
          'Gagal Menyimpan Sebagian',
        );
      } else {
        toast.error('Gagal menyimpan perubahan: ' + pesan, 'Gagal Menyimpan');
      }
    } finally {
      setMenyimpanUbah(false);
    }
  };

  const renderKartuKlien = (k: APIKey) => {
    const status = statusKlien(k);
    const batas = ringkasanBatas(k);
    const pakai = pemakaian.get(k.id);
    const modelDibatasi = (k.allowed_models || k.model_ids || []).length;
    const penyediaDibatasi = (k.allowed_providers || k.provider_ids || []).length;
    const dorman = catatanDorman(k);
    const sisa = sisaKedaluwarsa(k);
    // Kartu ringkas (B-1647): nilai bawaan tidak lagi diulang sebagai
    // baris rincian di setiap kartu — yang tampil satu baris ringkasan
    // (scope + pembatas yang benar-benar terpasang; "Akses penuh" dan
    // "Tanpa batas" bila tak ada) dan satu baris meta. Rincian lengkap
    // setiap nilai tetap tersedia di modal Ubah.
    const ringkasan: string[] = [(k.scopes || []).map((s) => (s === 'inference' ? 'Inferensi' : s)).join(', ') || '—'];
    if (modelDibatasi > 0) ringkasan.push(`${modelDibatasi} model`);
    if (penyediaDibatasi > 0) ringkasan.push(`${penyediaDibatasi} penyedia`);
    if (modelDibatasi === 0 && penyediaDibatasi === 0) ringkasan.push('Akses penuh');
    ringkasan.push(...(batas.length > 0 ? batas : ['Tanpa batas']));
    const meta: string[] = [
      `Dibuat ${formatTanggal(k.created_at)}`,
      `Terakhir dipakai: ${k.last_used_at ? formatTanggal(k.last_used_at) : 'Belum pernah'}`,
    ];
    if (pemakaianTermuat) {
      meta.push(
        pakai
          ? `${pakai.requests.toLocaleString('id-ID')} permintaan · ${formatToken(pakai.total_tokens)} token dalam 24 jam terakhir`
          : 'Belum ada pemakaian pada 24 jam terakhir',
      );
    }
    // Sakelar hanya untuk kunci yang masih bisa dihidup-matikan:
    // dicabut/kedaluwarsa adalah keadaan akhir dari sisi tampil.
    const bisaDisakelar = status === 'Aktif' || status === 'Nonaktif';
    return (
      <article
        key={k.id}
        className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 space-y-3"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-text-primary truncate">{k.name}</h3>
            <p className="text-[11px] font-mono text-text-muted">
              {k.prefix || ''}
              ••••{k.last4 || k.masked_key?.slice(-4) || ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {bisaDisakelar && (
              <Toggle
                checked={!!k.enabled}
                disabled={togglingKeyId === k.id}
                onToggle={() => void handleSakelar(k)}
                ariaLabel={`Aktifkan atau nonaktifkan klien ${k.name}`}
                title={k.enabled ? 'Nonaktifkan klien ini' : 'Aktifkan klien ini'}
              />
            )}
            <span
              className={`text-[11px] px-2 py-0.5 rounded-full border shrink-0 ${kelasLencanaStatus[status]}`}
            >
              {status}
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs text-text-secondary">{ringkasan.join(' · ')}</p>
          {k.expires_at && (
            <p className="text-xs">
              <span className="text-text-muted">Kedaluwarsa: </span>
              <span className="text-text-secondary">
                {formatTanggal(k.expires_at)}
                {sisa && <span className="text-amber-300 font-medium"> — {sisa}</span>}
              </span>
            </p>
          )}
          {(k.ip_allowlist || []).length > 0 && (
            <p className="text-xs">
              <span className="text-text-muted">IP diizinkan: </span>
              <span className="text-text-secondary font-mono text-[11px]">
                {(k.ip_allowlist || []).join(', ')}
              </span>
            </p>
          )}
          <p className="text-[11px] text-text-muted">{meta.join(' · ')}</p>
        </div>

        {dorman && (
          <p className="text-[11px] text-amber-300/90 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
            {dorman} Tinjau lagi apakah klien ini masih diperlukan.
          </p>
        )}

        {/* B-1646/B-1673: pada kartu berstatus Dicabut, aksi yang
            mengandaikan kunci hidup (Paket Penyiapan, Putar Kunci —
            rotate menolak kunci tercabut dengan 409 — dan Ubah)
            TIDAK tampil; satu-satunya aksi bermakna adalah
            menghapus catatan permanen. */}
        <div className="flex flex-wrap gap-2 pt-1">
          {status !== 'Dicabut' && (
            <>
              {/* B-1746: Paket Penyiapan hanya untuk kunci Aktif —
                  pada Nonaktif/Kedaluwarsa tombol ini memicu fallback
                  Select tak sah / menawarkan paket untuk kunci mati.
                  Putar Kunci tetap tampil: rotasi mengganti rahasia
                  (kunci lama langsung dicabut) meski statusnya
                  DIPERTAHANKAN — kunci Nonaktif tetap Nonaktif
                  sesudah diputar; aktifkan lagi dari kartunya. */}
              {status === 'Aktif' && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="gap-1.5 min-h-[44px] sm:min-h-[36px]"
                  onClick={() => bukaPaketSetup(k)}
                >
                  <FileCode className="w-3.5 h-3.5" />
                  Paket Penyiapan
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 min-h-[44px] sm:min-h-[36px]"
                disabled={rotatingKeyId === k.id}
                onClick={() => void handlePutar(k)}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Putar Kunci
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 min-h-[44px] sm:min-h-[36px]"
                onClick={() => bukaUbah(k)}
              >
                <Pencil className="w-3.5 h-3.5" />
                Ubah
              </Button>
            </>
          )}
          {/* Cabut dipisah ke ujung kanan baris aksi (B-1644): aksi
              destruktif tidak duduk menempel setara di antara aksi
              aman yang sering dipakai. */}
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 min-h-[44px] sm:min-h-[36px] ml-auto text-red-300 hover:text-red-200"
            disabled={deletingKeyId === k.id}
            onClick={() => void handleCabut(k)}
          >
            <Trash2 className="w-3.5 h-3.5" />
            {status === 'Dicabut' ? 'Hapus Permanen' : 'Cabut'}
          </Button>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        description="Hubungkan laptop atau PC di luar server ke gateway ini dengan kunci khusus perangkat."
        actions={
          <Button
            variant="primary"
            className="gap-1.5 min-h-[44px] sm:min-h-[44px]"
            aria-expanded={wizardTerbuka}
            aria-controls="wizard-klien"
            onClick={() => setWizardTerbuka((v) => !v)}
          >
            <Plus className="w-4 h-4" />
            Hubungkan Perangkat Baru
          </Button>
        }
      />

      {loadError && <QueryError message={loadError} onRetry={() => void loadData()} />}
      {sumberGagal.length > 0 && !loadError && (
        <div
          role="status"
          aria-live="polite"
          className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-xl p-3 flex items-center gap-2"
        >
          <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
          <span>
            Sebagian data gagal dimuat: {sumberGagal.join(', ')}. Bagian terkait tampil kosong karena
            datanya tidak termuat — bukan karena datanya tidak ada.
          </span>
        </div>
      )}

      {/* Lipatan wizard "Hubungkan Perangkat Baru" (B-1640): alur
          B-1639 utuh — kunci khusus perangkat + peringatan + paket
          setup — kini hanya tampil saat dibuka. */}
      {wizardTerbuka && (
        <div id="wizard-klien" className="space-y-6">
          {/* Seksi kunci khusus perangkat + peringatan */}
          <section className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 space-y-4">
            <h2 className="text-sm font-semibold text-text-primary flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-accent-text" aria-hidden="true" />
              Kunci Khusus Perangkat
            </h2>

            <div
              role="alert"
              className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-xl p-3 flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="space-y-1">
                <span className="block">
                  Kunci yang dipilih di halaman ini akan <strong>tersalin ke mesin lain</strong> —
                  perlakukan seperti kata sandi. Jangan memakai kunci yang dipakai server itu
                  sendiri untuk perangkat luar.
                </span>
                <span className="block">
                  Bila kunci perangkat bocor, cabut segera dari menu{' '}
                  {/* B-1673: target sentuh kelas permukaan data
                      >= 28px (DS-10 A) — dulu tautan sebaris 16px. */}
                  <button
                    type="button"
                    className="underline font-semibold text-amber-200 hover:text-amber-100 inline-flex items-center min-h-[28px] px-1 -my-1 align-middle"
                    onClick={() => {
                      window.location.hash = '#/access/api-keys';
                    }}
                  >
                    Kunci API
                  </button>
                  .
                </span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={modeKunci === 'baru'}
                onClick={() => setModeKunci('baru')}
                className={`text-xs px-3 min-h-[44px] sm:min-h-[36px] rounded-lg font-medium border transition-all ${
                  modeKunci === 'baru'
                    ? 'bg-accent text-white font-bold border-accent'
                    : 'bg-bg-surface-2 text-text-muted border-border hover:text-white'
                }`}
              >
                Buat Kunci Baru (disarankan)
              </button>
              <button
                type="button"
                aria-pressed={modeKunci === 'lama'}
                onClick={() => setModeKunci('lama')}
                className={`text-xs px-3 min-h-[44px] sm:min-h-[36px] rounded-lg font-medium border transition-all ${
                  modeKunci === 'lama'
                    ? 'bg-accent text-white font-bold border-accent'
                    : 'bg-bg-surface-2 text-text-muted border-border hover:text-white'
                }`}
              >
                Pakai Kunci yang Sudah Ada
              </button>
            </div>

            {modeKunci === 'baru' ? (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
                  <label className="flex-1 space-y-1">
                    <span className="text-xs text-text-muted">Label perangkat</span>
                    <input
                      type="text"
                      value={namaPerangkat}
                      onChange={(e) => setNamaPerangkat(e.target.value)}
                      placeholder='misalnya "Laptop Pribadi"'
                      autoComplete="off"
                      className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                    />
                  </label>
                  <Button
                    variant="primary"
                    onClick={() => void handleBuatKunci()}
                    disabled={membuatKunci || !namaPerangkat.trim()}
                    className="gap-1.5"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    {membuatKunci ? 'Membuat…' : 'Buat Kunci Perangkat'}
                  </Button>
                </div>
                <Checkbox
                  checked={tambahModelsRead}
                  onChange={(e) => setTambahModelsRead(e.target.checked)}
                  label={
                    <span className="text-xs text-text-secondary">
                      Tambahkan cakupan <code>models:read</code> (bawaan: hanya <code>inference</code>)
                    </span>
                  }
                />
                <p className="text-[11px] text-text-muted">
                  Kunci baru dibuat khusus untuk perangkat ini dengan cakupan bawaan{' '}
                  <code>inference</code>. Nilai mentahnya hanya tampil satu kali — paket penyiapan di
                  bawah langsung memakainya selama halaman ini terbuka.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-[11px] text-text-muted">
                  Memakai kunci lama hanya lewat pilihan eksplisit di daftar ini. Kunci yang sedang
                  dipakai konteks Server Host tidak dipilihkan diam-diam untuk Anda.
                </p>
                <div className="block space-y-1">
                  <label htmlFor={idPilihKunciLama} className="block text-xs text-text-muted">
                    Kunci yang dapat dipakai klien
                  </label>
                  {/* B-1649: Select kustom proyek menggantikan elemen
                      select native (render bawaan browser dilarang).
                      B-1654(a,c): label terasosiasi htmlFor + placeholder
                      deskriptif agar judul bottom sheet ponsel bermakna. */}
                  <Select
                    id={idPilihKunciLama}
                    value={idKunciLama}
                    onChange={pilihKunciLama}
                    placeholder="Pilih kunci yang dapat dipakai klien"
                    aria-label="Kunci yang dapat dipakai klien"
                    options={[
                      { value: '', label: '— Pilih kunci aktif —' },
                      ...kunciAktif.map((k) => ({
                        value: k.id,
                        label: `${k.name} (${k.masked_key}) — terakhir dipakai: ${
                          k.last_used_at ? formatTanggal(k.last_used_at) : 'belum pernah'
                        }`,
                      })),
                    ]}
                  />
                </div>
                {kunciTerpilih && modeKunci === 'lama' && (
                  <label className="block space-y-1">
                    <span className="text-xs text-text-muted">
                      Nilai mentah kunci "{kunciTerpilih.name}" (daftar kunci tidak menyimpannya —
                      tempel salinan Anda bila punya; kosongkan untuk memakai penanda tempat)
                    </span>
                    <input
                      type="password"
                      value={tempelRaw}
                      autoComplete="off"
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        setTempelRaw(v);
                        setKunciTerpilih((prev) => (prev ? { ...prev, raw: v } : prev));
                      }}
                      placeholder="sk_..."
                      className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono"
                    />
                  </label>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs gap-1 text-text-muted hover:text-white"
                  onClick={() => {
                    window.location.hash = '#/access/api-keys';
                  }}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Kelola &amp; cabut kunci di Kunci API
                </Button>
              </div>
            )}

            {kunciTerpilih && (
              <p role="status" className="text-xs text-text-secondary">
                Kunci terpilih untuk paket penyiapan: <strong>{kunciTerpilih.name}</strong>
                {kunciTerpilih.raw
                  ? ' — nilai mentah siap disalin lewat cuplikan di bawah.'
                  : ' — nilai mentah belum diisi; cuplikan memakai penanda tempat <KUNCI_API_ROUTEX> yang harus Anda ganti di laptop.'}
              </p>
            )}
          </section>

          {/* Seksi paket penyiapan — hanya sesudah kunci dipilih/dibuat */}
          {kunciTerpilih && (
            <section className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-text-primary flex items-center gap-2">
                  <FileCode className="w-4 h-4 text-accent-text" aria-hidden="true" />
                  Paket Penyiapan untuk "{kunciTerpilih.name}"
                </h2>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsExportModalOpen(true)}
                  className="text-xs h-7 gap-1 text-text-muted hover:text-white"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Lihat Skrip Penuh
                </Button>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                  Ekspor Cepat Terminal Laptop
                </h3>
                <p className="text-xs text-text-secondary">
                  Jalankan perintah ini di terminal komputer/laptop Anda untuk CLI yang membaca
                  variabel lingkungan Anthropic/OpenAI:
                </p>
                <div className="flex items-start gap-2 bg-bg-surface-2 border border-border p-2 rounded-lg">
                  <pre className="text-[11px] font-mono text-accent-text flex-1 overflow-x-auto whitespace-pre leading-relaxed select-all m-0">
                    {perintahSatuBaris}
                  </pre>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs gap-1 text-text-muted hover:text-white"
                    onClick={() => void handleCopy(perintahSatuBaris, 'laptop-snippet')}
                  >
                    {copiedKey === 'laptop-snippet' ? (
                      <Check className="w-3.5 h-3.5 text-accent-text" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedKey === 'laptop-snippet' ? 'Tersalin' : 'Salin'}
                  </Button>
                </div>
                {/* P1 Codex (temuan peninjau PR #55, 6 Des 2026):
                    Codex TIDAK membaca variabel OPENAI_API_BASE —
                    endpoint-nya diatur lewat config.toml (openai_base_url
                    atau [model_providers.<id>] base_url + env_key).
                    Tanpa konfigurasi itu, kunci yang diekspor di atas
                    terkirim ke endpoint bawaan OpenAI. Peringatan ini
                    tampil di samping perintahnya, bukan di dokumentasi
                    terpisah, supaya tidak terlewat saat menyalin.
                    Ronde 2: mendefinisikan [model_providers.routex]
                    saja TIDAK mengaktifkannya — kunci akar
                    model_provider = "routex" wajib disetel, beserta
                    wire_api = "responses" (satu-satunya wire API yang
                    didukung Codex; tools.go:126-129, manager.go:3360).
                    Istilah "provider" diganti "penyedia" mengikuti
                    kosakata proyek. */}
                <p className="text-[11px] leading-relaxed text-amber-300/90">
                  Perhatian untuk Codex: perintah di atas tidak cukup untuk
                  Codex — ia tidak membaca <code className="font-mono">OPENAI_API_BASE</code>.
                  Tanpa penyedia di <code className="font-mono">~/.codex/config.toml</code>{' '}
                  (<code className="font-mono">model_provider = &quot;routex&quot;</code>{' '}
                  di tingkat akar, lalu{' '}
                  <code className="font-mono">[model_providers.routex]</code> dengan{' '}
                  <code className="font-mono">base_url</code> ke {publicBaseURL}/v1,{' '}
                  <code className="font-mono">env_key = &quot;OPENAI_API_KEY&quot;</code>, dan{' '}
                  <code className="font-mono">wire_api = &quot;responses&quot;</code>),
                  kunci ini terkirim ke endpoint bawaan OpenAI.
                </p>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                  Cuplikan per Perkakas
                </h3>
                {loading && <p className="text-xs text-text-muted">Memuat katalog perkakas…</p>}
                {!loading && tools.length === 0 && (
                  <p className="text-xs text-text-muted">
                    Katalog perkakas tidak termuat — cuplikan per perkakas belum dapat disusun.
                  </p>
                )}
                <div className="divide-y divide-border/60">
                  {tools.map((tool) => {
                    const snippet = getToolCompleteSnippet(
                      tool,
                      {
                        mode: 'model_only',
                        target: models[0]?.model_id || tool.active_target || '',
                        apiKey: rawDipakai,
                      },
                      models,
                      rawDipakai,
                      publicBaseURL,
                    );
                    return (
                      <div key={tool.id} className="py-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-semibold text-text-primary">{tool.name}</h4>
                          {snippet && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs gap-1 text-text-muted hover:text-white"
                              onClick={() => void handleCopy(snippet, `snippet-${tool.id}`)}
                            >
                              {copiedKey === `snippet-${tool.id}` ? (
                                <Check className="w-3.5 h-3.5 text-accent-text" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              {copiedKey === `snippet-${tool.id}` ? 'Tersalin' : 'Salin Cuplikan'}
                            </Button>
                          )}
                        </div>
                        {snippet ? (
                          <>
                            <code className="block text-[11px] font-mono text-accent-text whitespace-nowrap overflow-x-auto select-all">
                              {snippet.split('\n')[0]}
                            </code>
                            {/* Ronde 2 PR #55 temuan #2: perkakas tanpa
                                permukaan env (env_vars kosong) tetapi
                                dengan var kunci sendiri — codex,
                                grok-build — hanya mengekspor kuncinya;
                                endpoint-nya hidup di berkas konfigurasi
                                perkakas. Tanpa catatan ini, pengguna
                                menyalin satu baris kunci dan mengira
                                perkakas sudah terarah ke gateway,
                                padahal kunci itu terkirim ke endpoint
                                bawaan perkakas. */}
                            {Object.keys(tool.env_vars || {}).length === 0 && tool.env_var_api_key && (
                              <p className="text-[11px] leading-relaxed text-amber-300/90">
                                Perkakas ini memakai berkas konfigurasi — arahkan ke{' '}
                                {publicBaseURL}/v1 mengikuti dokumentasi perkakasnya; cuplikan di
                                atas hanya mengekspor kuncinya.
                              </p>
                            )}
                          </>
                        ) : (
                          <p className="text-[11px] text-text-muted">
                            Perkakas ini tidak memakai variabel lingkungan untuk diarahkan ke
                            gateway — atur berkas konfigurasinya di laptop mengikuti dokumentasi
                            perkakasnya, memakai URL {publicBaseURL}/v1 dan kunci perangkat
                            terpilih.
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Daftar klien terdaftar, terkelompok per pemilik (B-1640) */}
      <section aria-label="Daftar Klien" className="space-y-4">
        <h2 className="text-sm font-semibold text-text-primary flex items-center gap-2">
          <Laptop className="w-4 h-4 text-accent-text" aria-hidden="true" />
          Klien Terdaftar
        </h2>
        {loading && keys.length === 0 && (
          <p className="text-xs text-text-muted">Memuat daftar klien…</p>
        )}
        {!loading && !loadError && keys.length === 0 && (
          <div className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
            <p className="text-xs text-text-secondary">
              Belum ada kunci API terdaftar. Pakai tombol "Hubungkan Perangkat Baru" di atas untuk
              membuat kunci khusus perangkat pertama Anda.
            </p>
          </div>
        )}
        {kelompokKlien.map((grup) => (
          <section key={grup.id} aria-label={`Klien milik ${grup.judul}`} className="space-y-3">
            <div className="flex items-baseline gap-2">
              <h3 className="text-xs font-semibold text-text-primary">{grup.judul}</h3>
              {grup.email && <span className="text-[11px] text-text-muted">{grup.email}</span>}
              <span className="text-[11px] text-text-muted">· {grup.kunci.length} klien</span>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
              {grup.kunci.map((k) => renderKartuKlien(k))}
            </div>
          </section>
        ))}
      </section>

      {/* Modal ubah klien (B-1640): PUT tri-state hanya field berubah
          + setAllowed hanya bila scope berubah. */}
      <Modal
        isOpen={kunciUbah !== null && formUbah !== null}
        onClose={tutupUbah}
        title={kunciUbah ? `Ubah Klien "${kunciUbah.name}"` : 'Ubah Klien'}
        maxWidth="lg"
        footer={
          // Rata kanan (B-1644): aksi utama paling kanan, sekunder di
          // kirinya — konvensi dialog Material/Apple; dibungkus di
          // halaman ini agar komponen Modal bersama tidak berubah.
          <div className="flex w-full flex-wrap items-center justify-end gap-3">
            <Button variant="ghost" onClick={tutupUbah} disabled={menyimpanUbah}>
              Batal
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleSimpanUbah()}
              disabled={menyimpanUbah}
            >
              {menyimpanUbah ? 'Menyimpan…' : 'Simpan Perubahan'}
            </Button>
          </div>
        }
      >
        {kunciUbah && formUbah && (
          <div className="space-y-4">
            <label className="block space-y-1">
              <span className="text-xs text-text-muted">Nama klien</span>
              <input
                type="text"
                value={formUbah.nama}
                onChange={(e) => ubahField('nama', e.target.value)}
                autoComplete="off"
                className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
              />
            </label>

            <p className="text-xs text-text-secondary">
              Cakupan akses (tetap):{' '}
              <strong>
                {(kunciUbah.scopes || []).map((s) => (s === 'inference' ? 'Inferensi' : s)).join(', ') || '—'}
              </strong>{' '}
              — cakupan akses tidak dapat diubah dari formulir ini.
            </p>

            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                Cakupan Model
              </legend>
              {memuatScope && <p className="text-xs text-text-muted">Memuat cakupan tersimpan…</p>}
              {scopeGagal && (
                <p className="text-xs text-amber-300">
                  Cakupan tersimpan gagal dimuat ({scopeGagal}) — pilihan di bawah memakai nilai
                  dari daftar kunci.
                </p>
              )}
              {models.length === 0 ? (
                <p className="text-xs text-text-muted">
                  Daftar model tidak termuat — pemilih cakupan model tampil kosong.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto">
                  {models.map((m) => (
                    <Checkbox
                      key={m.id}
                      checked={modelTerpilih.includes(m.id)}
                      onChange={(e) => toggleModel(m.id, e.target.checked)}
                      label={<span className="text-xs text-text-secondary">{m.display_name}</span>}
                    />
                  ))}
                </div>
              )}
              <p className="text-[11px] text-text-muted">
                Kosong = semua model diizinkan. Pilihan membatasi kunci ini hanya ke model yang
                dicentang.
              </p>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                Cakupan Penyedia
              </legend>
              {providers.length === 0 ? (
                <p className="text-xs text-text-muted">
                  Daftar penyedia tidak termuat — pemilih cakupan penyedia tampil kosong; nilai
                  tersimpan dipertahankan.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                  {providers.map((p) => (
                    <Checkbox
                      key={p.id}
                      checked={penyediaTerpilih.includes(p.id)}
                      onChange={(e) => togglePenyedia(p.id, e.target.checked)}
                      label={<span className="text-xs text-text-secondary">{p.name}</span>}
                    />
                  ))}
                </div>
              )}
              <p className="text-[11px] text-text-muted">
                Kosong = semua penyedia diizinkan.
              </p>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                Batas Laju &amp; Kuota
              </legend>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(
                  [
                    ['rps', 'Batas RPS'],
                    ['rpm', 'Batas RPM'],
                    ['tpm', 'Batas TPM'],
                    ['reqHarian', 'Permintaan / hari'],
                    ['reqBulanan', 'Permintaan / bulan'],
                    ['tokenHarian', 'Token / hari'],
                    ['tokenBulanan', 'Token / bulan'],
                  ] as [keyof FormUbah, string][]
                ).map(([field, label]) => (
                  <label key={field} className="block space-y-1">
                    <span className="text-xs text-text-muted">{label}</span>
                    <input
                      type="number"
                      min={1}
                      value={formUbah[field]}
                      onChange={(e) => ubahField(field, e.target.value)}
                      placeholder="Tanpa batas"
                      className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                    />
                  </label>
                ))}
              </div>
              <p className="text-[11px] text-text-muted">
                Kosongkan isian untuk menghapus batas itu.
              </p>
            </fieldset>

            <label className="block space-y-1">
              <span className="text-xs text-text-muted">
                Daftar IP yang diizinkan (satu alamat/CIDR per baris; kosong = dari mana saja)
              </span>
              <textarea
                value={formUbah.ip}
                onChange={(e) => ubahField('ip', e.target.value)}
                rows={3}
                autoComplete="off"
                className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono"
              />
            </label>

            {/* B-1649: dua input aplikasi (tanggal + jam) menggantikan
                pemilih datetime native bawaan browser. B-1654(c):
                dikelompokkan fieldset + legend seperti seksi Scope dan
                Batas Laju; petunjuk terhubung aria-describedby. */}
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                Kedaluwarsa
              </legend>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  aria-label="Tanggal kedaluwarsa"
                  aria-describedby={idPetunjukKedaluwarsa}
                  placeholder="TTTT-BB-HH"
                  value={tglKedaluwarsa ?? ''}
                  onChange={(e) => setTglKedaluwarsa(e.target.value)}
                  className="flex-1 min-w-0 bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  aria-label="Jam kedaluwarsa"
                  aria-describedby={idPetunjukKedaluwarsa}
                  placeholder="JJ:MM"
                  value={jamKedaluwarsa ?? ''}
                  onChange={(e) => setJamKedaluwarsa(e.target.value)}
                  className="w-24 bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono"
                />
              </div>
              <p id={idPetunjukKedaluwarsa} className="text-[11px] text-text-muted">
                Isi tanggal dan jam menurut zona waktu perangkat Anda; kosongkan keduanya untuk
                menghapus kedaluwarsa.
              </p>
            </fieldset>
          </div>
        )}
      </Modal>

      {/* Modal Skrip Ekspor Gabungan — bingkai konteks klien (B-1639) */}
      <CLIExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        userApiKey={rawDipakai}
        copiedKey={copiedKey}
        onCopy={(text, key) => void handleCopy(text, key)}
        konteks="klien"
      />
    </div>
  );
};
