// Halaman Login Astryx yang HIDUP (Sprint 1): terhubung ke API
// auth yang sama dengan halaman Login produksi — validasi klien
// dengan pesan yang sama, petunjuk setup awal (setup-hint),
// opsi "Ingat saya", dan galat server diteruskan apa adanya
// lewat ApiError. Sesudah masuk berhasil, induk (PratinjauAstryx)
// memeriksa ulang /api/auth/me dan membuka rangka aplikasi.
import { useEffect, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { api, ApiError } from '../api/client';
import type { SetupHintResponse } from '../types';

export function LoginAstryx({ onMasuk }: { onMasuk: () => void }) {
  const [email, setEmail] = useState('');
  const [sandi, setSandi] = useState('');
  const [ingatSaya, setIngatSaya] = useState(false);
  const [galatServer, setGalatServer] = useState<string | null>(null);
  const [galatEmail, setGalatEmail] = useState<string | null>(null);
  const [galatSandi, setGalatSandi] = useState<string | null>(null);
  const [memuat, setMemuat] = useState(false);
  const [petunjuk, setPetunjuk] = useState<SetupHintResponse | null>(null);

  useEffect(() => {
    let hidup = true;
    api.auth
      .setupHint()
      .then((res) => {
        if (hidup && res?.has_default_admin) setPetunjuk(res);
      })
      .catch(() => {
        // Petunjuk setup bersifat fail-safe: diam bila tak terjangkau.
      });
    return () => {
      hidup = false;
    };
  }, []);

  const kirim = async () => {
    if (memuat) return;
    setGalatServer(null);
    // Validasi klien per-field — pesan persis halaman produksi.
    const rapi = email.trim();
    let eEmail: string | null = null;
    if (!rapi) eEmail = 'Alamat email wajib diisi.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rapi))
      eEmail = 'Format alamat email tidak valid.';
    const eSandi = sandi ? null : 'Kata sandi wajib diisi.';
    setGalatEmail(eEmail);
    setGalatSandi(eSandi);
    if (eEmail || eSandi) return;

    setMemuat(true);
    try {
      await api.auth.login({
        email: rapi,
        password: sandi,
        keep_signed_in: ingatSaya,
      });
      onMasuk();
    } catch (err) {
      setGalatServer(
        err instanceof ApiError
          ? err.message
          : 'Gagal masuk ke sistem. Periksa kembali kredensial Anda.',
      );
    } finally {
      setMemuat(false);
    }
  };

  return (
    <Center padding={6}>
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={1}>Route-X</Heading>
          <Text type="supporting">Gateway AI pribadi</Text>
        </VStack>
        {/* Lebar kartu min(400px, 100%): lebar tetap 400 meluber
            5px di layar 390 (terbukti Sprint 0f). */}
        <Card padding={8} width="min(400px, 100%)">
          <VStack gap={4}>
            <VStack gap={1}>
              <Heading level={2}>Masuk ke Konsol</Heading>
              <Text type="supporting">
                Gunakan akun operator gateway ini.
              </Text>
            </VStack>
            {petunjuk && (
              <Banner
                status="info"
                title="Instalasi Baru"
                description={`Akun admin pertama memakai kredensial awal. Masuk dengan ${petunjuk.default_email ?? 'email admin awal'}, lalu ambil kata sandi awal dari berkas .env atau perintah routex-rotate. Kata sandi tidak disajikan di antarmuka ini demi keamanan instance.`}
              />
            )}
            {galatServer && (
              <Banner status="error" title="Gagal masuk" description={galatServer} />
            )}
            <TextInput
              label="Alamat Email"
              type="email"
              value={email}
              onChange={(v) => {
                setEmail(v);
                if (galatEmail) setGalatEmail(null);
              }}
              description={galatEmail ?? undefined}
            />
            <TextInput
              label="Kata Sandi"
              type="password"
              value={sandi}
              onChange={(v) => {
                setSandi(v);
                if (galatSandi) setGalatSandi(null);
              }}
              description={galatSandi ?? undefined}
            />
            <CheckboxInput
              label="Ingat saya selama 30 hari"
              value={ingatSaya}
              onChange={(checked) => setIngatSaya(checked)}
            />
            <Button
              label="Masuk ke Konsol"
              variant="primary"
              isLoading={memuat}
              onClick={kirim}
            />
          </VStack>
        </Card>
      </VStack>
    </Center>
  );
}
