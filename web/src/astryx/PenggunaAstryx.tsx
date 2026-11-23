// Halaman Pengguna Astryx (Sprint 1 penuh): cermin Users
// klasik di atas API yang sama — tabel pengguna (listAll:
// nama tampilan, email, peran admin dari is_admin/roles
// backend B-102, status, keterangan, tanggal dibuat),
// tambah pengguna lewat Dialog (email, nama, kata sandi
// tervalidasi kebijakan server, peran lewat Selector dengan
// bawaan AMAN pengguna biasa), kelola lewat Dialog (nama,
// peran, status — hanya field berubah yang dikirim), paksa
// setel ulang kata sandi, cabut sesi, buka kunci masuk, dan
// hapus permanen lewat KonfirmasiHapus.
//
// Aksi per baris mengikuti keadaan baris seperti klasik:
// akun terkunci (status locked ATAU locked_until masih di
// masa depan) menampilkan Buka Kunci; status aktif
// menampilkan Nonaktifkan, nonaktif menampilkan Aktifkan.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { api, ApiError } from '../api/client';
import { labelPeran, labelStatusPengguna } from '../lib/labelStatus';
import { formatTanggal } from '../lib/formatWaktu';
import { validasiPassword, validasiSpasiTepiKataSandi } from '../utils/password';
import type { User } from '../types';
import { KonfirmasiHapus, useBeritahu, TabelData } from './bantuan';

const pesanDari = (err: unknown): string =>
  err instanceof ApiError || err instanceof Error ? err.message : String(err);

// Peran dari data backend (B-102): is_admin adalah sumbernya,
// roles cadangannya — jangan pernah menulis "Admin" mati.
const adalahAdmin = (u: User): boolean =>
  u.is_admin ?? (u.roles?.includes('Admin') ?? false);

const varianStatus = (s: string): 'success' | 'error' | 'neutral' =>
  s === 'active' ? 'success' : s === 'locked' ? 'error' : 'neutral';

interface RencanaKonfirmasi {
  judul: string;
  isi: string;
  label: string;
  aksi: () => Promise<void>;
}

export function PenggunaAstryx() {
  const beritahu = useBeritahu();
  const [pengguna, setPengguna] = useState<User[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState<string | null>(null);
  const [terpotong, setTerpotong] = useState(false);
  // Detak waktu kini agar status kunci sementara dinilai
  // ulang dalam sesi panjang (pola klasik B-925).
  const [sekarang, setSekarang] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setSekarang(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  // Dialog tambah pengguna.
  const [buatTerbuka, setBuatTerbuka] = useState(false);
  const [buatEmail, setBuatEmail] = useState('');
  const [buatNama, setBuatNama] = useState('');
  const [buatSandi, setBuatSandi] = useState('');
  const [buatPeran, setBuatPeran] = useState<'admin' | 'user'>('user');
  const [galatEmail, setGalatEmail] = useState<string | null>(null);
  const [galatNama, setGalatNama] = useState<string | null>(null);
  const [galatSandi, setGalatSandi] = useState<string | null>(null);
  const [membuat, setMembuat] = useState(false);

  // Dialog kelola pengguna.
  const [kelola, setKelola] = useState<User | null>(null);
  const [kelolaNama, setKelolaNama] = useState('');
  const [kelolaPeran, setKelolaPeran] = useState<'admin' | 'user'>('user');
  const [kelolaStatus, setKelolaStatus] = useState<string>('active');
  const [menyimpanKelola, setMenyimpanKelola] = useState(false);
  const [resetSandi, setResetSandi] = useState('');
  const [galatReset, setGalatReset] = useState<string | null>(null);
  const detailReqRef = useRef(0);

  // Konfirmasi bersama (status, hapus, buka kunci, cabut
  // sesi, setel ulang sandi).
  const [konfirmasi, setKonfirmasi] = useState<RencanaKonfirmasi | null>(null);
  const [konfirmasiSibuk, setKonfirmasiSibuk] = useState(false);

  const muat = useCallback(async () => {
    setMemuat(true);
    try {
      const res = await api.users.listAll();
      setPengguna(res.items || []);
      setTerpotong(!!res.terpotong);
      setGalat(null);
    } catch (err) {
      setGalat(pesanDari(err));
    } finally {
      setMemuat(false);
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const sedangTerkunci = (u: User): boolean =>
    u.status === 'locked' ||
    (!!u.locked_until && new Date(u.locked_until).getTime() > sekarang);

  const jalankanKonfirmasi = async () => {
    if (!konfirmasi || konfirmasiSibuk) return;
    setKonfirmasiSibuk(true);
    try {
      await konfirmasi.aksi();
      setKonfirmasi(null);
    } finally {
      setKonfirmasiSibuk(false);
    }
  };

  // ---------- Tambah pengguna ----------
  const bukaBuat = () => {
    setBuatEmail('');
    setBuatNama('');
    setBuatSandi('');
    // Bawaan AMAN (B-102): pengguna baru adalah pengguna
    // biasa; admin hanya bila pemilih peran memang diubah
    // secara eksplisit.
    setBuatPeran('user');
    setGalatEmail(null);
    setGalatNama(null);
    setGalatSandi(null);
    setBuatTerbuka(true);
  };

  const simpanBuat = async () => {
    if (membuat) return;
    const email = buatEmail.trim();
    const nama = buatNama.trim();
    const eEmail = !email
      ? 'Email wajib diisi.'
      : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ? 'Format email tidak valid.'
        : null;
    const eNama = nama ? null : 'Nama tampilan wajib diisi.';
    setGalatEmail(eEmail);
    setGalatNama(eNama);
    if (eEmail || eNama) {
      beritahu(eEmail ?? eNama ?? 'Periksa kembali formulir.', 'error');
      return;
    }
    // Validasi kata sandi mencerminkan kebijakan server
    // persis (validasi bersama klasik): spasi tepi ditolak
    // eksplisit karena nilai dikirim mentah apa adanya.
    const eSandi =
      validasiSpasiTepiKataSandi(buatSandi) ?? validasiPassword(buatSandi);
    setGalatSandi(eSandi);
    if (eSandi) {
      beritahu(eSandi, 'error');
      return;
    }
    setMembuat(true);
    try {
      await api.users.create({
        email,
        name: nama,
        password: buatSandi,
        must_change_password: true,
        role: buatPeran,
      });
      setBuatTerbuka(false);
      beritahu(
        buatPeran === 'admin'
          ? 'Pengguna admin baru berhasil dibuat. Ia wajib ganti kata sandi saat masuk pertama.'
          : 'Pengguna biasa baru berhasil dibuat (tanpa akses admin). Ia wajib ganti kata sandi saat masuk pertama.',
      );
      void muat();
    } catch (err) {
      beritahu('Gagal membuat pengguna: ' + pesanDari(err), 'error');
    } finally {
      setMembuat(false);
    }
  };

  // ---------- Kelola pengguna ----------
  const bukaKelola = (u: User) => {
    const reqId = ++detailReqRef.current;
    setKelola(u);
    setKelolaNama(u.display_name || '');
    setKelolaPeran(adalahAdmin(u) ? 'admin' : 'user');
    setKelolaStatus(u.status);
    setResetSandi('');
    setGalatReset(null);
    // Peran otoritatif dibaca dari detail (roles backend),
    // pola openDetail klasik B-486: token urutan membuang
    // respons basi bila dialog berpindah pengguna.
    void api.users
      .get(u.id)
      .then((res) => {
        if (detailReqRef.current !== reqId) return;
        const roles = res.roles || res.user?.roles || [];
        setKelolaPeran(roles.includes('Admin') ? 'admin' : 'user');
      })
      .catch((err) => {
        if (detailReqRef.current !== reqId) return;
        beritahu('Gagal memuat detail pengguna: ' + pesanDari(err), 'error');
      });
  };

  const tutupKelola = () => {
    detailReqRef.current += 1;
    setKelola(null);
    setResetSandi('');
    setGalatReset(null);
  };

  const simpanKelola = async () => {
    if (!kelola || menyimpanKelola) return;
    const nama = kelolaNama.trim();
    if (!nama) {
      beritahu('Nama tampilan wajib diisi.', 'error');
      return;
    }
    // Hanya field yang berubah yang dikirim (update klasik
    // menerima {name, status, role} parsial).
    const muatan: { name?: string; status?: string; role?: 'admin' | 'user' } = {};
    if (nama !== (kelola.display_name || '')) muatan.name = nama;
    const peranKini: 'admin' | 'user' = adalahAdmin(kelola) ? 'admin' : 'user';
    if (kelolaPeran !== peranKini) muatan.role = kelolaPeran;
    if (kelolaStatus !== kelola.status) muatan.status = kelolaStatus;
    if (Object.keys(muatan).length === 0) {
      beritahu('Tidak ada perubahan untuk disimpan.');
      return;
    }
    setMenyimpanKelola(true);
    try {
      await api.users.update(kelola.id, muatan);
      beritahu(`Pengguna ${kelola.email} berhasil diperbarui.`);
      tutupKelola();
      void muat();
    } catch (err) {
      beritahu('Gagal memperbarui pengguna: ' + pesanDari(err), 'error');
    } finally {
      setMenyimpanKelola(false);
    }
  };

  // ---------- Aksi terkonfirmasi ----------
  const mintaUbahStatus = (u: User, status: 'active' | 'disabled') => {
    setKonfirmasi({
      judul: status === 'active' ? 'Aktifkan Pengguna?' : 'Nonaktifkan Pengguna?',
      isi: `${u.email} akan diubah statusnya menjadi ${labelStatusPengguna(status)}.`,
      label: status === 'active' ? 'Ya, Aktifkan' : 'Ya, Nonaktifkan',
      aksi: async () => {
        try {
          await api.users.update(u.id, { status });
          beritahu(`Status ${u.email} menjadi ${labelStatusPengguna(status)}.`);
          void muat();
        } catch (err) {
          beritahu('Gagal mengubah status: ' + pesanDari(err), 'error');
        }
      },
    });
  };

  const mintaHapus = (u: User) => {
    setKonfirmasi({
      judul: 'Hapus Pengguna?',
      isi: `Hapus ${u.email} secara permanen? Akun sendiri dan admin aktif terakhir dilindungi backend.`,
      label: 'Ya, Hapus',
      aksi: async () => {
        try {
          await api.users.delete(u.id);
          beritahu(`${u.email} dihapus.`);
          void muat();
        } catch (err) {
          beritahu('Gagal menghapus: ' + pesanDari(err), 'error');
        }
      },
    });
  };

  const mintaBukaKunci = (u: User) => {
    setKonfirmasi({
      judul: 'Buka Kunci Pengguna?',
      isi: `Kunci masuk ${u.email} dibuka: penghitung gagal masuk dinolkan dan masa kunci sementara dihapus.`,
      label: 'Ya, Buka Kunci',
      aksi: async () => {
        try {
          await api.users.unlock(u.id);
          beritahu(`Kunci ${u.email} dibuka.`);
          void muat();
        } catch (err) {
          beritahu('Gagal membuka kunci: ' + pesanDari(err), 'error');
        }
      },
    });
  };

  const mintaCabutSesi = (u: User) => {
    setKonfirmasi({
      judul: 'Cabut Semua Sesi?',
      isi: `Seluruh sesi masuk ${u.email} dicabut, termasuk milik Anda bila itu akun Anda.`,
      label: 'Ya, Cabut',
      aksi: async () => {
        try {
          const res = await api.users.revokeSessions(u.id);
          beritahu(`${res.count} sesi dicabut.`);
        } catch (err) {
          beritahu('Gagal mencabut sesi: ' + pesanDari(err), 'error');
        }
      },
    });
  };

  const mintaResetSandi = (u: User) => {
    if (!resetSandi) {
      setGalatReset('Kata sandi sementara wajib diisi.');
      beritahu('Kata sandi sementara wajib diisi.', 'error');
      return;
    }
    // Nilai MENTAH yang dinilai (bukan hasil trim): sandi
    // berspasi tepi ditolak eksplisit, sejajar klasik.
    const eSandi =
      validasiSpasiTepiKataSandi(resetSandi) ?? validasiPassword(resetSandi);
    setGalatReset(eSandi);
    if (eSandi) {
      beritahu(eSandi, 'error');
      return;
    }
    const temp = resetSandi;
    setKonfirmasi({
      judul: 'Setel Ulang Kata Sandi Paksa?',
      isi: `Kata sandi ${u.email} diganti dan seluruh sesinya dicabut.`,
      label: 'Ya, Setel Ulang',
      aksi: async () => {
        try {
          await api.users.forceResetPassword(u.id, temp);
          beritahu(
            'Kata sandi disetel ulang, sesi dicabut. Sampaikan kata sandi sementara lewat jalur aman.',
          );
          setResetSandi('');
        } catch (err) {
          beritahu('Gagal menyetel ulang: ' + pesanDari(err), 'error');
        }
      },
    });
  };

  const opsiStatusKelola = (u: User) => {
    const opsi = [
      { value: 'active', label: 'Aktif' },
      { value: 'disabled', label: 'Nonaktif' },
    ];
    if (u.status === 'locked') {
      opsi.unshift({ value: 'locked', label: 'Terkunci' });
    }
    return opsi;
  };

  return (
    <VStack gap={6}>
      <VStack gap={1}>
        <Heading level={1}>Pengguna</Heading>
        <Text type="supporting">
          Kelola akun yang dapat masuk ke panel ini, termasuk peran admin dan
          pencabutan sesi.
        </Text>
      </VStack>
      <HStack gap={3}>
        <Button
          label="Segarkan"
          variant="secondary"
          isLoading={memuat}
          onClick={() => void muat()}
        />
        <Button label="Tambah Pengguna" variant="primary" onClick={bukaBuat} />
      </HStack>

      {galat && (
        <Banner
          status="error"
          title="Daftar pengguna gagal dimuat"
          description={galat}
        />
      )}
      {terpotong && (
        <Banner
          status="warning"
          title="Daftar pengguna terpotong"
          description="Daftar pengguna berhenti dibaca sebelum seluruh data terbaca — jumlah yang tampil mungkin tidak lengkap."
        />
      )}

      {memuat ? (
        <Text type="supporting">Memuat daftar pengguna…</Text>
      ) : galat && pengguna.length === 0 ? (
        <Text type="supporting">
          Daftar pengguna belum terukur karena muatan gagal. Gunakan tombol
          Segarkan untuk mencoba lagi.
        </Text>
      ) : pengguna.length === 0 ? (
        <VStack gap={3}>
          <Text type="supporting">
            Belum ada pengguna terdaftar. Tambahkan akun administrator baru
            untuk mengelola gateway ini.
          </Text>
          <Button label="Tambah Pengguna Pertama" variant="primary" onClick={bukaBuat} />
        </VStack>
      ) : (
        <TabelData
          data={pengguna}
          idKey="id"
          columns={[
            {
              key: 'display_name',
              header: 'Pengguna',
              renderCell: (u: User) => (
                <VStack gap={1}>
                  <Text>{u.display_name || u.email}</Text>
                  <Text type="supporting">{u.email}</Text>
                </VStack>
              ),
            },
            {
              key: 'peran',
              header: 'Peran',
              renderCell: (u: User) =>
                adalahAdmin(u) ? 'Admin' : labelPeran('User'),
            },
            {
              key: 'status',
              header: 'Status',
              renderCell: (u: User) => (
                <HStack gap={2}>
                  <StatusDot
                    variant={varianStatus(u.status)}
                    label={labelStatusPengguna(u.status)}
                  />
                  <Text>{labelStatusPengguna(u.status)}</Text>
                </HStack>
              ),
            },
            {
              key: 'keterangan',
              header: 'Keterangan',
              renderCell: (u: User) =>
                u.must_change_password
                  ? 'Wajib ganti kata sandi'
                  : sedangTerkunci(u) && u.status !== 'locked'
                    ? 'Terkunci sementara (gagal masuk)'
                    : '—',
            },
            {
              key: 'created_at',
              header: 'Dibuat',
              renderCell: (u: User) => formatTanggal(u.created_at),
            },
            {
              key: 'aksi',
              header: 'Aksi',
              renderCell: (u: User) => (
                <HStack gap={2}>
                  <Button
                    label="Kelola"
                    variant="secondary"
                    onClick={() => bukaKelola(u)}
                  />
                  {sedangTerkunci(u) && (
                    <Button
                      label="Buka Kunci"
                      variant="ghost"
                      onClick={() => mintaBukaKunci(u)}
                    />
                  )}
                  {u.status === 'active' ? (
                    <Button
                      label="Nonaktifkan"
                      variant="ghost"
                      onClick={() => mintaUbahStatus(u, 'disabled')}
                    />
                  ) : u.status === 'disabled' ? (
                    <Button
                      label="Aktifkan"
                      variant="ghost"
                      onClick={() => mintaUbahStatus(u, 'active')}
                    />
                  ) : null}
                  <Button
                    label="Hapus"
                    variant="ghost"
                    onClick={() => mintaHapus(u)}
                  />
                </HStack>
              ),
            },
          ]}
          emptyState={
            <Text type="supporting">Belum ada pengguna pada daftar ini.</Text>
          }
        />
      )}

      {/* Dialog tambah pengguna */}
      <Dialog
        isOpen={buatTerbuka}
        onOpenChange={(o) => {
          if (!o) setBuatTerbuka(false);
        }}
        purpose="form"
        padding={6}
      >
        <VStack gap={4}>
          <Text type="large">Tambah Pengguna</Text>
          <TextInput
            label="Email"
            type="email"
            value={buatEmail}
            onChange={(v) => {
              setBuatEmail(v);
              if (galatEmail) setGalatEmail(null);
            }}
            description={galatEmail ?? undefined}
          />
          <TextInput
            label="Nama Tampilan"
            value={buatNama}
            onChange={(v) => {
              setBuatNama(v);
              if (galatNama) setGalatNama(null);
            }}
            description={galatNama ?? undefined}
          />
          <TextInput
            label="Kata Sandi Awal"
            type="password"
            value={buatSandi}
            onChange={(v) => {
              setBuatSandi(v);
              if (galatSandi) setGalatSandi(null);
            }}
            description={
              galatSandi ??
              'Minimal 12 karakter dan memuat minimal 2 dari: huruf, angka, simbol. Tanpa spasi di awal/akhir.'
            }
          />
          <Selector
            label="Peran"
            value={buatPeran}
            onChange={(v) => setBuatPeran(v as 'admin' | 'user')}
            options={[
              { value: 'user', label: 'Pengguna Biasa — tanpa akses admin' },
              { value: 'admin', label: 'Admin — akses penuh' },
            ]}
          />
          <Text type="supporting">
            Bawaan pengguna biasa. Pilih Admin hanya untuk akun yang memang
            harus mengelola gateway.
          </Text>
          <HStack gap={3}>
            <Button
              label="Batal"
              variant="secondary"
              onClick={() => setBuatTerbuka(false)}
            />
            <Button
              label="Simpan Pengguna"
              variant="primary"
              isLoading={membuat}
              onClick={() => void simpanBuat()}
            />
          </HStack>
        </VStack>
      </Dialog>

      {/* Dialog kelola pengguna */}
      <Dialog
        isOpen={kelola !== null}
        onOpenChange={(o) => {
          if (!o) tutupKelola();
        }}
        purpose="form"
        padding={6}
      >
        {kelola && (
          <VStack gap={4}>
            <Text type="large">Kelola Pengguna</Text>
            <VStack gap={1}>
              <Text type="label">Email</Text>
              <Text>{kelola.email}</Text>
            </VStack>
            <Text type="supporting">
              {adalahAdmin(kelola)
                ? 'Tingkat akses: Administrator Penuh'
                : 'Tingkat akses: Pengguna Biasa'}
              {kelola.must_change_password
                ? ' · Wajib ganti kata sandi saat masuk berikutnya.'
                : ''}
            </Text>
            <TextInput
              label="Nama Tampilan"
              value={kelolaNama}
              onChange={setKelolaNama}
            />
            <Selector
              label="Peran"
              value={kelolaPeran}
              onChange={(v) => setKelolaPeran(v as 'admin' | 'user')}
              options={[
                { value: 'user', label: 'Pengguna Biasa — tanpa akses admin' },
                { value: 'admin', label: 'Admin — akses penuh' },
              ]}
            />
            <Text type="supporting">
              Perubahan peran berlaku pada permintaan berikutnya dari sesi
              pengguna itu. Peran akun sendiri tidak bisa diturunkan.
            </Text>
            <Selector
              label="Status"
              value={kelolaStatus}
              onChange={setKelolaStatus}
              options={opsiStatusKelola(kelola)}
            />
            <HStack gap={3}>
              <Button label="Tutup" variant="secondary" onClick={tutupKelola} />
              <Button
                label="Simpan Perubahan"
                variant="primary"
                isLoading={menyimpanKelola}
                onClick={() => void simpanKelola()}
              />
            </HStack>
            <VStack gap={2}>
              <Text type="label">Setel Ulang Kata Sandi Paksa</Text>
              <TextInput
                label="Kata Sandi Sementara"
                type="password"
                value={resetSandi}
                onChange={(v) => {
                  setResetSandi(v);
                  if (galatReset) setGalatReset(null);
                }}
                description={
                  galatReset ??
                  'Mengirim kata sandi baru dan mencabut seluruh sesi masuk pengguna. Kebijakan: minimal 12 karakter, minimal 2 dari huruf/angka/simbol, tanpa spasi di awal/akhir.'
                }
              />
              <Button
                label="Setel Ulang"
                variant="secondary"
                onClick={() => mintaResetSandi(kelola)}
              />
            </VStack>
            <VStack gap={2}>
              <Text type="label">Sesi Masuk</Text>
              <Text type="supporting">
                Cabut seluruh sesi masuk pengguna ini.
              </Text>
              <Button
                label="Cabut Sesi"
                variant="secondary"
                onClick={() => mintaCabutSesi(kelola)}
              />
            </VStack>
          </VStack>
        )}
      </Dialog>

      {/* Konfirmasi bersama */}
      <KonfirmasiHapus
        terbuka={konfirmasi !== null}
        judul={konfirmasi?.judul ?? ''}
        isi={konfirmasi?.isi ?? ''}
        labelHapus={konfirmasi?.label ?? 'Hapus Permanen'}
        sibuk={konfirmasiSibuk}
        onBatal={() => setKonfirmasi(null)}
        onHapus={() => void jalankanKonfirmasi()}
      />
    </VStack>
  );
}
