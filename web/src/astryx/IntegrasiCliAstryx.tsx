// Integrasi CLI versi Astryx (Sprint 1 penuh): konteks Server
// Host saja (hasil B-1639) — alat yang terdeteksi untuk pengguna
// yang menjalankan layanan di mesin yang sama dengan gateway.
// Konfigurasi memakai api.cli.configure yang sama (mode, target
// model, kunci API), dan skrip ekspor env dari api.cli.exportScript.
import { useCallback, useEffect, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { api, ApiError } from '../api/client';
import { copyTextToClipboard } from '../utils/clipboard';
import type { CLIConfigureRequest, CLIDetectedResponse, CLITool } from '../types';
import { useBeritahu } from './bantuan';

const LABEL_MODE: Record<string, string> = {
  model_only: 'Model Saja',
  routing: 'Perutean',
  combo: 'Kombinasi',
};

export function IntegrasiCliAstryx() {
  const beritahu = useBeritahu();
  const [data, setData] = useState<CLIDetectedResponse | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState<string | null>(null);
  const [alat, setAlat] = useState<CLITool | null>(null);
  const [mode, setMode] = useState('model_only');
  const [target, setTarget] = useState('');
  const [kunciApi, setKunciApi] = useState('');
  const [sibuk, setSibuk] = useState(false);
  const [skripEkspor, setSkripEkspor] = useState<string | null>(null);

  const muat = useCallback(async () => {
    setMemuat(true);
    try {
      const hasil = await api.cli.detected();
      setData(hasil);
      setGalat(null);
    } catch (err) {
      setGalat(err instanceof ApiError ? err.message : 'Gagal memuat daftar alat CLI.');
    } finally {
      setMemuat(false);
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const bukaKonfigurasi = (t: CLITool) => {
    setAlat(t);
    setMode(t.active_mode || t.supported_modes[0] || 'model_only');
    setTarget('');
    setKunciApi('');
  };

  const simpanKonfigurasi = async () => {
    if (!alat) return;
    setSibuk(true);
    try {
      const res = await api.cli.configure({
        tool_id: alat.id,
        mode: mode as CLIConfigureRequest['mode'],
        target: target.trim(),
        api_key: kunciApi.trim() || undefined,
      });
      if (res.success) {
        beritahu(`${alat.name} dikonfigurasi (${LABEL_MODE[mode] ?? mode}).`);
        setAlat(null);
        void muat();
      } else {
        beritahu(res.message || 'Konfigurasi gagal.', 'error');
      }
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal mengonfigurasi alat.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  const tampilkanEkspor = async () => {
    try {
      const res = await api.cli.exportScript();
      setSkripEkspor(res.content);
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal membuat skrip ekspor.', 'error');
    }
  };

  const alatTerdeteksi = data?.tools ?? [];

  return (
    <VStack gap={6}>
      <HStack gap={4}>
        <VStack gap={1}>
          <Heading level={1}>Integrasi CLI</Heading>
          <Text type="supporting">
            Alat CLI yang berjalan sebagai pengguna layanan di server yang sama
            dengan gateway (konteks Server Host).
          </Text>
        </VStack>
        <Button label="Segarkan" variant="secondary" isLoading={memuat} onClick={() => void muat()} />
        <Button label="Skrip Ekspor Env" variant="secondary" onClick={() => void tampilkanEkspor()} />
      </HStack>

      {data && (
        <Text type="supporting">
          Terdeteksi {data.total_detected} dari {data.total_available} alat · URL gateway:{' '}
          {data.gateway_url}
        </Text>
      )}
      {galat && <Banner status="error" title="Gagal memuat" description={galat} />}

      <Grid gap={4} columns={{ minWidth: 300, repeat: 'fit' }}>
        {alatTerdeteksi.map((t) => (
          <Card key={t.id} padding={4}>
            <VStack gap={2}>
              <HStack gap={2}>
                <StatusDot
                  variant={t.installed ? 'success' : 'neutral'}
                  label={t.installed ? 'Terpasang' : 'Tidak terpasang'}
                />
                <Heading level={3}>{t.name}</Heading>
              </HStack>
              <Text type="supporting">{t.description}</Text>
              <Text type="supporting">
                {t.installed
                  ? `Versi ${t.version || '—'} · ${t.path || '—'}`
                  : 'Tidak ditemukan di server ini.'}
              </Text>
              <Text type="supporting">
                Mode aktif: {LABEL_MODE[t.active_mode] ?? t.active_mode}
              </Text>
              <Button
                label="Konfigurasi"
                variant="secondary"
                isDisabled={!t.installed}
                onClick={() => bukaKonfigurasi(t)}
              />
            </VStack>
          </Card>
        ))}
      </Grid>
      {!memuat && alatTerdeteksi.length === 0 && !galat && (
        <Text type="supporting">Belum ada alat yang terdaftar.</Text>
      )}

      <Dialog
        isOpen={alat !== null}
        onOpenChange={(o) => {
          if (!o) setAlat(null);
        }}
        purpose="form"
        padding={6}
        width={520}
      >
        <VStack gap={4}>
          <Heading level={2}>Konfigurasi {alat?.name}</Heading>
          <Selector
            label="Mode"
            options={(alat?.supported_modes ?? []).map((m) => ({
              value: m,
              label: LABEL_MODE[m] ?? m,
            }))}
            value={mode}
            onChange={(v) => setMode(v ?? 'model_only')}
          />
          <TextInput
            label="Target Model"
            value={target}
            onChange={setTarget}
            description="Nama model yang ditulis ke konfigurasi alat (kosongkan untuk bawaan mode)."
          />
          <TextInput
            label="Kunci API"
            type="password"
            value={kunciApi}
            onChange={setKunciApi}
            description="Kunci API gateway untuk alat ini di server host. Kosongkan untuk memakai kunci yang sudah tersimpan."
          />
          <HStack gap={3}>
            <Button label="Batal" variant="secondary" onClick={() => setAlat(null)} />
            <Button label="Terapkan Konfigurasi" variant="primary" isLoading={sibuk} onClick={() => void simpanKonfigurasi()} />
          </HStack>
        </VStack>
      </Dialog>

      <Dialog
        isOpen={skripEkspor !== null}
        onOpenChange={(o) => {
          if (!o) setSkripEkspor(null);
        }}
        padding={6}
        width={640}
      >
        <VStack gap={4}>
          <Heading level={2}>Skrip Ekspor Lingkungan</Heading>
          <TextArea label="Skrip" value={skripEkspor ?? ''} onChange={() => {}} />
          <HStack gap={3}>
            <Button label="Tutup" variant="secondary" onClick={() => setSkripEkspor(null)} />
            <Button
              label="Salin Skrip"
              variant="primary"
              onClick={() => {
                if (skripEkspor) {
                  copyTextToClipboard(skripEkspor)
                    .then(() => beritahu('Skrip disalin.'))
                    .catch(() => beritahu('Gagal menyalin skrip.', 'error'));
                }
              }}
            />
          </HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}
