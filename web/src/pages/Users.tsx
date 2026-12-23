import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { User } from '../types';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/common/PageHeader';
import { Users, Plus, RefreshCw } from 'lucide-react';
import { KpiStrip } from '../components/common/KpiStrip';
import { SelKpi } from '../components/common/SelKpi';
import { kelasPanelDaftar } from '../components/common/kelasDaftar';
import { useToast } from '../context/ToastContext';
import { PeringatanDaftarTerpotong } from '../components/common/PeringatanDaftarTerpotong';
import { QueryError } from '../components/common/QueryError';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import { keadaanMuat } from '../lib/keadaanMuat';
import { usePenjagaPerubahan } from '../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../lib/useDaftarkanPemeriksaKotor';
import { labelStatusPengguna } from '../lib/labelStatus';
import { kunciGalatPassword } from '../utils/password';
import { getErrorMessage, pesanGalatMentah } from '../utils/error';
import { TabelPengguna } from '../components/users/TabelPengguna';
import { DrawerBuatPengguna } from '../components/users/DrawerBuatPengguna';
import { DrawerDetailPengguna } from '../components/users/DrawerDetailPengguna';
import { adalahAdmin, sedangTerkunci } from '../components/users/keadaanPengguna';
import type { GalatTampil } from '../components/users/galat';
import type { FormPenggunaBaru } from '../components/users/DrawerBuatPengguna';
import { EmptyState } from '../components/common/EmptyState';
import { Skeleton } from '../components/common/Skeleton';
import { useBahasa } from '../lib/bahasa/BahasaProvider';

export const UsersPage: React.FC = () => {
  const { t, tJamak } = useBahasa();
  const teksGalat = (g: GalatTampil): string => ('kunci' in g ? t(g.kunci) : g.mentah);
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
  // Blacksmith ronde 4 PR #170: galat muat disimpan mentah
  // ({ galat }) dan diterjemahkan saat render (pola Settings) —
  // string hasil terjemahan membeku dalam bahasa saat gagal,
  // sehingga saklar bahasa meninggalkan pesan bahasa lama.
  const [loadError, setLoadError] = useState<{ galat: unknown } | null>(null);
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
  const [detailError, setDetailError] = useState<{ galat: unknown } | null>(null);
  const [newUser, setNewUser] = useState<FormPenggunaBaru>({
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
  const [galatSandiBaru, setGalatSandiBaru] = useState<GalatTampil | null>(null);
  // B-1020: galat validasi Email & Nama Tampilan form buat pengguna —
  // dua field wajib ini dulu tanpa pemeriksaan per-field sama sekali
  // (hanya sandi yang diperiksa), jadi kosong/format rusak lolos ke
  // API dan kembali hanya sebagai toast umum.
  const [galatEmailBaru, setGalatEmailBaru] = useState<GalatTampil | null>(null);
  const [galatNamaBaru, setGalatNamaBaru] = useState<GalatTampil | null>(null);
  const [galatKelolaNama, setGalatKelolaNama] = useState<GalatTampil | null>(null);
  const [galatKelolaSandi, setGalatKelolaSandi] = useState<GalatTampil | null>(null);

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
      setLoadError({ galat: err });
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
      setDetailError({ galat: err });
      toast.error(t('pengguna.gagalMuatDetail', { pesan: getErrorMessage(err) }));
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (membuatPengguna) return;
    // B-1020: Email & Nama Tampilan wajib kini divalidasi per-field
    // lebih dulu (kosong + format email), sejajar pemeriksaan sandi
    // di bawah — submit tidak sah tidak memanggil API.
    const emailTrim = newUser.email.trim();
    const galatEmail: GalatTampil | null = !emailTrim
      ? { kunci: 'pengguna.emailWajib' }
      : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim)
        ? { kunci: 'pengguna.formatEmailTidakValid' }
        : null;
    const galatNama: GalatTampil | null = newUser.name.trim()
      ? null
      : { kunci: 'pengguna.namaTampilanWajib' };
    setGalatEmailBaru(galatEmail);
    setGalatNamaBaru(galatNama);
    if (galatEmail || galatNama) {
      toast.error(
        galatEmail || galatNama ? teksGalat((galatEmail ?? galatNama) as GalatTampil) : t('pengguna.periksaFormulir'),
        t('pengguna.dataTidakLengkapJudul'),
      );
      return;
    }
    // Validasi kata sandi mencerminkan kebijakan server persis (audit3
    // V-FF-12): form ini dulu TANPA validasi sama sekali, jadi sandi lemah
    // baru ditolak server sesudah submit. Spasi tepi ditolak eksplisit
    // (V-FF-13) karena nilai dikirim mentah apa adanya.
    const kunciSandi =
      newUser.password !== newUser.password.trim()
        ? 'kataSandi.galatSpasiTepi'
        : kunciGalatPassword(newUser.password);
    if (kunciSandi) {
      setGalatSandiBaru({ kunci: kunciSandi });
      toast.error(t(kunciSandi), t('pengguna.sandiTidakMemenuhiKebijakanJudul'));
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
        newUser.role === 'admin' ? t('pengguna.adminBaruDibuat') : t('pengguna.biasaBaruDibuat'),
        t('pengguna.dibuatJudul')
      );
      void loadAll();
    } catch (err) {
      toast.error(t('pengguna.gagalMembuat', { pesan: pesanGalatMentah(err) }));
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
        title: status === 'active' ? t('pengguna.aktifkanJudul') : t('pengguna.nonaktifkanJudul'),
        message: t('pengguna.ubahStatusPesan', { email: u.email, status: labelStatusPengguna(status) }),
        confirmText: status === 'active' ? t('pengguna.yaAktifkan') : t('pengguna.yaNonaktifkan'),
        danger: status !== 'active',
      });
      if (!ok) return;
      await api.users.update(u.id, { status });
      toast.success(t('pengguna.statusMenjadi', { email: u.email, status: labelStatusPengguna(status) }), t('pengguna.statusDiubahJudul'));
      void loadAll();
    } catch (err) {
      toast.error(t('pengguna.gagalMengubahStatus', { pesan: pesanGalatMentah(err) }));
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
        title: t('pengguna.hapusJudul'),
        message: t('pengguna.hapusPesan', { email: u.email }),
        confirmText: t('pengguna.yaHapus'),
        danger: true,
      });
      if (!ok) return;
      await api.users.delete(u.id);
      toast.success(t('pengguna.dihapusPesan', { email: u.email }), t('pengguna.dihapusJudul'));
      // Hapus kini dipicu dari drawer Kelola: akunnya sudah tidak ada,
      // jadi drawer ditutup bersama draf nama/sandinya.
      tutupDetail();
      void loadAll();
    } catch (err) {
      toast.error(t('pengguna.gagalMenghapus', { pesan: pesanGalatMentah(err) }));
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
      setGalatKelolaSandi({ kunci: 'pengguna.sandiSementaraWajib' });
      toast.error(t('pengguna.sandiSementaraWajib'), t('pengguna.dataTidakLengkapJudul'));
      return;
    }
    // Audit3 V-FF-13: versi lama memvalidasi nilai yang SUDAH di-trim
    // (min 8) lalu mengirim nilai MENTAH — sandi berspasi tepi lolos dan
    // tersimpan apa adanya, tak akan pernah cocok saat diketik ulang.
    // Kini nilai mentah yang dinilai, dengan kebijakan server yang sama
    // (min 12 + kelas karakter), dan spasi tepi ditolak secara eksplisit.
    const kunciSandi =
      resetPw.temp !== resetPw.temp.trim()
        ? 'kataSandi.galatSpasiTepi'
        : kunciGalatPassword(resetPw.temp);
    if (kunciSandi) {
      setGalatKelolaSandi({ kunci: kunciSandi });
      toast.error(t(kunciSandi), t('pengguna.sandiTidakMemenuhiKebijakanJudul'));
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
        title: t('pengguna.setelUlangPaksaJudul'),
        message: t('pengguna.setelUlangPesan', { email: u.email }),
        confirmText: t('pengguna.yaSetelUlang'),
        danger: true,
      });
      if (!ok) return;
      await api.users.forceResetPassword(u.id, resetPw.temp);
      toast.success(t('pengguna.sandiDisetelUlang'), t('pengguna.sandiDisetelUlangJudul'));
      setResetPw(null);
      // FE-27: muat ulang daftar — tanpa ini baris pengguna basi
      // (must_change_password hasil reset tidak tampil sampai segarkan
      // manual), tidak seperti mutasi lain yang memanggil loadAll.
      await loadAll();
    } catch (err) {
      toast.error(t('pengguna.gagalMenyetelUlang', { pesan: pesanGalatMentah(err) }));
    } finally {
      meresetSandiRef.current = false;
      setMeresetSandi(false);
    }
  };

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
        title: t('pengguna.bukaKunciJudul'),
        message: t('pengguna.bukaKunciPesan', { email: u.email }),
        confirmText: t('pengguna.yaBukaKunci'),
      });
      if (!ok) return;
      await api.users.unlock(u.id);
      toast.success(t('pengguna.kunciDibukaPesan', { email: u.email }), t('pengguna.kunciDibukaJudul'));
      void loadAll();
    } catch (err) {
      toast.error(t('pengguna.gagalMembukaKunci', { pesan: pesanGalatMentah(err) }));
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
        title: t('pengguna.cabutSesiJudul'),
        message: t('pengguna.cabutSesiPesan', { email: u.email }),
        confirmText: t('pengguna.yaCabut'),
        danger: true,
      });
      if (!ok) return;
      const res = await api.users.revokeSessions(u.id);
      toast.success(tJamak('pengguna.sesiDicabutSatu', 'pengguna.sesiDicabutLain', res.count), t('pengguna.sesiDicabutJudul'));
    } catch (err) {
      toast.error(t('pengguna.gagalMencabutSesi', { pesan: pesanGalatMentah(err) }));
    } finally {
      mencabutSesiRef.current = false;
      setMencabutSesi(false);
    }
  };

  // B-1904 R7 Users tahap 3: handler simpan peran/nama drawer
  // Kelola yang semula inline di JSX, kini bernama di induk
  // (isi persis sama); DrawerDetailPengguna hanya tampilan.
  const handleSimpanPeran = () => {
    if (aksiTerkunci || menyimpanPeran) return;
    if (!detailUserId) return;
    setMenyimpanPeran(true);
    void api.users.update(detailUserId, { role: peranDetail }).then(() => {
      toast.success(t('pengguna.peranDiperbarui'), t('pengguna.peranDiperbaruiJudul'));
      setDetail({
        roles: peranDetail === 'admin' ? ['Admin'] : ['User'],
        permissions: peranDetail === 'admin' ? ['*'] : [],
      });
      void loadAll();
    }).catch((err) => {
      toast.error(t('pengguna.gagalMengubahPeran', { pesan: pesanGalatMentah(err) }));
    }).finally(() => {
      setMenyimpanPeran(false);
    });
  };

  const handleSimpanNama = () => {
    if (aksiTerkunci || menyimpanNama) return;
    const name = renameName.trim();
    if (!name || !detailUserId) {
      setGalatKelolaNama({ kunci: 'pengguna.namaBaruWajib' });
      toast.error(t('pengguna.namaBaruWajib'), t('pengguna.dataTidakLengkapJudul'));
      return;
    }
    setGalatKelolaNama(null);
    setMenyimpanNama(true);
    void api.users.update(detailUserId, { name }).then(() => {
      toast.success(t('pengguna.namaDiperbarui'), t('pengguna.namaDiperbaruiJudul'));
      void loadAll();
    }).catch((err) => {
      toast.error(t('pengguna.gagalMengubahNama', { pesan: pesanGalatMentah(err) }));
    }).finally(() => {
      setMenyimpanNama(false);
    });
  };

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

  // Strip KPI hanya memakai daftar yang sudah tiba dan tidak galat;
  // selain itu "—". Daftar terpotong: hitungan adalah batas bawah.
  const terukur = users.length > 0 && loadError == null;
  const hitung = (n: number) => (terukur ? (daftarTerpotong ? `≥${n}` : n) : null);
  const jumlahTerkunci = users.filter((u) => sedangTerkunci(u, sekarang)).length;

  return (
    <div className="space-y-6">
      <PageHeader
        description={t('pengguna.deskripsi')}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadAll()}
              isLoading={isLoading}
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              className="max-sm:flex-1 justify-center"
            >
              {t('umum.segarkan')}
            </Button>
            <Button variant="primary" size="sm" onClick={() => setIsCreateOpen(true)} icon={<Plus className="w-4 h-4" />} className="max-sm:flex-1 justify-center">
              {t('pengguna.tambah')}
            </Button>
          </>
        }
      />

      {(users.length > 0 || isLoading || loadError != null) && (
        <KpiStrip data-testid="ringkasan-pengguna" aria-busy={isLoading || undefined}>
          <SelKpi label={t('pengguna.kpiTotal')} nilai={hitung(users.length)} />
          <SelKpi label={t('pengguna.kpiAdmin')} nilai={hitung(users.filter(adalahAdmin).length)} />
          <SelKpi label={t('pengguna.kpiNonaktif')} nilai={hitung(users.filter((u) => u.status === 'disabled').length)} />
          <SelKpi
            label={t('pengguna.kpiTerkunci')}
            nilai={hitung(jumlahTerkunci)}
            nada={jumlahTerkunci > 0 ? 'peringatan' : 'netral'}
          />
        </KpiStrip>
      )}

      {daftarTerpotong && <PeringatanDaftarTerpotong sumber={t('pengguna.sumberTerpotong')} />}

      {loadError && <QueryError message={getErrorMessage(loadError.galat)} onRetry={() => void loadAll()} />}

      {/* B-668: penanda "data terakhir" persisten standar B-650 —
          QueryError di atas tidak menyatakan daftar pengguna di
          bawahnya adalah data terakhir saat muat ulang gagal. */}
      {loadError != null && users.length > 0 && <PenandaDataTerakhir />}

      {isLoading && users.length === 0 ? (
        <div className={`${kelasPanelDaftar} animate-pulse`} aria-hidden="true">
          {[...Array(3)].map((_, idx) => (
            <div key={idx} className="flex items-center gap-4 p-3 sm:px-5">
              <Skeleton className="h-3.5 w-1/4" />
              <Skeleton className="h-3 flex-1" />
              <Skeleton className="h-5 w-16 flex-shrink-0" />
              <Skeleton className="h-7 w-20 flex-shrink-0" />
            </div>
          ))}
        </div>
      ) : keadaanMuat({ memuat: isLoading, gagal: loadError != null, jumlah: users.length }) === 'gagal' ? (
        // B-408: muatan gagal — daftar kosong berarti belum
        // terukur, bukan "belum ada pengguna". QueryError di atas
        // membawa rincian + coba lagi.
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title={t('pengguna.belumDapatDimuatJudul')}
          description={t('pengguna.belumTerukur')}
        />
      ) : users.length === 0 ? (
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title={t('pengguna.belumAdaJudul')}
          description={t('pengguna.belumAdaDeskripsi')}
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsCreateOpen(true)}
              icon={<Plus className="w-4 h-4" />}
            >
              {t('pengguna.tambahPertama')}
            </Button>
          }
        />
      ) : (
        <TabelPengguna
          users={users}
          sekarang={sekarang}
          aksiTerkunci={aksiTerkunci}
          membukaKunciId={membukaKunciId}
          aksi={{ openDetail, handleUnlock }}
        />
      )}

      <DrawerBuatPengguna
        isCreateOpen={isCreateOpen}
        mintaTutupBuat={mintaTutupBuat}
        tutupBuat={tutupBuat}
        membuatPengguna={membuatPengguna}
        handleCreate={handleCreate}
        newUser={newUser}
        setNewUser={setNewUser}
        galatEmailBaru={galatEmailBaru}
        setGalatEmailBaru={setGalatEmailBaru}
        galatNamaBaru={galatNamaBaru}
        setGalatNamaBaru={setGalatNamaBaru}
        galatSandiBaru={galatSandiBaru}
        setGalatSandiBaru={setGalatSandiBaru}
        showNewUserPassword={showNewUserPassword}
        setShowNewUserPassword={setShowNewUserPassword}
        teksGalat={teksGalat}
      />

      <DrawerDetailPengguna
        users={users}
        detailUserId={detailUserId}
        detail={detail}
        detailError={detailError}
        mintaTutupDetail={mintaTutupDetail}
        tutupDetail={tutupDetail}
        openDetail={openDetail}
        aksiTerkunci={aksiTerkunci}
        peranDetail={peranDetail}
        setPeranDetail={setPeranDetail}
        menyimpanPeran={menyimpanPeran}
        handleSimpanPeran={handleSimpanPeran}
        renameName={renameName}
        setRenameName={setRenameName}
        galatKelolaNama={galatKelolaNama}
        setGalatKelolaNama={setGalatKelolaNama}
        menyimpanNama={menyimpanNama}
        handleSimpanNama={handleSimpanNama}
        resetPw={resetPw}
        setResetPw={setResetPw}
        showResetPassword={showResetPassword}
        setShowResetPassword={setShowResetPassword}
        galatKelolaSandi={galatKelolaSandi}
        setGalatKelolaSandi={setGalatKelolaSandi}
        meresetSandi={meresetSandi}
        handleForceReset={handleForceReset}
        mencabutSesi={mencabutSesi}
        handleRevokeSessions={handleRevokeSessions}
        sekarang={sekarang}
        membukaKunciId={membukaKunciId}
        handleUnlock={handleUnlock}
        mengubahStatusId={mengubahStatusId}
        handleStatus={handleStatus}
        menghapusPenggunaId={menghapusPenggunaId}
        handleDelete={handleDelete}
        teksGalat={teksGalat}
      />
    </div>
  );
};
