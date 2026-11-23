// Kerangka halaman Login murni komponen Astryx (Sprint 0f).
// Mengikuti rangka template resmi `login`: kartu kredensial di
// tengah lahan polos, dua isian dan satu tombol — tanpa elemen
// lain yang bersaing. Label isian meniru halaman Login produksi
// ("Alamat Email", "Kata Sandi", "Masuk ke Konsol") agar per-
// bandingan visualnya setara. Belum terhubung ke API: tombol
// masuk hanya berpindah ke kerangka Dasbor lewat prop onMasuk.
import { useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';

export function LoginAstryx({ onMasuk }: { onMasuk: () => void }) {
  const [email, setEmail] = useState('');
  const [sandi, setSandi] = useState('');

  return (
    <Center padding={6}>
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={1}>Route-X</Heading>
          <Text type="supporting">Gateway AI pribadi — kerangka Astryx</Text>
        </VStack>
        {/* Lebar kartu dibatasi min(400px, 100%): angka tetap 400
            membuat kolom Login melebar 5px keluar layar 390px
            (terbukti dari pindai elemen bukti peramban Sprint 0f). */}
        <Card padding={8} width="min(400px, 100%)">
          <VStack gap={4}>
            <VStack gap={1}>
              <Heading level={2}>Masuk ke Konsol</Heading>
              <Text type="supporting">
                Gunakan akun operator gateway ini.
              </Text>
            </VStack>
            <Banner
              status="info"
              title="Kerangka pratinjau"
              description="Halaman ini belum terhubung ke API; tombol masuk hanya membuka kerangka Dasbor."
            />
            <TextInput
              label="Alamat Email"
              type="email"
              value={email}
              onChange={(v) => setEmail(v)}
            />
            <TextInput
              label="Kata Sandi"
              type="password"
              value={sandi}
              onChange={(v) => setSandi(v)}
            />
            <Button
              label="Masuk ke Konsol"
              variant="primary"
              onClick={onMasuk}
            />
          </VStack>
        </Card>
      </VStack>
    </Center>
  );
}
