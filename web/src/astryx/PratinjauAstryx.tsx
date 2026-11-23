// Rangka aplikasi Astryx yang HIDUP (Sprint 1): pintu masuk
// jalur ?tampilan=astryx kini memeriksa sesi sungguhan lewat
// /api/auth/me — belum ada sesi membuka LoginAstryx, akun yang
// wajib ganti sandi membuka GantiSandiAstryx, dan sesi sah
// membuka AppShell dengan SideNav yang mencerminkan menu
// produksi (grup, butir, dan ikon lucide yang sama).
//
// Dasbor sudah permukaan Astryx berdata asli. Permukaan lain
// belum dimigrasikan: butirnya membuka panel penjelasan jujur
// dengan jalan ke tampilan klasik, bukan halaman kosong yang
// berpura-pura jadi. Tombol Keluar memanggil API logout
// sungguhan.
import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Code2,
  Coins,
  GitFork,
  KeyRound,
  Laptop,
  LayoutDashboard,
  Network,
  ScrollText,
  Server,
  Sliders,
  Terminal,
  Users,
  Webhook,
} from 'lucide-react';
import { AppShell } from '@astryxdesign/core/AppShell';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import {
  SideNav,
  SideNavHeading,
  SideNavItem,
  SideNavSection,
} from '@astryxdesign/core/SideNav';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { api } from '../api/client';
import type { Principal } from '../types';
import { AnggaranAstryx } from './AnggaranAstryx';
import { PenyediaPemberitahuan } from './bantuan';
import { ClientAstryx } from './ClientAstryx';
import { DasborAstryx } from './DasborAstryx';
import { GantiSandiAstryx } from './GantiSandiAstryx';
import { IntegrasiCliAstryx } from './IntegrasiCliAstryx';
import { KunciApiAstryx } from './KunciApiAstryx';
import { LogAuditAstryx } from './LogAuditAstryx';
import { LoginAstryx } from './LoginAstryx';
import { ObservabilitasAstryx } from './ObservabilitasAstryx';
import { PengaturanAstryx } from './PengaturanAstryx';
import { PenggunaAstryx } from './PenggunaAstryx';
import { PenyediaAstryx } from './PenyediaAstryx';
import { PermintaanAstryx } from './PermintaanAstryx';
import { PeruteanAstryx } from './PeruteanAstryx';
import { PoolEgressAstryx } from './PoolEgressAstryx';
import { WebhookAstryx } from './WebhookAstryx';

const GRUP_MENU: {
  judul: string;
  butir: { nama: string; ikon: React.ReactNode }[];
}[] = [
  {
    judul: 'Ringkasan & Aktivitas',
    butir: [
      { nama: 'Dasbor', ikon: <LayoutDashboard size={18} /> },
      { nama: 'Permintaan', ikon: <Terminal size={18} /> },
      { nama: 'Observabilitas', ikon: <Activity size={18} /> },
    ],
  },
  {
    judul: 'Penyedia AI & Perutean',
    butir: [
      { nama: 'Penyedia', ikon: <Server size={18} /> },
      { nama: 'Perutean & Failover', ikon: <GitFork size={18} /> },
      { nama: 'Integrasi CLI', ikon: <Code2 size={18} /> },
      { nama: 'Client', ikon: <Laptop size={18} /> },
      { nama: 'Pool Egress', ikon: <Network size={18} /> },
    ],
  },
  {
    judul: 'Akses & Anggaran',
    butir: [
      { nama: 'Kunci API', ikon: <KeyRound size={18} /> },
      { nama: 'Pengguna', ikon: <Users size={18} /> },
      { nama: 'Anggaran & Batas Laju', ikon: <Coins size={18} /> },
    ],
  },
  {
    judul: 'Sistem & Pengaturan',
    butir: [
      { nama: 'Webhook', ikon: <Webhook size={18} /> },
      { nama: 'Log Audit', ikon: <ScrollText size={18} /> },
      { nama: 'Pengaturan', ikon: <Sliders size={18} /> },
    ],
  },
];

type Keadaan = 'memuat' | 'login' | 'ganti-sandi' | 'masuk';

// Peta halaman: setiap butir menu produksi kini permukaan
// Astryx berdata asli (Sprint 1 penuh).
const HALAMAN: Record<string, React.ComponentType> = {
  Dasbor: DasborAstryx,
  Permintaan: PermintaanAstryx,
  Observabilitas: ObservabilitasAstryx,
  Penyedia: PenyediaAstryx,
  'Perutean & Failover': PeruteanAstryx,
  'Integrasi CLI': IntegrasiCliAstryx,
  Client: ClientAstryx,
  'Pool Egress': PoolEgressAstryx,
  'Kunci API': KunciApiAstryx,
  Pengguna: PenggunaAstryx,
  'Anggaran & Batas Laju': AnggaranAstryx,
  Webhook: WebhookAstryx,
  'Log Audit': LogAuditAstryx,
  Pengaturan: PengaturanAstryx,
};

export function PratinjauAstryx() {
  return (
    <PenyediaPemberitahuan>
      <IsiPratinjau />
    </PenyediaPemberitahuan>
  );
}

function IsiPratinjau() {
  const [keadaan, setKeadaan] = useState<Keadaan>('memuat');
  const [principal, setPrincipal] = useState<Principal | null>(null);
  const [halaman, setHalaman] = useState('Dasbor');

  const periksaSesi = useCallback(async () => {
    try {
      const p = await api.auth.me();
      setPrincipal(p);
      setKeadaan(
        p.must_change_password || p.user.must_change_password
          ? 'ganti-sandi'
          : 'masuk',
      );
    } catch {
      setPrincipal(null);
      setKeadaan('login');
    }
  }, []);

  useEffect(() => {
    void periksaSesi();
  }, [periksaSesi]);

  const keluar = async () => {
    try {
      await api.auth.logout();
    } catch {
      // Sesi mungkin sudah berakhir di server; tetap kembali ke Login.
    }
    setPrincipal(null);
    setKeadaan('login');
  };

  if (keadaan === 'memuat') {
    return (
      <VStack gap={2} padding={6}>
        <Heading level={1}>Route-X</Heading>
        <Text type="supporting">Memeriksa sesi…</Text>
      </VStack>
    );
  }
  if (keadaan === 'login') {
    return <LoginAstryx onMasuk={() => void periksaSesi()} />;
  }
  if (keadaan === 'ganti-sandi') {
    return <GantiSandiAstryx onSelesai={() => void periksaSesi()} />;
  }

  const user = principal?.user;
  return (
    <AppShell
      contentPadding={6}
      sideNav={
        <SideNav
          header={
            <SideNavHeading
              heading="Route-X"
              subheading={user?.display_name || user?.email || 'Operator'}
            />
          }
          footer={
            <VStack gap={2}>
              <Text type="supporting">{user?.email ?? ''}</Text>
              <Button label="Keluar" variant="ghost" onClick={() => void keluar()} />
            </VStack>
          }
        >
          {GRUP_MENU.map((grup) => (
            <SideNavSection key={grup.judul} title={grup.judul}>
              {grup.butir.map((b) => (
                <SideNavItem
                  key={b.nama}
                  label={b.nama}
                  icon={b.ikon}
                  isSelected={halaman === b.nama}
                  onClick={() => setHalaman(b.nama)}
                />
              ))}
            </SideNavSection>
          ))}
        </SideNav>
      }
    >
      {(() => {
        const KomponenHalaman = HALAMAN[halaman] ?? DasborAstryx;
        return <KomponenHalaman />;
      })()}
    </AppShell>
  );
}
