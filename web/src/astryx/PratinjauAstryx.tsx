// Pratinjau kerangka Astryx (Sprint 0f): pintu masuk mandiri
// untuk menilai pembangunan ulang UI/UX sebelum permukaan
// produksi diganti satu per satu. Dirender hanya bila URL
// membawa ?tampilan=astryx (lihat main.tsx); aplikasi produksi
// tidak tersentuh sama sekali.
//
// Isinya: LoginAstryx, lalu rangka AppShell + SideNav yang
// mencerminkan struktur menu produksi persis (empat grup dan
// empat belas butir yang sama dari Sidebar produksi) dengan
// DasborAstryx sebagai konten. Navigasi antarbutir belum aktif
// — hanya Dasbor yang punya kerangka; butir lain diam sampai
// giliran migrasinya.
import { useState } from 'react';
import { AppShell } from '@astryxdesign/core/AppShell';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import {
  SideNav,
  SideNavHeading,
  SideNavItem,
  SideNavSection,
} from '@astryxdesign/core/SideNav';
import { VStack } from '@astryxdesign/core/VStack';
import { DasborAstryx } from './DasborAstryx';
import { LoginAstryx } from './LoginAstryx';

const GRUP_MENU: { judul: string; butir: string[] }[] = [
  { judul: 'Ringkasan & Aktivitas', butir: ['Dasbor', 'Permintaan', 'Observabilitas'] },
  {
    judul: 'Penyedia AI & Perutean',
    butir: ['Penyedia', 'Perutean & Failover', 'Integrasi CLI', 'Client', 'Pool Egress'],
  },
  { judul: 'Akses & Anggaran', butir: ['Kunci API', 'Pengguna', 'Anggaran & Batas Laju'] },
  { judul: 'Sistem & Pengaturan', butir: ['Webhook', 'Log Audit', 'Pengaturan'] },
];

export function PratinjauAstryx() {
  const [masuk, setMasuk] = useState(false);

  if (!masuk) {
    return <LoginAstryx onMasuk={() => setMasuk(true)} />;
  }

  return (
    <AppShell
      contentPadding={6}
      sideNav={
        <SideNav
          header={<SideNavHeading heading="Route-X" subheading="Kerangka Astryx" />}
          footer={
            <Button
              label="Keluar (pratinjau)"
              variant="ghost"
              onClick={() => setMasuk(false)}
            />
          }
        >
          {GRUP_MENU.map((grup) => (
            <SideNavSection key={grup.judul} title={grup.judul}>
              {grup.butir.map((nama) => (
                <SideNavItem
                  key={nama}
                  label={nama}
                  isSelected={nama === 'Dasbor'}
                />
              ))}
            </SideNavSection>
          ))}
        </SideNav>
      }
    >
      <VStack gap={4}>
        <Banner
          status="info"
          title="Kerangka Astryx — pratinjau"
          description="Rangka dan halaman ini murni komponen Astryx dengan tema routex (token Calm Console). Belum terhubung ke data; migrasi permukaan produksi berjalan bertahap sesudah gerbang kerangka ini."
          isDismissable
        />
        <DasborAstryx />
      </VStack>
    </AppShell>
  );
}
