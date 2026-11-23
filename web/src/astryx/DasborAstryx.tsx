// Kerangka halaman Dasbor murni komponen Astryx (Sprint 0f).
// Mengikuti rangka template resmi `dashboard`: tiga pita — baris
// ubin KPI, pita grafik, lalu tabel pendukung. Label KPI persis
// milik Dasbor produksi (Total Permintaan, Total Token, Estimasi
// Biaya, Latensi). Nilai SENGAJA berupa penanda kerangka ("—"),
// bukan angka contoh: halaman ini belum terhubung ke data dan
// tidak boleh tampil seolah-olah terhubung.
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';

function UbinKpi({ label, catatan }: { label: string; catatan: string }) {
  return (
    <Card padding={4}>
      <VStack gap={1}>
        <Text type="label">{label}</Text>
        <Heading level={3}>—</Heading>
        <Text type="supporting">{catatan}</Text>
      </VStack>
    </Card>
  );
}

type BarisPermintaan = {
  id: string;
  waktu: string;
  model: string;
  status: string;
};

const kolomPermintaan = [
  { key: 'waktu', header: 'Waktu' },
  { key: 'model', header: 'Model' },
  { key: 'status', header: 'Status' },
] as const;

const barisKosong: BarisPermintaan[] = [];

export function DasborAstryx() {
  return (
    <VStack gap={6}>
      <Heading level={1}>Dasbor</Heading>
      <Grid gap={4} columns={{ minWidth: 220, repeat: 'fit' }}>
        <UbinKpi label="Total Permintaan" catatan="Kerangka — belum terhubung data" />
        <UbinKpi label="Total Token" catatan="Kerangka — belum terhubung data" />
        <UbinKpi label="Estimasi Biaya" catatan="Kerangka — belum terhubung data" />
        <UbinKpi label="Latensi" catatan="Kerangka — belum terhubung data" />
      </Grid>
      <Card padding={4}>
        <VStack gap={2}>
          <Heading level={2}>Lalu Lintas</Heading>
          <Text type="supporting">
            Pita grafik — komponen grafik Astryx dipasang saat migrasi
            permukaan Dasbor, bersama data aslinya.
          </Text>
        </VStack>
      </Card>
      <Card padding={4}>
        <VStack gap={2}>
          <Heading level={2}>Permintaan Terakhir</Heading>
          <Table
            data={barisKosong}
            columns={[...kolomPermintaan]}
            idKey="id"
            emptyState={
              <Text type="supporting">
                Belum ada data — tabel ini kerangka Astryx.
              </Text>
            }
          />
        </VStack>
      </Card>
    </VStack>
  );
}
