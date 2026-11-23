// Ganti kata sandi wajib versi Astryx (Sprint 1): akun dengan
// must_change_password (mis. admin awal) wajib melewati layar
// ini sebelum rangka aplikasi terbuka — gerbang yang sama
// dengan App produksi. Memakai api.auth.changePassword yang
// sama; aturan panjang minimal 12 mengikuti halaman produksi.
import { useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { api, ApiError } from '../api/client';

export function GantiSandiAstryx({ onSelesai }: { onSelesai: () => void }) {
  const [sandiKini, setSandiKini] = useState('');
  const [sandiBaru, setSandiBaru] = useState('');
  const [konfirmasi, setKonfirmasi] = useState('');
  const [galat, setGalat] = useState<string | null>(null);
  const [memuat, setMemuat] = useState(false);

  const kirim = async () => {
    if (memuat) return;
    setGalat(null);
    if (!sandiKini) return setGalat('Kata sandi saat ini wajib diisi.');
    if ([...sandiBaru].length < 12)
      return setGalat('Kata sandi baru minimal 12 karakter.');
    if (sandiBaru === sandiKini)
      return setGalat('Kata sandi baru harus berbeda dari kata sandi saat ini.');
    if (sandiBaru !== konfirmasi)
      return setGalat('Konfirmasi kata sandi baru tidak cocok.');

    setMemuat(true);
    try {
      await api.auth.changePassword({
        current_password: sandiKini,
        new_password: sandiBaru,
      });
      onSelesai();
    } catch (err) {
      setGalat(
        err instanceof ApiError
          ? err.message
          : 'Gagal mengganti kata sandi. Silakan ulangi.',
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
        <Card padding={8} width="min(400px, 100%)">
          <VStack gap={4}>
            <VStack gap={1}>
              <Heading level={2}>Ganti Kata Sandi</Heading>
              <Text type="supporting">
                Akun ini wajib mengganti kata sandi awal sebelum
                memakai konsol.
              </Text>
            </VStack>
            {galat && (
              <Banner status="error" title="Gagal mengganti" description={galat} />
            )}
            <TextInput
              label="Kata Sandi Saat Ini"
              type="password"
              value={sandiKini}
              onChange={setSandiKini}
            />
            <TextInput
              label="Kata Sandi Baru"
              type="password"
              value={sandiBaru}
              onChange={setSandiBaru}
              description="Minimal 12 karakter."
            />
            <TextInput
              label="Konfirmasi Kata Sandi Baru"
              type="password"
              value={konfirmasi}
              onChange={setKonfirmasi}
            />
            <Button
              label="Simpan Kata Sandi Baru"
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
