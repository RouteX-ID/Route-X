import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { User } from '../types';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Drawer } from '../components/common/Drawer';
import { PageHeader } from '../components/common/PageHeader';
import { Users, Plus, Trash2, KeyRound, LogOut, Pencil, UserCheck, Eye, EyeOff, Shield, LockOpen } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { PeringatanDaftarTerpotong } from '../components/common/PeringatanDaftarTerpotong';
import { QueryError } from '../components/common/QueryError';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import { keadaanMuat } from '../lib/keadaanMuat';
import { usePenjagaPerubahan } from '../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../lib/useDaftarkanPemeriksaKotor';
import { labelPeran, labelStatusPengguna } from '../lib/labelStatus';
import { validasiPassword, validasiSpasiTepiKataSandi } from '../utils/password';
import {
  DataTableShell,
  kelasSelKepala,
  kelasSelKepalaKanan,
  kelasSelIsi,
} from '../components/common/DataTableShell';
import { EmptyState } from '../components/common/EmptyState';
import { Skeleton } from '../components/common/Skeleton';
import { Select } from '../components/common/Select';
import { GalatField } from '../components/common/GalatField';

export const UsersPage: React.FC = () => {
  const { toast, confirmModal } = useToast();
  const [users, setUsers] = useState<User[]>([]);
  // B-925: detak waktu kini agar status kunci sementara dinilai ulang
  // dalam sesi panjang (halaman ini tidak punya refetch berkala).
  const [sekarang, setSekarang] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setSekarang(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // B-1440: penanda daftar terpotong dari fetchAllPages (pengaman
  // halaman tercapai) — pola PeringatanDaftarTerpotong halaman APIKeys.
  const [daftarTerpotong, setDaftarTerpotong] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  // B-813: penanda kirim formulir Tambah Pengguna — selama ini tombol
  // Simpan tidak pernah nonaktif selama handleCreate menunggu API,
  // jadi submit ganda dapat membuat dua pengguna.
  const [membuatPengguna, setMembuatPengguna] = useState(false);
  // B-951: penjaga pending dua tombol simpan non-form di drawer
  // Kelola — tanpa ini klik ganda selama PUT berjalan mengirim
  // PUT duplikat (perluasan anti-submit-ganda B-842).
  const [menyimpanPeran, setMenyimpanPeran] = useState(false);
  const [menyimpanNama, setMenyimpanNama] = useState(false);
  // B-1049 (Putaran #19 K-08): keadaan pending Reset Sandi & Cabut
  // Sesi di drawer Kelola — sebelumnya kedua aksi confirm-gated ini
  // tanpa pending sama sekali, asimetris dengan Simpan Nama/Peran
  // di drawer yang sama. Ref sinkron = lapis 1 handler.
  const [meresetSandi, setMeresetSandi] = useState(false);
  const [mencabutSesi, setMencabutSesi] = useState(false);
  const meresetSandiRef = useRef(false);
  const mencabutSesiRef = useRef(false);
  // B-1072 (Putaran #20 K-02): pengguna yang sedang dihapus /
  // dibuka kuncinya — pola B-1049 di berkas yang sama: ref
  // sinkron = lapis 1, state menonaktifkan tombolnya.
  const [menghapusPenggunaId, setMenghapusPenggunaId] = useState<string | null>(null);
  const menghapusPenggunaIdRef = useRef<string | null>(null);
  const [membukaKunciId, setMembukaKunciId] = useState<string | null>(null);
  const membukaKunciIdRef = useRef<string | null>(null);
  // B-1090 (Putaran #21 K-01): pengguna yang sedang diubah statusnya —
  // pola B-1049/B-1072 di berkas yang sama: ref sinkron = lapis 1,
  // state menonaktifkan tombol Nonaktifkan/Aktifkan baris itu.
  const [mengubahStatusId, setMengubahStatusId] = useState<string | null>(null);
  const mengubahStatusIdRef = useRef<string | null>(null);
  const [detailUserId, setDetailUserId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ roles: string[]; permissions: string[] } | null>(null);
  // B-450: galat muat detail adalah keadaan tersendiri — dulu hanya
  // toast, sehingga drawer terjebak "Memuat detail…" selamanya.
  const [detailError, setDetailError] = useState<string | null>(null);
  const [newUser, setNewUser] = useState<{ email: string; name: string; password: string; role: 'admin' | 'user' }>({
    email: '',
    name: '',
    password: '',
    // Bawaan AMAN (B-102): pengguna baru adalah pengguna biasa; admin
    // hanya bila pemilih peran memang diubah ke Admin secara eksplisit.
    role: 'user',
  });
  const [peranDetail, setPeranDetail] = useState<'admin' | 'user'>('user');
  const [resetPw, setResetPw] = useState<{ userId: string; temp: string } | null>(null);
  const [renameName, setRenameName] = useState('');
  const [showNewUserPassword, setShowNewUserPassword] = useState(false);
  const [showResetPassword, setShowResetPassword] = useState(false);
  // B-943/B-950: galat validasi kata sandi (form buat pengguna) dan
  // galat drawer Kelola (nama + sandi sementara, konteks non-form
  // mengikuti pola CacheTab) terhubung ke field pemiliknya lewat
  // GalatField pola B-812; toast dipertahankan (pola B-926).
  const [galatSandiBaru, setGalatSandiBaru] = useState<string | null>(null);
  // B-1020: galat validasi Email & Nama Tampilan form buat pengguna —
  // dua field wajib ini dulu tanpa pemeriksaan per-field sama sekali
  // (hanya sandi yang diperiksa), jadi kosong/format rusak lolos ke
  // API dan kembali hanya sebagai toast umum.
  const [galatEmailBaru, setGalatEmailBaru] = useState<string | null>(null);
  const [galatNamaBaru, setGalatNamaBaru] = useState<string | null>(null);
  const [galatKelolaNama, setGalatKelolaNama] = useState<string | null>(null);
  const [galatKelolaSandi, setGalatKelolaSandi] = useState<string | null>(null);

  // PR-8 ronde 6 (Blacksmith P2): generasi muat daftar, pola
  // Webhooks — hanya muatan TERBARU yang boleh diterapkan.
  // listAll multi-halaman: muatan lama bisa sudah mengumpulkan
  // halaman 1 (memuat pengguna yang kemudian terhapus) saat
  // muatan segar sesudah hapus selesai lebih dulu; tanpa penjaga
  // ini muatan lama yang selesai terakhir menimpa daftar segar,
  // memunculkan lagi pengguna terhapus, dan mengaktifkan lagi
  // aksi tulis atasnya. Flag loading pun hanya dilepas muatan
  // terbaru, agar kunci aksi tidak lepas selagi muatan segar
  // masih berjalan.
  const generasiMuatRef = useRef(0);
  const loadAll = async () => {
    const generasi = ++generasiMuatRef.current;
    setIsLoading(true);
    try {
      // B-1440: dulu hanya halaman pertama (50) yang dibaca dan
      // next_cursor dibuang — pengguna ke-51+ tidak terlihat dan tidak
      // ada penanda. listAll mengikuti kursor sampai habis seperti
      // daftar kunci API; bila pengaman fetchAllPages berhenti lebih
      // dulu, penanda terpotong ditampilkan, bukan disembunyikan.
      const uRes = await api.users.listAll();
      if (generasi !== generasiMuatRef.current) return;
      setUsers(uRes.items || []);
      setDaftarTerpotong(!!uRes.terpotong);
      setLoadError(null);
    } catch (err) {
      if (generasi !== generasiMuatRef.current) return;
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      if (generasi === generasiMuatRef.current) {
        setIsLoading(false);
      }
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  // B-691: sumber utama basi = muat ulang daftar gagal
  // sementara daftar lamanya tampil. PR-8 ronde 2/3
  // (Blacksmith): selama refresh sesudah mutasi berjalan
  // (isLoading, baris lama masih tampil) aksi tulis DAN
  // pembuka drawer Kelola atas baris basi wajib terkunci —
  // openDetail menyalin nama lama ke isian rename, sehingga
  // Simpan Nama dapat membatalkan rename yang baru tersimpan.
  const sumberBasi = loadError != null && users.length > 0;
  const aksiTerkunci = sumberBasi || isLoading;

  // B-486: token urutan muat detail (pola yang sama seperti
  // providerDetailsReqRef B-446 / allowedReqRef APIKeys). Tanpa
  // penjaga ini, membuka pengguna A lalu B dengan cepat membuat
  // respons A yang tiba TERAKHIR menimpa drawer B — dan tombol
  // "Simpan Peran" di drawer menulis peran ke pengguna yang salah.
  const detailReqRef = useRef(0);

  const openDetail = async (id: string) => {
    // Pertahanan lapis kedua di belakang tombol Kelola nonaktif.
    if (aksiTerkunci) return;
    const reqId = ++detailReqRef.current;
    setDetailUserId(id);
    setDetail(null);
    setDetailError(null);
    setGalatKelolaNama(null);
    setGalatKelolaSandi(null);
    const u = users.find((x) => x.id === id);
    if (u) setRenameName(u.display_name || '');
    try {
      const res = await api.users.get(id);
      if (detailReqRef.current !== reqId) return;
      const roles = res.roles || res.user?.roles || [];
      setDetail({ roles, permissions: res.permissions || [] });
      setPeranDetail(roles.includes('Admin') ? 'admin' : 'user');
    } catch (err) {
      if (detailReqRef.current !== reqId) return;
      const pesan = err instanceof Error ? err.message : String(err);
      setDetailError(pesan);
      toast.error('Gagal memuat detail pengguna: ' + pesan);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (membuatPengguna) return;
    // B-1020: Email & Nama Tampilan wajib kini divalidasi per-field
    // lebih dulu (kosong + format email), sejajar pemeriksaan sandi
    // di bawah — submit tidak sah tidak memanggil API.
    const emailTrim = newUser.email.trim();
    const galatEmail = !emailTrim
      ? 'Email wajib diisi.'
      : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim)
        ? 'Format email tidak valid.'
        : null;
    const galatNama = newUser.name.trim() ? null : 'Nama tampilan wajib diisi.';
    setGalatEmailBaru(galatEmail);
    setGalatNamaBaru(galatNama);
    if (galatEmail || galatNama) {
      toast.error(galatEmail ?? galatNama ?? 'Periksa kembali formulir.', 'Data Pengguna Tidak Lengkap');
      return;
    }
    // Validasi kata sandi mencerminkan kebijakan server persis (audit3
    // V-FF-12): form ini dulu TANPA validasi sama sekali, jadi sandi lemah
    // baru ditolak server sesudah submit. Spasi tepi ditolak eksplisit
    // (V-FF-13) karena nilai dikirim mentah apa adanya.
    const galatSandi =
      validasiSpasiTepiKataSandi(newUser.password) ?? validasiPassword(newUser.password);
    if (galatSandi) {
      setGalatSandiBaru(galatSandi);
      toast.error(galatSandi, 'Kata Sandi Tidak Memenuhi Kebijakan');
      return;
    }
    setGalatSandiBaru(null);
    setMembuatPengguna(true);
    try {
      await api.users.create({
        email: newUser.email.trim(),
        name: newUser.name.trim(),
        password: newUser.password,
        must_change_password: true,
        role: newUser.role,
      });
      setIsCreateOpen(false);
      setNewUser({ email: '', name: '', password: '', role: 'user' });
      toast.success(
        newUser.role === 'admin'
          ? 'Pengguna admin baru berhasil dibuat. Ia wajib ganti kata sandi saat masuk pertama.'
          : 'Pengguna biasa baru berhasil dibuat (tanpa akses admin). Ia wajib ganti kata sandi saat masuk pertama.',
        'Pengguna Dibuat'
      );
      void loadAll();
    } catch (err) {
      toast.error('Gagal membuat pengguna: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setMembuatPengguna(false);
    }
  };

  const handleStatus = async (u: User, status: 'active' | 'disabled' | 'locked') => {
    // Pertahanan lapis kedua di belakang tombol yang nonaktif.
    if (aksiTerkunci) return;
    // B-1090 (Putaran #21 K-01): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1049/B-1072 — ubah status kedua selagi
    // konfirmasi/update pertama berjalan tidak membuka konfirmasi
    // tandingan dan tidak menerbitkan PUT kedua.
    if (mengubahStatusIdRef.current !== null) return;
    mengubahStatusIdRef.current = u.id;
    setMengubahStatusId(u.id);
    try {
      const ok = await confirmModal({
        title: status === 'active' ? 'Aktifkan Pengguna?' : 'Nonaktifkan Pengguna?',
        message: `${u.email} akan diubah statusnya menjadi ${labelStatusPengguna(status)}.`,
        confirmText: status === 'active' ? 'Ya, Aktifkan' : 'Ya, Nonaktifkan',
        danger: status !== 'active',
      });
      if (!ok) return;
      await api.users.update(u.id, { status });
      toast.success(`Status ${u.email} menjadi ${labelStatusPengguna(status)}.`, 'Status Pengguna Diubah');
      void loadAll();
    } catch (err) {
      toast.error('Gagal mengubah status: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      mengubahStatusIdRef.current = null;
      setMengubahStatusId(null);
    }
  };

  const handleDelete = async (u: User) => {
    // B-715 (Fase 36): hapus pengguna adalah tulis destruktif
    // atas daftar basi — Fase 35 hanya membekukan tombol status.
    if (aksiTerkunci) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1049 — hapus kedua selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua.
    if (menghapusPenggunaIdRef.current !== null) return;
    menghapusPenggunaIdRef.current = u.id;
    setMenghapusPenggunaId(u.id);
    try {
      const ok = await confirmModal({
        title: 'Hapus Pengguna?',
        message: `Hapus ${u.email} secara permanen? Akun sendiri dan admin aktif terakhir dilindungi backend.`,
        confirmText: 'Ya, Hapus',
        danger: true,
      });
      if (!ok) return;
      await api.users.delete(u.id);
      toast.success(`${u.email} dihapus.`, 'Pengguna Dihapus');
      void loadAll();
    } catch (err) {
      toast.error('Gagal menghapus: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      menghapusPenggunaIdRef.current = null;
      setMenghapusPenggunaId(null);
    }
  };

  const handleForceReset = async (u: User) => {
    // B-715: aksi drawer Kelola atas objek dari daftar basi —
    // akar yang sama dengan Cabut Sesi (W4-K4).
    if (aksiTerkunci) return;
    if (!resetPw || resetPw.userId !== u.id || !resetPw.temp) {
      setGalatKelolaSandi('Kata sandi sementara wajib diisi.');
      toast.error('Kata sandi sementara wajib diisi.', 'Data Pengguna Tidak Lengkap');
      return;
    }
    // Audit3 V-FF-13: versi lama memvalidasi nilai yang SUDAH di-trim
    // (min 8) lalu mengirim nilai MENTAH — sandi berspasi tepi lolos dan
    // tersimpan apa adanya, tak akan pernah cocok saat diketik ulang.
    // Kini nilai mentah yang dinilai, dengan kebijakan server yang sama
    // (min 12 + kelas karakter), dan spasi tepi ditolak secara eksplisit.
    const galatSandi =
      validasiSpasiTepiKataSandi(resetPw.temp) ?? validasiPassword(resetPw.temp);
    if (galatSandi) {
      setGalatKelolaSandi(galatSandi);
      toast.error(galatSandi, 'Kata Sandi Tidak Memenuhi Kebijakan');
      return;
    }
    setGalatKelolaSandi(null);
    // B-1049: lapis 1 — reset kedua selagi konfirmasi/ reset pertama
    // berjalan ditolak; pending dipasang SEBELUM konfirmasi agar
    // tombol nonaktif selama dialog terbuka maupun API berjalan.
    if (meresetSandiRef.current) return;
    meresetSandiRef.current = true;
    setMeresetSandi(true);
    try {
      const ok = await confirmModal({
        title: 'Setel Ulang Kata Sandi Paksa?',
        message: `Kata sandi ${u.email} diganti dan seluruh sesinya dicabut.`,
        confirmText: 'Ya, Setel Ulang',
        danger: true,
      });
      if (!ok) return;
      await api.users.forceResetPassword(u.id, resetPw.temp);
      toast.success('Kata sandi disetel ulang, sesi dicabut. Sampaikan kata sandi sementara lewat jalur aman.', 'Kata Sandi Disetel Ulang');
      setResetPw(null);
      // FE-27: muat ulang daftar — tanpa ini baris pengguna basi
      // (must_change_password hasil reset tidak tampil sampai segarkan
      // manual), tidak seperti mutasi lain yang memanggil loadAll.
      await loadAll();
    } catch (err) {
      toast.error('Gagal menyetel ulang: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      meresetSandiRef.current = false;
      setMeresetSandi(false);
    }
  };

  // sedangTerkunci: akun terkunci admin (status locked) ATAU terkunci
  // sementara oleh mekanisme brute force (locked_until masih di masa
  // depan walau status active). Hanya akun seperti ini yang menampilkan
  // tombol Buka Kunci (audit3 B-076).
  // Peran ditampilkan dari data backend (B-102): is_admin adalah sumbernya,
  // roles adalah cadangannya. Sebelumnya badge "Admin" ditulis mati untuk
  // semua baris.
  const adalahAdmin = (u: User) => u.is_admin ?? (u.roles?.includes('Admin') ?? false);

  const sedangTerkunci = (u: User) =>
    u.status === 'locked' || (!!u.locked_until && new Date(u.locked_until).getTime() > sekarang);

  const handleUnlock = async (u: User) => {
    // B-715: buka kunci atas daftar basi ditolak di handler.
    if (aksiTerkunci) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1049 — buka-kunci kedua selagi
    // konfirmasi/unlock pertama berjalan tidak membuka konfirmasi
    // tandingan dan tidak menerbitkan unlock kedua.
    if (membukaKunciIdRef.current !== null) return;
    membukaKunciIdRef.current = u.id;
    setMembukaKunciId(u.id);
    try {
      const ok = await confirmModal({
        title: 'Buka Kunci Pengguna?',
        message: `Kunci masuk ${u.email} dibuka: penghitung gagal masuk dinolkan dan masa kunci sementara dihapus.`,
        confirmText: 'Ya, Buka Kunci',
      });
      if (!ok) return;
      await api.users.unlock(u.id);
      toast.success(`Kunci ${u.email} dibuka.`, 'Kunci Masuk Dibuka');
      void loadAll();
    } catch (err) {
      toast.error('Gagal membuka kunci: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      membukaKunciIdRef.current = null;
      setMembukaKunciId(null);
    }
  };

  const handleRevokeSessions = async (u: User) => {
    // B-715: cabut sesi atas daftar basi ditolak di handler.
    if (aksiTerkunci) return;
    // B-1049: lapis 1 + pending, pola yang sama dengan Reset Sandi.
    if (mencabutSesiRef.current) return;
    mencabutSesiRef.current = true;
    setMencabutSesi(true);
    try {
      const ok = await confirmModal({
        title: 'Cabut Semua Sesi?',
        message: `Seluruh sesi masuk ${u.email} dicabut, termasuk milik Anda bila itu akun Anda.`,
        confirmText: 'Ya, Cabut',
        danger: true,
      });
      if (!ok) return;
      const res = await api.users.revokeSessions(u.id);
      toast.success(`${res.count} sesi dicabut.`, 'Sesi Dicabut');
    } catch (err) {
      toast.error('Gagal mencabut sesi: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      mencabutSesiRef.current = false;
      setMencabutSesi(false);
    }
  };

  const statusVariant = (s: string) => (s === 'active' ? 'success' : s === 'locked' ? 'error' : 'neutral');

  // B-1053 (Putaran #19 K-12): penjaga perubahan belum tersimpan
  // drawer Kelola — nama/peran yang diubah atau sandi sementara
  // yang diketik tetapi belum disimpan membuat drawer KOTOR;
  // menutupnya (klik luar/Tutup — jalur Esc dibuang oleh B-1522)
  // wajib konfirmasi buang lewat
  // penjaga bersama. Sesudah Simpan Nama/Peran berhasil, sumber
  // pembandingnya (daftar pengguna / detail) ikut berubah sehingga
  // keadaan kembali bersih dengan sendirinya.
  const penggunaDetail = users.find((x) => x.id === detailUserId) ?? null;
  const kelolaKotor =
    detailUserId !== null &&
    ((penggunaDetail !== null && renameName !== (penggunaDetail.display_name || '')) ||
      (detail !== null &&
        peranDetail !== (detail.roles.includes('Admin') ? 'admin' : 'user')) ||
      (resetPw !== null && resetPw.userId === detailUserId && resetPw.temp !== ''));
  const tutupDetail = () => {
    setDetailUserId(null);
    setDetail(null);
    setResetPw(null);
  };
  const mintaTutupDetail = usePenjagaPerubahan(confirmModal, kelolaKotor);

  // B-1234 (Putaran Bersih UI/UX #27): daftarkan kedua draf halaman
  // ini ke penjaga navigasi global — penjaga tutup lokal saja tidak
  // menahan navigasi eksternal (Kembali/hash/navigate App).
  // (1) Form buat pengguna: selama drawer buat terbuka, kotor =
  // newUser berbeda dari bentuk awal kosongnya (perbandingan potret
  // JSON, pola drawer lain di repo).
  useDaftarkanPemeriksaKotor(
    isCreateOpen,
    JSON.stringify(newUser) !==
      JSON.stringify({ email: '', name: '', password: '', role: 'user' }),
  );
  // (2) Drawer detail/kelola: selama detail terbuka, pakai
  // kelolaKotor yang sudah ada (ia sendiri sudah bergating
  // detailUserId !== null).
  useDaftarkanPemeriksaKotor(detailUserId !== null, kelolaKotor);
  // B-1901: tutup lokal drawer Tambah Pengguna berpenjaga draf
  // (sebelumnya onClose polos membuang isian tanpa konfirmasi).
  const mintaTutupBuat = usePenjagaPerubahan(
    confirmModal,
    JSON.stringify(newUser) !==
      JSON.stringify({ email: '', name: '', password: '', role: 'user' }),
  );
  // PR-8 (Blacksmith P2): "Buang Perubahan" wajib benar-benar
  // membuang — sebelumnya drawer hanya ditutup sehingga isian,
  // toggle lihat sandi, dan galat field muncul lagi utuh saat
  // drawer dibuka ulang.
  const tutupBuat = () => {
    setIsCreateOpen(false);
    setNewUser({ email: '', name: '', password: '', role: 'user' });
    setShowNewUserPassword(false);
    setGalatEmailBaru(null);
    setGalatNamaBaru(null);
    setGalatSandiBaru(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        description="Kelola akun yang dapat masuk ke panel ini, termasuk peran admin dan pencabutan sesi."
        actions={
          <Button variant="primary" size="sm" onClick={() => setIsCreateOpen(true)} icon={<Plus className="w-4 h-4" />} className="w-full sm:w-auto justify-center">
            Tambah Pengguna
          </Button>
        }
      />

      {daftarTerpotong && <PeringatanDaftarTerpotong sumber="pengguna" className="mb-4" />}

      {loadError && (
        <div className="mb-4">
          <QueryError message={loadError} onRetry={() => void loadAll()} />
        </div>
      )}

      {/* B-668: penanda "data terakhir" persisten standar B-650 —
          QueryError di atas tidak menyatakan daftar pengguna di
          bawahnya adalah data terakhir saat muat ulang gagal. */}
      {loadError != null && users.length > 0 && <PenandaDataTerakhir />}

      {isLoading && users.length === 0 ? (
        /* Loading skeleton — tabel minimalis (Item 4.2) */
        <Card className="overflow-hidden">
          <div className="animate-pulse divide-y divide-border">
            {[...Array(3)].map((_, idx) => (
              <div key={idx} className="flex items-center gap-4 px-4 py-3">
                <Skeleton className="w-8 h-8 rounded-full flex-shrink-0" />
                <div className="flex-1 space-y-1.5 min-w-0">
                  <Skeleton className="h-3.5 w-1/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
                <Skeleton className="h-5 w-14 flex-shrink-0" />
                <Skeleton className="h-5 w-16 flex-shrink-0" />
                <Skeleton className="h-7 w-20 flex-shrink-0" />
              </div>
            ))}
          </div>
        </Card>
      ) : keadaanMuat({ memuat: isLoading, gagal: loadError != null, jumlah: users.length }) === 'gagal' ? (
        // B-408: muatan gagal — daftar kosong berarti belum
        // terukur, bukan "belum ada pengguna". QueryError di atas
        // membawa rincian + coba lagi.
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title="Pengguna Belum Dapat Dimuat"
          description="Daftar pengguna belum terukur karena muatan gagal. Gunakan tombol coba lagi di pesan galat di atas."
        />
      ) : users.length === 0 ? (
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title="Belum Ada Pengguna Terdaftar"
          description="Tambahkan akun administrator baru untuk mengelola Route-X AI Gateway."
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsCreateOpen(true)}
              icon={<Plus className="w-4 h-4" />}
              className="h-9 px-4 text-xs font-semibold"
            >
              Tambah Pengguna Pertama
            </Button>
          }
        />
      ) : (
        <>
        {/* Tabel akun — hanya tampil dari sm ke atas; di bawah itu
            daftar kartu mobile di bawah mengambil alih (Fase 3 P5).
            B-1856 (keputusan Arpay 9 Des 2026): tabel kini dibungkus
            panel samar standar daftar baris — membalik penyimpangan
            sadar W3-24 (dulu tabel berdiri di latar halaman tanpa
            pembungkus dan kepala tabel tanpa latar). Kartu mobile
            tidak diubah. */}
        <div className="hidden sm:block bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
          <DataTableShell>
              <thead>
                <tr className="border-b border-border">
                  <th className={kelasSelKepala}>Pengguna</th>
                  <th className={`${kelasSelKepala} hidden sm:table-cell`}>Peran</th>
                  <th className={kelasSelKepala}>Status</th>
                  <th className={`${kelasSelKepala} hidden md:table-cell`}>Keterangan</th>
                  <th className={kelasSelKepalaKanan}>Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-bg-surface-2/40 transition-colors">
                    {/* Avatar + Nama + Email */}
                    <td className={kelasSelIsi}>
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-accent/15 border border-accent/20 flex items-center justify-center flex-shrink-0">
                          <span className="text-xs font-bold text-accent-text">
                            {(u.display_name || u.email).charAt(0).toUpperCase()}
                          </span>
                        </div>
                        <div className="min-w-0 max-w-20 sm:max-w-none">
                          {/* B-1063: title nilai penuh pada nama & email
                              terpotong (pola B-890/B-963); email PENUH
                              juga tampil di drawer Kelola Pengguna. */}
                          <p className="font-semibold text-text-primary truncate" title={u.display_name || undefined}>{u.display_name}</p>
                          <p className="text-[11px] text-text-muted font-mono truncate" title={u.email}>{u.email}</p>
                        </div>
                      </div>
                    </td>
                    {/* Role */}
                    <td className={`${kelasSelIsi} hidden sm:table-cell`}>
                      {adalahAdmin(u) ? (
                        <Badge variant="lime" className="text-[11px] font-mono px-2 py-0.5 flex items-center gap-1 w-fit">
                          <Shield className="w-3 h-3" /> Admin
                        </Badge>
                      ) : (
                        <Badge variant="neutral" className="text-[11px] font-mono px-2 py-0.5 flex items-center gap-1 w-fit">
                          <Shield className="w-3 h-3" /> {labelPeran('User')}
                        </Badge>
                      )}
                    </td>
                    {/* Status */}
                    <td className={kelasSelIsi}>
                      <Badge variant={statusVariant(u.status)}>{labelStatusPengguna(u.status)}</Badge>
                    </td>
                    {/* Keterangan */}
                    <td className={`${kelasSelIsi} hidden md:table-cell`}>
                      {u.must_change_password ? (
                        <span className="text-[11px] text-amber-300">Wajib ganti kata sandi</span>
                      ) : sedangTerkunci(u) && u.status !== 'locked' ? (
                        <span className="text-[11px] text-amber-300">Terkunci sementara (gagal masuk)</span>
                      ) : (
                        <span className="text-[11px] text-text-muted">—</span>
                      )}
                    </td>
                    {/* Aksi */}
                    <td className={kelasSelIsi}>
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void openDetail(u.id)}
                          disabled={aksiTerkunci}
                          icon={<UserCheck className="w-3.5 h-3.5" />}
                          className="text-xs"
                        >
                          Kelola
                        </Button>
                        {sedangTerkunci(u) && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleUnlock(u)}
                            disabled={aksiTerkunci}
                            isLoading={membukaKunciId === u.id}
                            icon={<LockOpen className="w-3.5 h-3.5" />}
                            className="text-xs"
                          >
                            Buka Kunci
                          </Button>
                        )}
                        {/* FE-27: "Aktifkan" hanya untuk disabled. Akun
                            locked tidak menampilkannya — SetStatus tidak
                            membersihkan locked_until, jadi mengaktifkan
                            akun terkunci adalah aksi semu; jalurnya
                            "Buka Kunci" di atas. */}
                        {u.status === 'active' ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleStatus(u, 'disabled')}
                            disabled={aksiTerkunci}
                            isLoading={mengubahStatusId === u.id}
                            className="text-xs hidden sm:inline-flex"
                          >
                            Nonaktifkan
                          </Button>
                        ) : u.status === 'disabled' ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleStatus(u, 'active')}
                            disabled={aksiTerkunci}
                            isLoading={mengubahStatusId === u.id}
                            className="text-xs hidden sm:inline-flex"
                          >
                            Aktifkan
                          </Button>
                        ) : null}
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleDelete(u)}
                          disabled={aksiTerkunci}
                          isLoading={menghapusPenggunaId === u.id}
                          icon={<Trash2 className="w-3.5 h-3.5 text-status-error/80" aria-hidden="true" />}
                          className="text-xs text-status-error/80 border-status-error/20 hover:bg-status-error/10 hover:text-status-error min-w-[44px] sm:min-w-0"
                          title="Hapus pengguna"
                          aria-label={`Hapus pengguna ${u.email}`}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
          </DataTableShell>
        </div>
        {/* Daftar kartu mobile (<sm): email utuh dan seluruh aksi tersedia —
            tabel memotong keduanya di viewport kecil (Fase 3 P5). */}
        <div className="sm:hidden space-y-3">
          {users.map((u) => (
            <Card key={u.id} bodyClassName="p-3 sm:p-5 space-y-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-accent/15 border border-accent/20 flex items-center justify-center flex-shrink-0">
                  <span className="text-xs font-bold text-accent-text">
                    {(u.display_name || u.email).charAt(0).toUpperCase()}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-text-primary text-sm truncate" title={u.display_name || undefined}>{u.display_name}</p>
                  <p className="text-[11px] text-text-muted font-mono break-all">{u.email}</p>
                </div>
                <Badge variant={statusVariant(u.status)}>{labelStatusPengguna(u.status)}</Badge>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {adalahAdmin(u) ? (
                  <Badge variant="lime" className="text-[11px] font-mono px-2 py-0.5 flex items-center gap-1 w-fit">
                    <Shield className="w-3 h-3" /> Admin
                  </Badge>
                ) : (
                  <Badge variant="neutral" className="text-[11px] font-mono px-2 py-0.5 flex items-center gap-1 w-fit">
                    <Shield className="w-3 h-3" /> {labelPeran('User')}
                  </Badge>
                )}
                {u.must_change_password && (
                  <span className="text-[11px] text-amber-300">Wajib ganti kata sandi</span>
                )}
                {sedangTerkunci(u) && u.status !== 'locked' && (
                  <span className="text-[11px] text-amber-300">Terkunci sementara (gagal masuk)</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void openDetail(u.id)}
                  disabled={aksiTerkunci}
                  icon={<UserCheck className="w-3.5 h-3.5" />}
                  className="text-xs flex-1 min-h-[44px]"
                >
                  Kelola
                </Button>
                {sedangTerkunci(u) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleUnlock(u)}
                    disabled={aksiTerkunci}
                    isLoading={membukaKunciId === u.id}
                    icon={<LockOpen className="w-3.5 h-3.5" />}
                    className="text-xs flex-1 min-h-[44px]"
                  >
                    Buka Kunci
                  </Button>
                )}
                {u.status === 'active' ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleStatus(u, 'disabled')}
                    disabled={aksiTerkunci}
                    isLoading={mengubahStatusId === u.id}
                    className="text-xs flex-1 min-h-[44px]"
                  >
                    Nonaktifkan
                  </Button>
                ) : u.status === 'disabled' ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleStatus(u, 'active')}
                    disabled={aksiTerkunci}
                    isLoading={mengubahStatusId === u.id}
                    className="text-xs flex-1 min-h-[44px]"
                  >
                    Aktifkan
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleDelete(u)}
                  disabled={aksiTerkunci}
                  isLoading={menghapusPenggunaId === u.id}
                  icon={<Trash2 className="w-3.5 h-3.5 text-status-error/80" aria-hidden="true" />}
                  className="text-xs text-status-error/80 border-status-error/20 hover:bg-status-error/10 hover:text-status-error min-h-[44px] min-w-[44px] sm:min-w-0"
                  title="Hapus pengguna"
                  aria-label={`Hapus pengguna ${u.email}`}
                />
              </div>
            </Card>
          ))}
        </div>
        </>
      )}

      <Drawer
        isOpen={isCreateOpen}
        onClose={() => void mintaTutupBuat(tutupBuat)}
        title="Tambah Pengguna"
        footer={
          <>
            <Button variant="ghost" onClick={() => void mintaTutupBuat(tutupBuat)}>
              Batal
            </Button>
            <Button variant="primary" type="submit" form="create-user-form" disabled={membuatPengguna} isLoading={membuatPengguna}>
              Simpan Pengguna
            </Button>
          </>
        }
      >
        <form id="create-user-form" noValidate onSubmit={handleCreate} className="space-y-4 text-xs">
          <div>
            <label htmlFor="new-user-email" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">Email *</label>
            <input
              id="new-user-email"
              type="email"
              required
              autoComplete="off"
              value={newUser.email}
              onChange={(e) => {
                setNewUser({ ...newUser, email: e.target.value });
                if (galatEmailBaru) setGalatEmailBaru(null);
              }}
              aria-invalid={galatEmailBaru ? true : undefined}
              aria-describedby={galatEmailBaru ? 'new-user-email-galat' : undefined}
              className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
            />
            {galatEmailBaru && (
              <GalatField id="new-user-email-galat" className="text-[11px] text-status-error mt-1.5">
                {galatEmailBaru}
              </GalatField>
            )}
          </div>
          <div>
            <label htmlFor="new-user-name" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">Nama Tampilan *</label>
            <input
              id="new-user-name"
              type="text"
              required
              autoComplete="off"
              value={newUser.name}
              onChange={(e) => {
                setNewUser({ ...newUser, name: e.target.value });
                if (galatNamaBaru) setGalatNamaBaru(null);
              }}
              aria-invalid={galatNamaBaru ? true : undefined}
              aria-describedby={galatNamaBaru ? 'new-user-name-galat' : undefined}
              className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
            />
            {galatNamaBaru && (
              <GalatField id="new-user-name-galat" className="text-[11px] text-status-error mt-1.5">
                {galatNamaBaru}
              </GalatField>
            )}
          </div>
          <div>
            <label htmlFor="new-user-password" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">Kata Sandi Awal *</label>
            <div className="relative">
              <input
                id="new-user-password"
                type={showNewUserPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={newUser.password}
                onChange={(e) => {
                  setNewUser({ ...newUser, password: e.target.value });
                  if (galatSandiBaru) setGalatSandiBaru(null);
                }}
                aria-invalid={galatSandiBaru ? true : undefined}
                aria-describedby={galatSandiBaru ? 'new-user-password-galat' : undefined}
                // Ronde 1 Neon PR #83: pr-14 ponsel agar hitbox tombol
                // mata (44px + right-2 = 52px) tidak menimpa area teks;
                // desktop tetap pr-10 (tombol 28px + right-2 = 36px).
                className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] pr-14 sm:pr-10 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={() => setShowNewUserPassword(!showNewUserPassword)}
                aria-pressed={showNewUserPassword}
                // B-1864: samakan ke pola keluarga B-1833 (44px ponsel /
                // 28px desktop); right-2 + p-1.5 dipertahankan — area
                // sentuh membesar, ikon 16px tetap terpusat.
                className="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-white p-1.5 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 inline-flex items-center justify-center cursor-pointer"
                aria-label={showNewUserPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
              >
                {showNewUserPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
            {galatSandiBaru && (
              <GalatField id="new-user-password-galat" className="text-[11px] text-status-error mt-1.5">
                {galatSandiBaru}
              </GalatField>
            )}
            <p className="text-[11px] text-text-muted mt-1.5">
              Minimal 12 karakter dan memuat minimal 2 dari: huruf, angka, simbol. Tanpa spasi di awal/akhir.
            </p>
          </div>
          <div>
            <Select
              id="new-user-role"
              label="Peran"
              value={newUser.role}
              onChange={(val) => setNewUser({ ...newUser, role: val as 'admin' | 'user' })}
              options={[
                { value: 'user', label: 'Pengguna Biasa — tanpa akses admin' },
                { value: 'admin', label: 'Admin — akses penuh' },
              ]}
            />
            <p className="text-[11px] text-text-muted mt-1.5">
              Bawaan pengguna biasa. Pilih Admin hanya untuk akun yang memang harus mengelola gateway.
            </p>
          </div>
        </form>
      </Drawer>

      <Drawer
        isOpen={detailUserId !== null}
        onClose={() => void mintaTutupDetail(tutupDetail)}
        title="Kelola Pengguna"
        lebar="lebar"
        footer={
          <Button variant="ghost" onClick={() => void mintaTutupDetail(tutupDetail)}>
            Tutup
          </Button>
        }
      >
        {!detail && detailError ? (
          <div className="py-6 text-center space-y-3">
            <p role="alert" className="text-xs text-red-400">
              Detail pengguna belum dapat dimuat: {detailError}
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => detailUserId && void openDetail(detailUserId)}
            >
              Coba Lagi
            </Button>
          </div>
        ) : !detail ? (
          <p className="text-xs text-text-muted py-6 text-center">Memuat detail…</p>
        ) : (
          <div className="space-y-5 text-xs">
            {/* B-1063: email PENUH di drawer detail — di tabel desktop
                email terpotong dan drawer ini sebelumnya tidak
                merender email sama sekali, jadi pada lebar desktop
                tidak ada jalur membaca email utuh (pola permukaan
                detail B-963; kartu mobile sudah break-all). */}
            <div>
              <span className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1">Email</span>
              <p className="font-mono text-xs text-text-primary break-all">
                {users.find((x) => x.id === detailUserId)?.email ?? '—'}
              </p>
            </div>

            <div className="flex items-center justify-between p-3 bg-bg-surface-2 border border-border rounded-nav">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-accent-text" />
                <span className="text-text-primary font-semibold">Tingkat Akses</span>
              </div>
              {detail.roles.includes('Admin') ? (
                <Badge variant="lime" className="font-mono">Administrator Penuh</Badge>
              ) : (
                <Badge variant="neutral" className="font-mono">Pengguna Biasa</Badge>
              )}
            </div>

            <div>
              <span className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-2">Ubah Peran:</span>
              <div className="flex gap-2">
                <Select
                  aria-label="Peran pengguna"
                  value={peranDetail}
                  onChange={(val) => setPeranDetail(val as 'admin' | 'user')}
                  options={[
                    { value: 'user', label: 'Pengguna Biasa — tanpa akses admin' },
                    { value: 'admin', label: 'Admin — akses penuh' },
                  ]}
                  className="flex-1"
                />
                <Button
                  variant="secondary"
                  disabled={aksiTerkunci}
                  isLoading={menyimpanPeran}
                  onClick={() => {
                    if (aksiTerkunci || menyimpanPeran) return;
                    if (!detailUserId) return;
                    setMenyimpanPeran(true);
                    void api.users.update(detailUserId, { role: peranDetail }).then(() => {
                      toast.success('Peran diperbarui.', 'Peran Diperbarui');
                      setDetail({
                        roles: peranDetail === 'admin' ? ['Admin'] : ['User'],
                        permissions: peranDetail === 'admin' ? ['*'] : [],
                      });
                      void loadAll();
                    }).catch((err) => {
                      toast.error('Gagal mengubah peran: ' + (err instanceof Error ? err.message : String(err)));
                    }).finally(() => {
                      setMenyimpanPeran(false);
                    });
                  }}
                >
                  Simpan Peran
                </Button>
              </div>
              <p className="mt-1.5 text-[11px] text-text-muted">Perubahan berlaku pada permintaan berikutnya dari sesi pengguna itu. Peran akun sendiri tidak bisa diturunkan.</p>
            </div>

            <div className="pt-3 border-t border-border">
              <div className="flex items-center gap-1.5 text-text-muted text-[11px] font-medium uppercase tracking-wider mb-2">
                <Pencil className="w-3.5 h-3.5 text-accent-text" />
                <span>Ubah Nama Tampilan: *</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  aria-label="Nama tampilan baru"
                  aria-required={true}
                  placeholder="Nama tampilan baru"
                  value={renameName}
                  onChange={(e) => {
                    setRenameName(e.target.value);
                    if (galatKelolaNama) setGalatKelolaNama(null);
                  }}
                  aria-invalid={galatKelolaNama ? true : undefined}
                  aria-describedby={galatKelolaNama ? 'kelola-nama-galat' : undefined}
                  // B-1708-A4 (ronde 1 Neon): input Kelola Pengguna ikut
                  // pola lantai formulir seperti 3 input Tambah Pengguna.
                  className="flex-1 px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
                />
                <Button
                  variant="secondary"
                  disabled={aksiTerkunci}
                  isLoading={menyimpanNama}
                  onClick={() => {
                    if (aksiTerkunci || menyimpanNama) return;
                    const name = renameName.trim();
                    if (!name || !detailUserId) {
                      setGalatKelolaNama('Nama tampilan baru wajib diisi.');
                      toast.error('Nama tampilan baru wajib diisi.', 'Data Pengguna Tidak Lengkap');
                      return;
                    }
                    setGalatKelolaNama(null);
                    setMenyimpanNama(true);
                    void api.users.update(detailUserId, { name }).then(() => {
                      toast.success('Nama tampilan diperbarui.', 'Nama Tampilan Diperbarui');
                      void loadAll();
                    }).catch((err) => {
                      toast.error('Gagal mengubah nama: ' + (err instanceof Error ? err.message : String(err)));
                    }).finally(() => {
                      setMenyimpanNama(false);
                    });
                  }}
                >
                  Simpan Nama
                </Button>
              </div>
              {galatKelolaNama && (
                <GalatField id="kelola-nama-galat" className="text-[11px] text-status-error mt-1.5">
                  {galatKelolaNama}
                </GalatField>
              )}
            </div>

            <div className="pt-3 border-t border-border">
              <span className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-2">Setel Ulang Kata Sandi Paksa *</span>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <input
                    type={showResetPassword ? 'text' : 'password'}
                    aria-label="Kata sandi sementara"
                    aria-required={true}
                    autoComplete="new-password"
                    placeholder="Sandi baru"
                    value={resetPw?.userId === detailUserId ? resetPw.temp : ''}
                    onChange={(e) => {
                      setResetPw({ userId: detailUserId as string, temp: e.target.value });
                      if (galatKelolaSandi) setGalatKelolaSandi(null);
                    }}
                    aria-invalid={galatKelolaSandi ? true : undefined}
                    aria-describedby={galatKelolaSandi ? 'kelola-sandi-galat' : undefined}
                    // B-1708-A4 (ronde 1 Neon): lantai formulir — tanpa
                    // ini input hanya 39,3px/34px dan tombol mata
                    // melenceng 2,35px dari sumbu tengah input.
                    // Ronde 1 Neon PR #83: pr-14 ponsel agar hitbox tombol
                    // mata (44px + right-2 = 52px) tidak menimpa area
                    // teks; desktop tetap pr-10 (28px + right-2 = 36px).
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] pr-14 sm:pr-10 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPassword(!showResetPassword)}
                    aria-pressed={showResetPassword}
                    // B-1864: samakan ke pola keluarga B-1833 (44px ponsel /
                    // 28px desktop); right-2 + p-1.5 dipertahankan — area
                    // sentuh membesar, ikon 16px tetap terpusat.
                    // Ronde 1 Neon PR #83: cursor-pointer + aria-hidden
                    // pada ikon, samakan dengan tombol mata Tambah Pengguna.
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-white p-1.5 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 inline-flex items-center justify-center cursor-pointer"
                    aria-label={showResetPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                  >
                    {showResetPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                  </button>
                </div>
                <Button variant="secondary" disabled={aksiTerkunci || meresetSandi} isLoading={meresetSandi} onClick={() => { const u = users.find((x) => x.id === detailUserId); if (u) void handleForceReset(u); }} icon={<KeyRound className="w-3.5 h-3.5" />}>
                  Setel Ulang
                </Button>
              </div>
              {galatKelolaSandi && (
                <GalatField id="kelola-sandi-galat" className="text-[11px] text-status-error mt-1.5">
                  {galatKelolaSandi}
                </GalatField>
              )}
              <p className="mt-1.5 text-[11px] text-text-muted">Mengirim kata sandi baru dan mencabut seluruh sesi masuk pengguna. Kebijakan: minimal 12 karakter, minimal 2 dari huruf/angka/simbol, tanpa spasi di awal/akhir.</p>
            </div>

            <div className="pt-3 border-t border-border flex items-center justify-between">
              <span className="text-text-secondary">Cabut seluruh sesi masuk pengguna ini.</span>
              <Button variant="secondary" disabled={aksiTerkunci || mencabutSesi} isLoading={mencabutSesi} onClick={() => { const u = users.find((x) => x.id === detailUserId); if (u) void handleRevokeSessions(u); }} icon={<LogOut className="w-3.5 h-3.5" />}>
                Cabut Sesi
              </Button>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
