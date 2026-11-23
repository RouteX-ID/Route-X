// Halaman Log Audit Astryx (Sprint 1): cermin halaman Log
// Audit klasik di atas endpoint yang sama — api.system.auditLogs
// (GET /api/admin/system/audit-logs) dengan filter persis yang
// didukung handler-nya: window atau from eksplisit untuk "Semua
// Waktu", action / resource_type / actor_user_id sebagai
// kecocokan persis yang diterapkan lewat tombol (bukan per
// ketik), limit 25 per halaman seperti klasik.
//
// Paginasi: API audit bersifat kursor searah (hanya
// next_cursor). Tombol Sebelumnya/Berikutnya dibangun di atas
// tumpukan kursor halaman — Sebelumnya memuat ulang halaman
// sebelumnya dengan kursor yang tercatat, Berikutnya memakai
// next_cursor halaman berjalan; halaman yang tampil selalu
// hasil muat utuh satu halaman, tidak ditumpuk.
import { useEffect, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { api } from '../api/client';
import { TabelData } from './bantuan';
import { formatTanggalWaktu } from '../lib/formatWaktu';
import {
  labelAksiAudit,
  labelPeran,
  labelSumberDayaAudit,
} from '../lib/labelStatus';
import { getErrorMessage } from '../utils/error';
import type { AuditLogEntry } from '../types';

// Awal rentang "Semua Waktu": from eksplisit agar backend tidak
// diam-diam memakai bawaan 24 jamnya (pola klasik).
const AWAL_SEMUA_WAKTU = '1970-01-01T00:00:00Z';

const OPSI_JENDELA = [
  { value: '24h', label: '24 Jam' },
  { value: '7d', label: '7 Hari' },
  { value: '30d', label: '30 Hari' },
  { value: 'semua', label: 'Semua Waktu' },
];

const labelAktor = (e: AuditLogEntry): string =>
  e.actor_email || e.actor_user_id || 'Sistem / tidak tercatat';

export function LogAuditAstryx() {
  const [entri, setEntri] = useState<AuditLogEntry[]>([]);
  const [jendela, setJendela] = useState('24h');
  const [aksi, setAksi] = useState('');
  const [jenisSumberDaya, setJenisSumberDaya] = useState('');
  const [aktor, setAktor] = useState('');
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState<string | null>(null);
  const [terpilih, setTerpilih] = useState<AuditLogEntry | null>(null);

  // Paginasi tumpukan kursor: kursorHalaman[i] adalah kursor
  // yang menghasilkan halaman ke-i (indeks 0 = undefined).
  const [kursorHalaman, setKursorHalaman] = useState<Array<string | undefined>>([
    undefined,
  ]);
  const [idxHalaman, setIdxHalaman] = useState(0);
  const [kursorBerikut, setKursorBerikut] = useState<string | undefined>();

  // Penjaga race daftar: respons basi diabaikan.
  const daftarReqRef = useRef(0);

  const muatHalaman = async (kursor: string | undefined) => {
    const reqId = ++daftarReqRef.current;
    setMemuat(true);
    try {
      const params: Record<string, string> = {};
      params.limit = '25';
      if (kursor) params.cursor = kursor;
      if (jendela === 'semua') params.from = AWAL_SEMUA_WAKTU;
      else params.window = jendela;
      if (aksi.trim()) params.action = aksi.trim();
      if (jenisSumberDaya.trim()) params.resource_type = jenisSumberDaya.trim();
      if (aktor.trim()) params.actor_user_id = aktor.trim();

      const res = await api.system.auditLogs(params);
      if (daftarReqRef.current !== reqId) return;
      setEntri(res.items || []);
      setKursorBerikut(res.next_cursor);
      setGalat(null);
    } catch (err) {
      if (daftarReqRef.current !== reqId) return;
      setGalat(getErrorMessage(err, 'Gagal memuat log audit.'));
    } finally {
      if (daftarReqRef.current === reqId) setMemuat(false);
    }
  };

  const muatDariAwal = () => {
    setKursorHalaman([undefined]);
    setIdxHalaman(0);
    void muatHalaman(undefined);
  };

  // Jendela berubah → kembali ke halaman pertama.
  useEffect(() => {
    muatDariAwal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jendela]);

  const halamanBerikutnya = () => {
    if (!kursorBerikut) return;
    const tumpukanBaru = [...kursorHalaman.slice(0, idxHalaman + 1), kursorBerikut];
    setKursorHalaman(tumpukanBaru);
    setIdxHalaman(idxHalaman + 1);
    void muatHalaman(kursorBerikut);
  };

  const halamanSebelumnya = () => {
    if (idxHalaman === 0) return;
    const idxBaru = idxHalaman - 1;
    setIdxHalaman(idxBaru);
    void muatHalaman(kursorHalaman[idxBaru]);
  };

  return (
    <VStack gap={6}>
      <HStack gap={4}>
        <VStack gap={1}>
          <Heading level={1}>Log Audit</Heading>
          <Text type="supporting">
            Jejak aksi administratif pada panel ini: siapa melakukan apa, pada
            sumber daya mana, dan kapan.
          </Text>
        </VStack>
        <Button
          label="Segarkan"
          variant="secondary"
          isLoading={memuat}
          onClick={() => void muatHalaman(kursorHalaman[idxHalaman])}
        />
      </HStack>

      <Card padding={4}>
        <VStack gap={3}>
          <Selector
            label="Rentang Waktu"
            options={OPSI_JENDELA}
            value={jendela}
            onChange={(v) => setJendela(v)}
          />
          <HStack gap={3}>
            <TextInput
              label="Filter Aksi (kecocokan persis)"
              value={aksi}
              onChange={(v) => setAksi(v)}
              description="Contoh: provider.create"
            />
            <TextInput
              label="Filter Jenis Sumber Daya (kecocokan persis)"
              value={jenisSumberDaya}
              onChange={(v) => setJenisSumberDaya(v)}
              description="Contoh: provider"
            />
            <TextInput
              label="Filter Aktor (ID pengguna, kecocokan persis)"
              value={aktor}
              onChange={(v) => setAktor(v)}
              description="UUID pengguna pelaku aksi."
            />
          </HStack>
          <HStack gap={3}>
            <Button
              label="Terapkan Filter"
              variant="secondary"
              isLoading={memuat}
              onClick={muatDariAwal}
            />
            <Text type="supporting">
              {memuat
                ? 'Memuat hasil filter log audit…'
                : `${entri.length} catatan audit pada halaman ${idxHalaman + 1}.`}
            </Text>
          </HStack>
        </VStack>
      </Card>

      {galat && (
        <Banner
          status="error"
          title="Log audit gagal dimuat"
          description={galat}
        />
      )}
      {galat && entri.length > 0 && (
        <Text type="supporting">
          Daftar di bawah adalah data terakhir yang berhasil diterima, bukan
          pengukuran baru.
        </Text>
      )}

      <Card padding={4}>
        <VStack gap={3}>
          {galat && entri.length === 0 ? (
            <Text type="supporting">
              Catatan audit belum dapat dimuat karena muatan gagal. Gunakan
              tombol Segarkan untuk mencoba lagi.
            </Text>
          ) : (
            <TabelData
              data={entri}
              idKey="id"
              columns={[
                {
                  key: 'occurred_at',
                  header: 'Waktu',
                  renderCell: (e: AuditLogEntry) =>
                    formatTanggalWaktu(e.occurred_at),
                },
                {
                  key: 'actor_email',
                  header: 'Aktor',
                  renderCell: (e: AuditLogEntry) => (
                    <VStack gap={0}>
                      <Text>{labelAktor(e)}</Text>
                      {e.actor_role && (
                        <Text type="supporting">{labelPeran(e.actor_role)}</Text>
                      )}
                    </VStack>
                  ),
                },
                {
                  key: 'action',
                  header: 'Aksi',
                  renderCell: (e: AuditLogEntry) => (
                    <VStack gap={0}>
                      <Button
                        label={labelAksiAudit(e.action)}
                        variant="ghost"
                        onClick={() => setTerpilih(e)}
                      />
                      {labelAksiAudit(e.action) !== e.action && (
                        <Text type="supporting">{e.action}</Text>
                      )}
                    </VStack>
                  ),
                },
                {
                  key: 'resource_type',
                  header: 'Target',
                  renderCell: (e: AuditLogEntry) => (
                    <VStack gap={0}>
                      <Text>{labelSumberDayaAudit(e.resource_type)}</Text>
                      {e.resource_id && (
                        <Text type="supporting">{e.resource_id}</Text>
                      )}
                    </VStack>
                  ),
                },
                {
                  key: 'ip',
                  header: 'IP',
                  renderCell: (e: AuditLogEntry) => e.ip || '—',
                },
              ]}
              emptyState={
                <Text type="supporting">
                  {memuat
                    ? 'Memuat log audit…'
                    : 'Belum ada catatan audit pada rentang dan filter ini. Coba rentang waktu yang lebih panjang atau longgarkan filter.'}
                </Text>
              }
            />
          )}
          <HStack gap={3}>
            <Button
              label="Sebelumnya"
              variant="secondary"
              isDisabled={idxHalaman === 0 || memuat}
              onClick={halamanSebelumnya}
            />
            <Text type="supporting">Halaman {idxHalaman + 1}</Text>
            <Button
              label="Berikutnya"
              variant="secondary"
              isDisabled={!kursorBerikut || memuat}
              onClick={halamanBerikutnya}
            />
          </HStack>
        </VStack>
      </Card>

      <Dialog
        isOpen={terpilih !== null}
        onOpenChange={(o) => {
          if (!o) setTerpilih(null);
        }}
        purpose="form"
        padding={6}
      >
        {terpilih && (
          <VStack gap={4}>
            <Heading level={2}>Detail Catatan Audit</Heading>
            <Text type="supporting">
              {formatTanggalWaktu(terpilih.occurred_at)}
            </Text>
            <VStack gap={2}>
              <Text type="label">Aksi</Text>
              <Text>
                {labelAksiAudit(terpilih.action)}
                {labelAksiAudit(terpilih.action) !== terpilih.action
                  ? ` (${terpilih.action})`
                  : ''}
              </Text>
              <Text type="label">Aktor</Text>
              <Text>
                {labelAktor(terpilih)}
                {terpilih.actor_role ? ` · ${labelPeran(terpilih.actor_role)}` : ''}
              </Text>
              <Text type="label">Sumber Daya</Text>
              <Text>
                {labelSumberDayaAudit(terpilih.resource_type)}
                {labelSumberDayaAudit(terpilih.resource_type) !==
                terpilih.resource_type
                  ? ` (${terpilih.resource_type})`
                  : ''}
                {terpilih.resource_id ? ` · ${terpilih.resource_id}` : ''}
              </Text>
              {terpilih.ip && (
                <>
                  <Text type="label">Alamat IP</Text>
                  <Text>{terpilih.ip}</Text>
                </>
              )}
              {terpilih.request_id && (
                <>
                  <Text type="label">ID Permintaan</Text>
                  <Text>{terpilih.request_id}</Text>
                </>
              )}
              {terpilih.user_agent && (
                <>
                  <Text type="label">User Agent</Text>
                  <Text type="supporting">{terpilih.user_agent}</Text>
                </>
              )}
              {terpilih.metadata &&
                Object.keys(terpilih.metadata).length > 0 && (
                  <>
                    <Text type="label">Metadata</Text>
                    <Text type="supporting">
                      {JSON.stringify(terpilih.metadata, null, 2)}
                    </Text>
                  </>
                )}
            </VStack>
            <Button
              label="Tutup"
              variant="ghost"
              onClick={() => setTerpilih(null)}
            />
          </VStack>
        )}
      </Dialog>
    </VStack>
  );
}
