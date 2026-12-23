import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Terminal, RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import { Button } from '../components/common/Button';
import { EmptyState } from '../components/common/EmptyState';
import { PageHeader } from '../components/common/PageHeader';
import type { CLITool, CLIDetectedResponse, Model, RoutingRule, APIKey } from '../types';
import { useToast } from '../context/ToastContext';
import { copyTextToClipboard } from '../utils/clipboard';
import { QueryError } from '../components/common/QueryError';
import { PeringatanDaftarTerpotong } from '../components/common/PeringatanDaftarTerpotong';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import { Skeleton } from '../components/common/Skeleton';
import type { ToolConfig, DiagStatus } from '../components/cli/types';
import { extractDynamicComboOptions } from '../components/cli/types';
import { PanduanShellCli } from '../components/cli/PanduanShellCli';
import { RingkasanCli } from '../components/cli/RingkasanCli';
import { kelasPanelDaftar } from '../components/common/kelasDaftar';
import { CLIApiKeyToolbar } from '../components/cli/CLIApiKeyToolbar';
import { CLIFilterToolbar } from '../components/cli/CLIFilterToolbar';
import { verifikasiHasilApply } from '../components/cli/statusTool';
import { useDaftarkanPemeriksaKotor } from '../lib/useDaftarkanPemeriksaKotor';
import { CLIToolCard } from '../components/cli/CLIToolCard';
import { CLIExportModal } from '../components/cli/CLIExportModal';
import { basisGateway } from '../lib/alamatGateway';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';
import type { NilaiInterpolasi } from '../lib/bahasa/inti';
import { getErrorMessage, pesanGalatMentah } from '../utils/error';
import { useStatusSalin } from '../lib/useStatusSalin';
import { EVENT_CLI_TUJUAN, ambilTujuanCLITertunda } from '../lib/tujuanCLI';

// B-1932 (audit Astra CL03): bentuk jawaban inferensi minimum per
// dialek. res.ok saja bukan bukti layanan inferensi siap — halaman
// perantara HTML 200, 204 kosong, JSON rusak, dan JSON galat
// berstatus 2xx semuanya lolos pemeriksaan lama. Objek galat
// (field error) tidak pernah sah walau statusnya 2xx.
function jawabanInferensiSah(dialekAnthropic: boolean, nilai: unknown): boolean {
  if (typeof nilai !== 'object' || nilai === null || Array.isArray(nilai)) return false;
  const obj = nilai as Record<string, unknown>;
  if ('error' in obj && obj.error != null) return false;
  if (dialekAnthropic) {
    // Sisa CL03: content wajib non-kosong dan elemen pertama objek
    // ber-type string — gateway menyisipkan blok teks kosong bila
    // tidak ada blok, jadi array kosong bukan jawaban gateway ini.
    // Teks kosong tetap sah (tanpa tuntutan teks non-kosong).
    if (obj.type !== 'message' || !Array.isArray(obj.content) || obj.content.length === 0) {
      return false;
    }
    const pertama: unknown = obj.content[0];
    return (
      typeof pertama === 'object' &&
      pertama !== null &&
      typeof (pertama as Record<string, unknown>).type === 'string'
    );
  }
  if (!Array.isArray(obj.choices) || obj.choices.length === 0) return false;
  const pilihan: unknown = obj.choices[0];
  if (typeof pilihan !== 'object' || pilihan === null) return false;
  const p = pilihan as Record<string, unknown>;
  if (typeof p.text === 'string') return true;
  // Sisa CL03: message objek kosong bukan jawaban dari jalur mana
  // pun — wajib memuat minimal satu kunci yang dikenal. content
  // kosong/null + tool_calls dan reasoning-saja tetap sah.
  if (typeof p.message !== 'object' || p.message === null || Array.isArray(p.message)) {
    return false;
  }
  const pesan = p.message as Record<string, unknown>;
  return [
    'role',
    'content',
    'tool_calls',
    'refusal',
    'reasoning_content',
    'function_call',
    'audio',
  ].some((kunci) => kunci in pesan);
}

function tanpaKunci<T>(peta: Record<string, T>, id: string): Record<string, T> {
  if (!(id in peta)) return peta;
  const sisa = { ...peta };
  delete sisa[id];
  return sisa;
}

const CATEGORIES = [
  'all',
  'Coding Agent',
  'Developer Agent',
  'Terminal Assistant',
  'Local LLM',
  'Git Automation',
  'Workflow & Prompts',
  'DevOps & SRE',
];

export const CLIIntegrations: React.FC = () => {
  const { toast } = useToast();
  const { t, tJamak, bahasa } = useBahasa();
  const [data, setData] = useState<CLIDetectedResponse | null>(null);
  const [models, setModels] = useState<Model[]>([]);
  const [rules, setRules] = useState<RoutingRule[]>([]);
  const [registeredKeys, setRegisteredKeys] = useState<APIKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // Galat muat disimpan sebagai kunci (pesan frontend) atau galat
  // aslinya (dirender getErrorMessage saat tampil: kunci frontend
  // ikut saklar bahasa, pesan backend tetap apa adanya).
  const [loadError, setLoadError] = useState<{ kunci: KunciBahasa } | { galat: unknown } | null>(null);
  // Sumber data pilihan (model/aturan/kunci) yang terpotong saat dimuat
  // (sisa V-FF-28): pilihan konfigurasi yang tidak terbaca utuh wajib
  // menampilkan peringatan, bukan tampil seolah lengkap.
  const [sumberTerpotong, setSumberTerpotong] = useState<KunciBahasa[]>([]);
  // Daftar pendamping yang GAGAL dimuat (B-225) — terpisah dari
  // penanda terpotong: gagal ≠ terpotong ≠ kosong betulan.
  const [sumberGagal, setSumberGagal] = useState<KunciBahasa[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [mainTab, setMainTab] = useState<'installed' | 'all'>('installed');
  // B-489: tujuan tool dari Command Palette (App menyimpannya di
  // sessionStorage sesaat sebelum navigasi ke halaman ini) —
  // dikonsumsi SATU kali: saring tampilan ke tool itu pada tab
  // "semua" supaya kartu konfigurasinya langsung terlihat.
  //
  // B-513: konsumsi tidak lagi hanya saat mount. Bila operator
  // SUDAH berada di halaman ini, navigasi palet tidak mengubah
  // path dan halaman tidak ter-mount ulang — pilihan dulu hilang
  // senyap dan entri storage tertinggal basi untuk kunjungan
  // berikutnya. Kini konsumsi yang sama berjalan juga pada event
  // 'routex:cli-tujuan' (ditembakkan App tepat sesudah menulis
  // storage) dan saat jendela kembali fokus.
  useEffect(() => {
    const konsumsiTujuan = () => {
      // UI02 zip kedua: niat memori tepat-sekali dari App adalah
      // sumber utama (muatan event/toolId); sessionStorage lama
      // tetap dibaca sebagai cadangan agar tujuan yang ditulis
      // jalur lama tetap terkonsumsi sekali.
      let tujuan: string | null = ambilTujuanCLITertunda();
      if (!tujuan) {
        try {
          tujuan = sessionStorage.getItem('routex_cli_tujuan');
          if (tujuan) sessionStorage.removeItem('routex_cli_tujuan');
        } catch {
          tujuan = null;
        }
      }
      if (tujuan) {
        setMainTab('all');
        setSelectedCategory('all');
        setSearchQuery(tujuan);
      }
    };
    konsumsiTujuan();
    window.addEventListener(EVENT_CLI_TUJUAN, konsumsiTujuan);
    window.addEventListener('focus', konsumsiTujuan);
    return () => {
      window.removeEventListener(EVENT_CLI_TUJUAN, konsumsiTujuan);
      window.removeEventListener('focus', konsumsiTujuan);
    };
  }, []);

  // Kunci API global pengguna untuk menghasilkan skrip terminal siap pakai
  const [userApiKey, setUserApiKey] = useState<string>(() => {
    try {
      const legacy = localStorage.getItem('routex_cli_apikey');
      if (legacy !== null) {
        sessionStorage.setItem('routex_cli_apikey', legacy);
        localStorage.removeItem('routex_cli_apikey');
      }
      return sessionStorage.getItem('routex_cli_apikey') || '';
    } catch {
      return '';
    }
  });
  const [showGlobalKey, setShowGlobalKey] = useState(false);

  // Status form lokal per tool { [toolId]: { mode, target, apiKey } }
  const [toolConfigs, setToolConfigs] = useState<Record<string, ToolConfig>>({});
  // B-1233 (Putaran #27): potret awal per tool — konfigurasi form
  // saat terakhir termuat (loadData) atau terakhir berhasil
  // diterapkan (handleApply). Edit form yang menyimpang dari potret
  // adalah perubahan belum diterapkan yang didaftarkan ke penjaga
  // navigasi global di bawah; tool tanpa potret tidak kotor.
  const [toolConfigsAwal, setToolConfigsAwal] = useState<Record<string, ToolConfig>>({});

  // B-1630: ingatan target per mode per tool. Mengganti tab Mode
  // menulis ulang target ke bawaan mode tujuan, jadi tanpa ingatan
  // ini perjalanan pulang-pergi (model → routing → model) tidak
  // memulihkan target awal dan penanda kotor B-1233 tidak pernah
  // pulih walau operator tidak menyunting apa pun. Target yang
  // tampil pada suatu mode dicatat saat mode itu ditinggalkan dan
  // dipulihkan setia saat operator kembali ke mode itu.
  const [targetPerMode, setTargetPerMode] = useState<
    Record<string, Partial<Record<ToolConfig['mode'], string>>>
  >({});
  // CL01 (B-1930): konflik pindai ulang per tool — pasangan
  // mode/target host terbaru yang bertabrakan dengan draf operator.
  // Draf dipertahankan; konflik tampil di kartu sebelum Terapkan.
  const [konflikPindai, setKonflikPindai] = useState<
    Record<string, { mode: ToolConfig['mode']; target: string }>
  >({});
  // CL01: cermin ref formulir/potret/ingatan agar rekonsiliasi
  // loadData membaca keadaan TERKINI saat respons pindai tiba —
  // termasuk edit yang dibuat selagi pindai tertunda — bukan
  // closure saat tombol Pindai Ulang ditekan.
  const toolConfigsRef = useRef<Record<string, ToolConfig>>({});
  const toolConfigsAwalRef = useRef<Record<string, ToolConfig>>({});
  const targetPerModeRef = useRef<
    Record<string, Partial<Record<ToolConfig['mode'], string>>>
  >({});
  useEffect(() => { toolConfigsRef.current = toolConfigs; }, [toolConfigs]);
  useEffect(() => { toolConfigsAwalRef.current = toolConfigsAwal; }, [toolConfigsAwal]);
  useEffect(() => { targetPerModeRef.current = targetPerMode; }, [targetPerMode]);
  // CL01: nomor urut pindai — hasil pindai lama yang selesai
  // belakangan tidak boleh menimpa hasil pindai yang lebih baru.
  const urutanPindaiRef = useRef(0);
  // Nomor urut per panggilan cli.detected — pindai penuh DAN pindai
  // verifikasi sesudah apply. Hasil yang diminta lebih dulu tetapi tiba
  // belakangan tidak menimpa hasil yang diminta lebih akhir.
  const nomorDeteksiRef = useRef(0);
  const deteksiTerpasangRef = useRef<{ nomor: number; data: CLIDetectedResponse } | null>(null);
  const pasangDeteksi = (nomor: number, hasil: CLIDetectedResponse): CLIDetectedResponse => {
    const terpasang = deteksiTerpasangRef.current;
    if (terpasang && terpasang.nomor > nomor) return terpasang.data;
    deteksiTerpasangRef.current = { nomor, data: hasil };
    setData(hasil);
    return hasil;
  };

  // B-1233: kotor per tool = field mode/target/apiKey form berbeda
  // dari potret awalnya. Terdaftar selama halaman terpasang lewat
  // hook bersama penjaga navigasi (Putaran #27).
  const toolKotor = (toolId: string): boolean => {
    const awal = toolConfigsAwal[toolId];
    if (!awal) return false;
    const kini = toolConfigs[toolId];
    return kini.mode !== awal.mode || kini.target !== awal.target || kini.apiKey !== awal.apiKey;
  };
  const adaToolKotor = Object.keys(toolConfigs).some(toolKotor);
  useDaftarkanPemeriksaKotor(true, adaToolKotor);
  // CL02 (B-1931): himpunan ID tool yang sedang menerapkan —
  // slot tunggal lama membuat klik kartu B membebaskan penjaga
  // kartu A yang masih berjalan (klik A-B-A = dua POST untuk A).
  const [applyingTools, setApplyingTools] = useState<ReadonlySet<string>>(new Set());
  // B-1047 (Putaran #19 K-06): ref sinkron kembaran applyingTools —
  // lapis 1 handleApply, sejajar guard B-1027 pada handleTestConnection
  // di berkas yang sama (state saja tak menahan klik sebelum render).
  const [applySuccess, setApplySuccess] = useState<Record<string, { kunci: KunciBahasa; nilai?: Record<string, string> }>>({});
  // Peringatan verifikasi sesudah apply (Fase 2 R4): konfigurasi tersimpan
  // tetapi pindai ulang tidak cocok — tidak boleh tertutup pesan sukses.
  const [applyWarning, setApplyWarning] = useState<Record<string, { kunci: KunciBahasa; nilai?: NilaiInterpolasi }>>({});
  const [copiedKey, tandaiCopiedKey] = useStatusSalin<string | null>(null);
  // B-928: timer sukses apply disimpan sebagai peta per toolId —
  // apply ulang tool yang sama membersihkan timer lamanya dulu
  // (clear per kunci, selaras pola clear-before-set B-921). Larik
  // push lama menumpuk timer kunci-sama: timer apply pertama dapat
  // menghapus pesan sukses apply kedua sebelum genap 4 detik.
  const applyTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const applyingToolsRef = useRef(new Set<string>());

  useEffect(() => {
    return () => {
      applyTimersRef.current.forEach((t) => clearTimeout(t));
      applyTimersRef.current.clear();
    };
  }, []);

  // Live Protocol Diagnostics status: menguji langsung endpoint inferensi asli
  const [diagStatus, setDiagStatus] = useState<Record<string, DiagStatus>>({});

  // B-1639: halaman ini MURNI konteks Server Host — tidak ada lagi
  // pilihan konteks lingkungan. Alur laptop/PC (klien luar) pindah ke
  // halaman Client dengan kunci khusus perangkatnya sendiri.

  // B-1933 (audit Astra CL04): basis alamat gateway berasal dari
  const publicBaseURL = useMemo(() => basisGateway(data?.gateway_url), [data?.gateway_url]);

  // Temukan aturan combo dinamis dari database. bahasa: deskripsi
  // fallback combo hasil terjemahan ikut saklar bahasa (Blacksmith
  // ronde 1 PR #170 temuan 5).
  const dynamicComboOptions = useMemo(
    () => extractDynamicComboOptions(rules),
    [rules, bahasa],
  );

  // Modal skrip ekspor global
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [panduanTerbuka, setPanduanTerbuka] = useState(false);

  const loadData = async () => {
    const urutanPindai = ++urutanPindaiRef.current;
    const nomorDeteksi = ++nomorDeteksiRef.current;
    try {
      setRefreshing(true);
      const [cliRes, modelsRes, rulesRes, apiKeysRes] = await Promise.allSettled([
        api.cli.detected(),
        api.models.listAll(),
        api.routing.listAll(),
        api.apiKeys.listAll(),
      ]);
      if (urutanPindai !== urutanPindaiRef.current) return;

      // B-545: keadaan kesegaran sumber PENDAMPING diperbarui dari
      // hasil sumber itu sendiri, INDEPENDEN dari nasib sumber
      // utama. Versi lama memproses hasil pendamping hanya di
      // cabang cli berhasil — kegagalan SERENTAK cli+pendamping
      // membuang hasil pendamping seluruhnya, sehingga banner
      // "sebagian data gagal dimuat" tidak pernah muncul dan
      // gerbang klaim (B-512/B-525, yang membaca sumberGagal)
      // menilai dari keadaan BASI muatan sebelumnya: sumber yang
      // baru saja gagal bisa terbaca "tidak gagal" dan klaim
      // definitif atas katalog hidup lagi. Kini tiap sumber
      // dicatat/dibersihkan pada muatan yang benar-benar
      // menyangkutnya, dua arah.
      const modelsList = modelsRes.status === 'fulfilled' ? modelsRes.value?.items || [] : [];
      const rulesList = rulesRes.status === 'fulfilled' ? rulesRes.value?.items || [] : [];
      const keysList = apiKeysRes.status === 'fulfilled' ? apiKeysRes.value?.items || [] : [];

      setModels(modelsList);
      setRules(rulesList);
      setRegisteredKeys(keysList);

      const terpotong: KunciBahasa[] = [];
      if (modelsRes.status === 'fulfilled' && modelsRes.value?.terpotong) terpotong.push('cli.sumberModel');
      if (rulesRes.status === 'fulfilled' && rulesRes.value?.terpotong) terpotong.push('cli.sumberAturanRouting');
      if (apiKeysRes.status === 'fulfilled' && apiKeysRes.value?.terpotong) terpotong.push('cli.sumberKunciApi');
      setSumberTerpotong(terpotong);

      // Kegagalan memuat daftar pendamping harus TERLIHAT (B-225):
      // versi lama mengubahnya menjadi daftar kosong tanpa jejak,
      // sehingga pemilih target tampil kosong seolah memang tidak
      // ada model/aturan/kunci yang terdaftar.
      const gagal: KunciBahasa[] = [];
      if (modelsRes.status === 'rejected') gagal.push('cli.sumberModel');
      if (rulesRes.status === 'rejected') gagal.push('cli.sumberAturanRouting');
      if (apiKeysRes.status === 'rejected') gagal.push('cli.sumberKunciApi');
      setSumberGagal(gagal);

      if (cliRes.status === 'fulfilled' && cliRes.value) {
        const hasilDeteksi = pasangDeteksi(nomorDeteksi, cliRes.value);

        const comboOpts = extractDynamicComboOptions(rulesList);
        const initialConfigs: Record<string, ToolConfig> = {};
        hasilDeteksi.tools.forEach((t: CLITool) => {
          const mode = t.active_mode || 'model_only';
          const fallback =
            mode === 'routing'
              ? rulesList[0]?.name || ''
              : mode === 'combo'
              ? comboOpts[0]?.value || ''
              : modelsList[0]?.model_id || '';
          initialConfigs[t.id] = {
            mode,
            target: t.active_target || fallback,
            apiKey: '',
          };
        });
        // CL01 (B-1930): rekonsiliasi per tool, bukan prioritas
        // mutlak state lama (audit F7 lama mempertahankan draf
        // tetapi ikut membekukan formulir BERSIH pada nilai host
        // lama). Pasangan mode/target dibandingkan dengan potret
        // sebelum pindai: pasangan bersih mengadopsi nilai host
        // terbaru beserta potretnya; pasangan draf dipertahankan,
        // potret mengikuti host (draf tetap kotor terhadap host),
        // dan tabrakan host-vs-draf dicatat sebagai konflik yang
        // tampil di kartu. apiKey tidak pernah datang dari host:
        // draf dan potretnya selalu dipertahankan apa adanya.
        const prevConfigs = toolConfigsRef.current;
        const prevAwal = toolConfigsAwalRef.current;
        const merged: Record<string, ToolConfig> = {};
        const mergedAwal: Record<string, ToolConfig> = {};
        const konflikBaru: Record<string, { mode: ToolConfig['mode']; target: string }> = {};
        const ingatanBaru = { ...targetPerModeRef.current };
        hasilDeteksi.tools.forEach((t: CLITool) => {
          const server = initialConfigs[t.id];
          const prev = prevConfigs[t.id];
          const awal = prevAwal[t.id];
          if (!prev || !awal) {
            merged[t.id] = server;
            mergedAwal[t.id] = server;
            delete ingatanBaru[t.id];
            return;
          }
          const pasanganBersih = prev.mode === awal.mode && prev.target === awal.target;
          const hostBerubah = server.mode !== awal.mode || server.target !== awal.target;
          if (pasanganBersih) {
            merged[t.id] = { ...server, apiKey: prev.apiKey };
            mergedAwal[t.id] = { ...server, apiKey: awal.apiKey };
            // Ingatan target per mode lama basi begitu host
            // mengganti pasangan bersih — jangan hidupkan lagi
            // target lama saat operator berganti mode pulang-pergi.
            if (hostBerubah) delete ingatanBaru[t.id];
          } else {
            merged[t.id] = prev;
            mergedAwal[t.id] = { ...server, apiKey: awal.apiKey };
            if (hostBerubah) {
              // CL01 (sensus zip kedua): selaraskan ingatan
              // targetPerMode pada cabang draf. Entri ingatan
              // untuk mode host yang sama persis dengan potret
              // lama adalah sisa keadaan bersih, bukan pilihan
              // draf operator — ganti dengan target host terbaru
              // agar perjalanan mode pulang-pergi sesudah konflik
              // tidak menghidupkan target host lama. Entri yang
              // menyimpang dari potret adalah draf operator dan
              // dipertahankan apa adanya.
              const ingatanTool = ingatanBaru[t.id];
              if (
                ingatanTool &&
                server.mode === awal.mode &&
                ingatanTool[server.mode] === awal.target
              ) {
                ingatanBaru[t.id] = { ...ingatanTool, [server.mode]: server.target };
              }
              if (server.mode !== prev.mode || server.target !== prev.target) {
                konflikBaru[t.id] = { mode: server.mode, target: server.target };
              }
            }
          }
        });
        toolConfigsRef.current = merged;
        toolConfigsAwalRef.current = mergedAwal;
        targetPerModeRef.current = ingatanBaru;
        setToolConfigs(merged);
        setToolConfigsAwal(mergedAwal);
        setKonflikPindai(konflikBaru);
        setTargetPerMode(ingatanBaru);
        setLoadError(null);
      } else if ((deteksiTerpasangRef.current?.nomor ?? 0) < nomorDeteksi) {
        if (cliRes.status === 'rejected') {
          const err = cliRes.reason;
          setLoadError({ galat: err });
        } else {
          setLoadError({ kunci: 'cli.gagalMemuatStatusCli' });
        }
      }
    } catch (err: unknown) {
      if (urutanPindai === urutanPindaiRef.current) {
        setLoadError({ galat: err });
      }
    } finally {
      if (urutanPindai === urutanPindaiRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  // Hasil uji hanya berlaku untuk mode/target/kunci saat uji dimulai:
  // begitu salah satunya berubah, uji yang berjalan dibatalkan dan
  // hasil lamanya dibuang. Tanpa toolId = semua alat (kunci bersama).
  const kontrolerUjiRef = useRef(new Map<string, AbortController>());
  const buangHasilUji = (toolId?: string) => {
    const daftar = toolId ? [toolId] : [...kontrolerUjiRef.current.keys()];
    daftar.forEach((id) => {
      const kontroler = kontrolerUjiRef.current.get(id);
      kontrolerUjiRef.current.delete(id);
      kontroler?.abort();
    });
    setDiagStatus((prev) => (toolId ? tanpaKunci(prev, toolId) : {}));
  };
  const buangHasilTerapkan = (toolId: string) => {
    setApplyWarning((prev) => tanpaKunci(prev, toolId));
    setApplySuccess((prev) => tanpaKunci(prev, toolId));
  };
  useEffect(() => {
    const kontroler = kontrolerUjiRef.current;
    return () => {
      kontroler.forEach((k) => k.abort());
      kontroler.clear();
    };
  }, []);

  const handleModeChange = (toolId: string, mode: 'model_only' | 'routing' | 'combo') => {
    const current = toolConfigs[toolId];
    if (!current || current.mode === mode) return;
    buangHasilUji(toolId);
    buangHasilTerapkan(toolId);
    // B-1630: catat target mode yang ditinggalkan ke ingatan per
    // mode, lalu tentukan target mode tujuan: dari ingatan bila
    // mode itu pernah dikunjungi, dari potret awal bila modenya
    // sama dengan mode potret, selain itu bawaan daftar mode itu
    // (perilaku lama untuk kunjungan pertama).
    const ingatan: Partial<Record<ToolConfig['mode'], string>> = {
      ...(targetPerMode[toolId] ?? {}),
      [current.mode]: current.target,
    };
    let newTarget = ingatan[mode];
    if (newTarget === undefined) {
      const awal = toolConfigsAwal[toolId];
      if (awal && awal.mode === mode) {
        newTarget = awal.target;
      } else if (mode === 'model_only') {
        newTarget = models[0]?.model_id || '';
      } else if (mode === 'routing') {
        newTarget = rules[0]?.name || '';
      } else {
        newTarget = dynamicComboOptions[0]?.value || '';
      }
    }
    setTargetPerMode((prev) => ({ ...prev, [toolId]: ingatan }));
    setToolConfigs((prev) => ({
      ...prev,
      [toolId]: {
        ...prev[toolId],
        mode,
        target: newTarget,
      },
    }));
    const konflik = konflikPindai[toolId];
    if (konflik && konflik.mode === mode && konflik.target === newTarget) {
      setKonflikPindai((prev) => {
        const next = { ...prev };
        delete next[toolId];
        return next;
      });
    }
  };

  const handleTargetChange = (toolId: string, target: string) => {
    buangHasilUji(toolId);
    buangHasilTerapkan(toolId);
    setToolConfigs((prev) => ({
      ...prev,
      [toolId]: {
        ...prev[toolId],
        target,
      },
    }));
    const konflik = konflikPindai[toolId];
    if (konflik && konflik.target === target && konflik.mode === toolConfigs[toolId]?.mode) {
      setKonflikPindai((prev) => {
        const next = { ...prev };
        delete next[toolId];
        return next;
      });
    }
  };

  const handleKunciGlobalChange = (kunci: string) => {
    buangHasilUji();
    setUserApiKey(kunci);
  };

  const handleApiKeyChange = (toolId: string, apiKey: string) => {
    buangHasilUji(toolId);
    setToolConfigs((prev) => ({
      ...prev,
      [toolId]: {
        ...prev[toolId],
        apiKey,
      },
    }));
  };

  const handleApply = async (toolId: string) => {
    const config = toolConfigs[toolId];
    if (!config) return;
    // B-1047: pertahanan lapis kedua di belakang tombol Terapkan
    // yang nonaktif di CLIToolCard — tidak ada cli.configure kedua
    // atas tool yang sama selama apply pertamanya berjalan (pola
    // B-1027 pada handleTestConnection; ref sinkron agar klik
    // sebelum render ulang pun tertahan).
    if (applyingToolsRef.current.has(toolId)) return;
    // B-692 (Fase 35): pertahanan lapis kedua di belakang
    // tombol Terapkan yang nonaktif di CLIToolCard — mode
    // model_only tidak boleh mengirim cli.configure dengan
    // target dari daftar model yang gagal dimuat.
    if (config.mode === 'model_only' && sumberGagal.includes('cli.sumberModel')) return;
    // B-712 (Fase 36): simetri per mode — target routing/combo
    // berasal dari rules; rules gagal berarti target basi.
    if ((config.mode === 'routing' || config.mode === 'combo') && sumberGagal.includes('cli.sumberAturanRouting')) return;
    // Target kosong tidak dikirim (tombolnya pun nonaktif di baris).
    if (!config.target) return;

    // CL02: klaim ID sendiri sesudah validasi, sebelum await.
    applyingToolsRef.current.add(toolId);
    setApplyingTools(new Set(applyingToolsRef.current));
    try {
      const effectiveKey = config.apiKey || userApiKey || undefined;
      const res = await api.cli.configure({
        tool_id: toolId,
        mode: config.mode,
        target: config.target,
        api_key: effectiveKey,
      });

      if (res.success) {
        // B-1233: konfigurasi yang baru diterapkan menjadi potret
        // bersih tool ini — penjaga navigasi tidak lagi menahan
        // perpindahan atas edit yang sudah diterapkan ini.
        setToolConfigsAwal((prev) => ({ ...prev, [toolId]: { ...config } }));
        setKonflikPindai((prev) => {
          if (!prev[toolId]) return prev;
          const next = { ...prev };
          delete next[toolId];
          return next;
        });
        // Verifikasi sesudah apply (Fase 2 R4): pindai ulang daftar tool
        // dan cocokkan keadaan tool ini dengan yang baru diterapkan.
        // Pesan sukses penuh hanya bila pindai ulang membuktikannya;
        // ketidakcocokan tampil sebagai peringatan berisi keadaan aktual.
        setApplyWarning((prev) => {
          const next = { ...prev };
          delete next[toolId];
          return next;
        });
        let terverifikasi = false;
        let alasanVerifikasi: { kunci: KunciBahasa; nilai?: NilaiInterpolasi } = {
          kunci: 'cli.pindaianUlangTidakTersedia',
        };
        try {
          const nomorDeteksi = ++nomorDeteksiRef.current;
          const segar = await api.cli.detected();
          pasangDeteksi(nomorDeteksi, segar);
          // B-553: pindaian ulang verifikasi adalah muatan SEGAR
          // sumber utama yang BERHASIL — banner basi sumber itu
          // (dari Pindai Ulang yang gagal sebelumnya) dibersihkan,
          // sama seperti loadData membersihkannya pada muatan
          // penuh yang berhasil. Kesegaran dicatat per sumber:
          // keberhasilan satu muatan membersihkan penanda sumber
          // itu sendiri, bukan menunggu muatan penuh berikutnya.
          setLoadError(null);
          const ver = verifikasiHasilApply(
            segar.tools.find((t) => t.id === toolId),
            config.mode,
            config.target,
          );
          terverifikasi = ver.ok;
          if (ver.alasan) alasanVerifikasi = ver.alasan;
        } catch {
          alasanVerifikasi = { kunci: 'cli.pindaianUlangTidakTersedia' };
          // Pindai ulang gagal: tampilkan hasil respons configure apa
          // adanya, tetapi tetap tandai belum terverifikasi di bawah.
          setData((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              tools: prev.tools.map((t) => (t.id === toolId ? res.tool : t)),
            };
          });
        }

        if (terverifikasi) {
          setApplySuccess((prev) => ({
            ...prev,
            [toolId]: { kunci: 'cli.konfigurasiTersimpanTerverifikasi' },
          }));
          // B-928: clear per kunci sebelum memasang timer baru —
          // apply ulang < 4 dtk memulai hitung mundur pesan sukses
          // dari awal, bukan mewarisi deadline apply sebelumnya.
          const timerLama = applyTimersRef.current.get(toolId);
          if (timerLama) clearTimeout(timerLama);
          applyTimersRef.current.set(
            toolId,
            setTimeout(() => {
              applyTimersRef.current.delete(toolId);
              setApplySuccess((prev) => {
                const next = { ...prev };
                delete next[toolId];
                return next;
              });
            }, 4000),
          );
        } else {
          // Peringatan menetap menyimpan ALASAN berkunci; kalimat
          // pembungkusnya diterjemahkan kartu saat render agar dua
          // lapisnya ikut saklar bahasa (temuan 5).
          setApplyWarning((prev) => ({ ...prev, [toolId]: alasanVerifikasi }));
          toast.warn(
            t('cli.konfigurasiTersimpanVerifikasiGagal', {
              tool: res.tool?.name || toolId,
              pesan: t(alasanVerifikasi.kunci, alasanVerifikasi.nilai),
            }),
            t('cli.verifikasiKonfigurasiJudul'),
          );
        }
      } else {
        // Backend menjawab 2xx tetapi menolak: jangan diam.
        toast.error(
          t('cli.gagalMenerapkanKonfigurasi', { pesan: res.message || t('cli.galatTidakDiketahui') }),
          t('cli.gagalKonfigurasiJudul'),
        );
      }
    } catch (err: unknown) {
      const msg = pesanGalatMentah(err);
      toast.error(
        t('cli.gagalMenerapkanKonfigurasi', { pesan: msg || t('cli.galatTidakDiketahui') }),
        t('cli.gagalKonfigurasiJudul'),
      );
    } finally {
      // CL02: lepas hanya ID sendiri — penyelesaian kartu B tidak
      // membebaskan kartu A yang masih berjalan, termasuk saat gagal.
      applyingToolsRef.current.delete(toolId);
      setApplyingTools(new Set(applyingToolsRef.current));
    }
  };

  // Uji Sambungan Nyata (Live Protocol Diagnostics)
  const handleTestConnection = async (tool: CLITool) => {
    const toolId = tool.id;
    // B-1027 (preseden B-985): uji koneksi menjalankan inferensi
    // live nyata berbayar — pertahanan lapis kedua di belakang
    // tombol Uji yang nonaktif, agar klik ganda tidak menerbitkan
    // inferensi kedua atas tool yang sama.
    if (diagStatus[toolId]?.testing) return;
    setDiagStatus((prev) => ({ ...prev, [toolId]: { testing: true } }));
    const start = performance.now();
    const cfg = toolConfigs[toolId];
    // B-227: target uji HARUS model nyata — dari konfigurasi tool,
    // target aktifnya, atau kepala katalog. Versi lama jatuh ke
    // literal 'Atria-Dawn-Preview' bila ketiganya kosong: model itu
    // TIDAK ada di katalog (sudah deprecated, penggantinya intern-s2),
    // sehingga uji "live" menembak model karangan dan hasilnya
    // menyesatkan. Tanpa target nyata, uji dibatalkan dengan pesan
    // eksplisit SEBELUM fetch apa pun diterbitkan.
    const targetModel = cfg?.target || tool.active_target || models[0]?.model_id;
    if (!targetModel) {
      // B-525: klaim "belum ada model terdaftar di katalog" hanya
      // sah bila daftar model benar-benar termuat dan kosong. Bila
      // sumber model GAGAL dimuat, keadaan katalog belum terukur —
      // pesan harus menyatakan kegagalan muat itu, bukan keadaan
      // katalog yang definitif (saudara gerbang B-512 di
      // CLIToolCard untuk permukaan diagnostik yang sama).
      const modelsGagal = sumberGagal.includes('cli.sumberModel');
      setDiagStatus((prev) => ({
        ...prev,
        [toolId]: {
          testing: false,
          // B-592: uji dibatalkan SEBELUM fetch apa pun — tidak ada
          // latensi yang terukur, jadi `latency` dibiarkan undefined
          // agar chip `ms` tidak mengarang angka (dulu `latency: 0`).
          ok: false,
          kunci: modelsGagal
            ? 'cli.ujiDibatalkanModelGagal'
            : 'cli.ujiDibatalkanBelumAdaModel',
        },
      }));
      return;
    }
    const effectiveKey = cfg?.apiKey || userApiKey || '';

    // Tenggat uji koneksi (audit3 V-FF-30): fetch mentah versi lama tanpa
    // timeout — gateway yang menggantung membuat status "menguji..." tidak
    // pernah selesai. 20 detik cukup untuk ping max_tokens=5.
    const kontroler = new AbortController();
    kontrolerUjiRef.current.set(toolId, kontroler);
    // Hasil hanya dicatat selama uji ini masih yang berlaku.
    const catatHasil = (hasil: DiagStatus) => {
      if (kontrolerUjiRef.current.get(toolId) !== kontroler) return;
      kontrolerUjiRef.current.delete(toolId);
      setDiagStatus((prev) => ({ ...prev, [toolId]: hasil }));
    };
    const timerBatal = setTimeout(() => kontroler.abort(), 20_000);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (effectiveKey) {
        headers['Authorization'] = `Bearer ${effectiveKey}`;
        headers['x-api-key'] = effectiveKey;
      }

      let res: Response;
      if (toolId === 'claude') {
        headers['anthropic-version'] = '2023-06-01';
        res = await fetch('/v1/messages', {
          method: 'POST',
          headers,
          signal: kontroler.signal,
          body: JSON.stringify({
            model: targetModel,
            max_tokens: 5,
            messages: [{ role: 'user', content: 'ping' }],
          }),
        });
      } else {
        res = await fetch('/v1/chat/completions', {
          method: 'POST',
          headers,
          signal: kontroler.signal,
          body: JSON.stringify({
            model: targetModel,
            max_tokens: 5,
            messages: [{ role: 'user', content: 'ping' }],
          }),
        });
      }

      // B-1932 (audit Astra CL03): badan dibaca PENUH di dalam
      // tenggat yang sama (sinyal abort fetch ikut membatalkan
      // pembacaan badan) sebelum vonis apa pun — header 200 dengan
      // badan terhenti/HTML/kosong bukan bukti inferensi siap.
      // Latensi diukur sesudah badan selesai, bukan sesudah header.
      let teksBadan: string;
      try {
        teksBadan = await res.text();
      } catch (err: unknown) {
        // Abort tenggat diteruskan ke cabang catch luar (pesan
        // batas waktu); kegagalan baca lain adalah respons tidak
        // sah — badan mentah tidak dipantulkan ke operator.
        if (err instanceof Error && err.name === 'AbortError') throw err;
        catatHasil({
            testing: false,
            latency: Math.round(performance.now() - start),
            ok: false,
            kunci: 'cli.ujiResponsTidakSah',
            nilai: { status: res.status },
        });
        return;
      }
      const latency = Math.round(performance.now() - start);
      if (res.ok) {
        const jenisKonten = (res.headers.get('content-type') || '').toLowerCase();
        let terurai: unknown = null;
        try {
          terurai = JSON.parse(teksBadan);
        } catch {
          terurai = null;
        }
        const sah =
          (jenisKonten.includes('application/json') || jenisKonten.includes('+json')) &&
          jawabanInferensiSah(toolId === 'claude', terurai);
        catatHasil(
          sah
            ? {
                testing: false,
                latency,
                ok: true,
                status: res.status,
              }
            : {
                testing: false,
                latency,
                ok: false,
                kunci: 'cli.ujiResponsTidakSah' as const,
                nilai: { status: res.status },
              },
        );
      } else {
        // CL03 (sensus zip kedua): HTTP gagal tidak menampilkan
        // pesan mentah badan respons — simpan status aktual dan
        // tampilkan lewat kunci kamus, sama seperti cabang
        // respons tidak sah di atas.
        catatHasil({
            testing: false,
            latency,
            ok: false,
            status: res.status,
            kunci: 'cli.ujiGagalHttp' as const,
            nilai: { status: res.status },
        });
      }
    } catch (err: unknown) {
      catatHasil({
          testing: false,
          // B-592: cabang `catch` (galat jaringan/abort/timeout) tidak
          // pernah mengukur latensi — `latency` dibiarkan undefined
          // agar chip `ms` tidak mengarang `0ms` (dulu `latency: 0`).
          // Cabang HTTP non-ok di atas tetap memakai latensi round-trip
          // terukur yang nyata.
          ok: false,
          ...(err instanceof Error && err.name === 'AbortError'
            ? { kunci: 'cli.ujiMelewatiBatasWaktu' as const }
            : err instanceof Error
              ? { message: err.message }
              : { kunci: 'cli.koneksiGagal' as const }),
        });
    } finally {
      clearTimeout(timerBatal);
    }
  };

  const handleCopy = async (text: string, key: string) => {
    if (!text) {
      toast.error(t('cli.tidakAdaTeksDisalin'), t('cli.tidakAdaTeksJudul'));
      return;
    }
    try {
      await copyTextToClipboard(text);
      tandaiCopiedKey(key);
      toast.success(t('cli.teksBerhasilDisalin'), t('cli.disalinJudul'));
    } catch (err: unknown) {
      toast.error(t('umum.gagalMenyalin', { pesan: pesanGalatMentah(err) }));
    }
  };

  // Cocok dengan pencarian + kategori di seluruh katalog; tab
  // "CLI Terpasang" menyaringnya lagi ke yang terpasang.
  const cocokFilter = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (data?.tools || []).filter((tool) => {
      const matchesSearch =
        (tool.name || '').toLowerCase().includes(q) ||
        (tool.id || '').toLowerCase().includes(q) ||
        (tool.description || '').toLowerCase().includes(q);
      const matchesCategory =
        selectedCategory === 'all' ||
        (tool.category || '').toLowerCase() === selectedCategory.toLowerCase();
      return matchesSearch && matchesCategory;
    });
  }, [data, searchQuery, selectedCategory]);
  const filteredTools = useMemo(
    () => (mainTab === 'all' ? cocokFilter : cocokFilter.filter((tool) => tool.installed)),
    [cocokFilter, mainTab],
  );
  const adaFilter = searchQuery.trim() !== '' || selectedCategory !== 'all';
  const bersihkanFilter = () => {
    setSearchQuery('');
    setSelectedCategory('all');
  };

  // W3-13: loading bukan spinner layar-penuh — kerangka halaman yang
  // bentuknya sama dengan bentuk finalnya.
  if (loading && !data) {
    return (
      <div className="space-y-6">
        <PageHeader description={t('cli.deskripsiHalaman')} />
        <RingkasanCli tools={null} publicBaseURL={publicBaseURL} menyegarkan />
        <div className={`${kelasPanelDaftar} animate-pulse`} role="status" aria-label={t('cli.memindaiPerkakasAria')}>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-6 p-3 sm:px-5 sm:py-4">
              <div className="space-y-2 flex-1">
                <Skeleton className="h-4 w-1/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <Skeleton className="h-8 w-40 max-sm:hidden" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // B-534 lanjutan (W3-13): TIDAK ada lagi return-dini galat.
  // Halaman tetap ter-render (pola Requests): galat muat tampil
  // sebagai QueryError sebaris di bawah, dan daftar lama — bila
  // ada — tetap tampil dengan penanda basi, tidak di-unmount.

  return (
    <div className="space-y-6">
      <PageHeader
        description={t('cli.deskripsiHalaman')}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadData()}
              isLoading={refreshing}
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              className="max-sm:flex-1 justify-center"
            >
              {t('cli.pindaiUlang')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPanduanTerbuka(true)}
              icon={<Terminal className="w-3.5 h-3.5" />}
              aria-haspopup="dialog"
              className="max-sm:flex-1 justify-center"
            >
              {t('cli.panduanShell')}
            </Button>
          </>
        }
      />
      {sumberTerpotong.length > 0 && (
        <PeringatanDaftarTerpotong sumber={sumberTerpotong.map((k) => t(k)).join(', ')} />
      )}
      {sumberGagal.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-xl p-3 flex items-center gap-2"
        >
          <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
          <span>
            {t('cli.sebagianDataGagal', { sumber: sumberGagal.map((k) => t(k)).join(', ') })}
          </span>
        </div>
      )}
      {/* B-534: kegagalan sumber UTAMA (cli.detected) pada Pindai
          Ulang dulu tertelan total — loadError hanya dirender pada
          cabang !data di atas, jadi begitu data pertama ada, kartu,
          lencana, dan hitungan basi tampil definitif tanpa penanda
          (kelas B-518 di sumber utama halaman). Semantik
          keadaanMuat tetap: data lama menang untuk DITAMPILKAN,
          tetapi kegagalannya wajib TERLIHAT — banner ini menandai
          daftar sebagai hasil pindai sebelumnya. */}
      {loadError && data && (
        <div
          role="status"
          aria-live="polite"
          className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-xl p-3 flex items-center gap-2"
        >
          <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
          <span>
            {t('cli.pindaiUlangGagal', {
              pesan: 'kunci' in loadError ? t(loadError.kunci) : getErrorMessage(loadError.galat),
            })}
          </span>
        </div>
      )}
      {loadError && data && <PenandaDataTerakhir />}
      {loadError && !data && (
        <QueryError message={'kunci' in loadError ? t(loadError.kunci) : getErrorMessage(loadError.galat)} onRetry={() => void loadData()} />
      )}
      <RingkasanCli tools={data?.tools ?? null} publicBaseURL={publicBaseURL} menyegarkan={refreshing} />

      {/* Global API Key Helper Toolbar dengan Pilihan Cepat */}
      <CLIApiKeyToolbar
        userApiKey={userApiKey}
        setUserApiKey={handleKunciGlobalChange}
        showGlobalKey={showGlobalKey}
        setShowGlobalKey={setShowGlobalKey}
        registeredKeys={registeredKeys}
      />

      {/* Tab Filter Hierarkis & Pencarian */}
      <CLIFilterToolbar
        mainTab={mainTab}
        setMainTab={setMainTab}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        selectedCategory={selectedCategory}
        setSelectedCategory={setSelectedCategory}
        categories={CATEGORIES}
      />

      {/* B-1004: pengumum live sopan JUMLAH hasil pencarian/filter
          perkakas CLI — pola B-970 (Requests/CommandPalette):
          role="status" + aria-live="polite" sr-only; yang
          diumumkan hanya perubahan hitungannya. */}
      <span role="status" aria-live="polite" className="sr-only">
        {!data
          ? loadError
            ? t('cli.perkakasGagalDimuat')
            : t('cli.memuatPerkakas')
          : tJamak('cli.perkakasDitampilkanSatu', 'cli.perkakasDitampilkanLain', filteredTools.length)}
      </span>

      {/* Daftar perkakas: satu panel, baris berpemisah garis; pengaturan
          tiap baris ada di drawer-nya. */}
      {filteredTools.length > 0 && (
      <div className={kelasPanelDaftar}>
        {filteredTools.map((tool) => (
          <CLIToolCard
            key={tool.id}
            tool={tool}
            config={
              toolConfigs[tool.id] || {
                mode: tool.active_mode || 'model_only',
                target: tool.active_target || models[0]?.model_id || '',
                apiKey: '',
              }
            }
            models={models}
            rules={rules}
            dynamicComboOptions={dynamicComboOptions}
            modelsGagal={sumberGagal.includes('cli.sumberModel')}
            rulesGagal={sumberGagal.includes('cli.sumberAturanRouting')}
            userApiKey={userApiKey}
            publicBaseURL={publicBaseURL}
            isApplying={applyingTools.has(tool.id)}
            belumDiterapkan={toolKotor(tool.id)}
            konflikPindai={konflikPindai[tool.id]}
            successMsg={applySuccess[tool.id]}
            warningMsg={applyWarning[tool.id]}
            diag={diagStatus[tool.id]}
            copiedKey={copiedKey}
            onModeChange={handleModeChange}
            onTargetChange={handleTargetChange}
            onApiKeyChange={handleApiKeyChange}
            onApply={handleApply}
            onTestConnection={handleTestConnection}
            onCopy={handleCopy}
          />
        ))}
      </div>
      )}

      {/* Tampilan Kosong Jika Tidak Ada Perkakas yang Cocok */}
      {filteredTools.length === 0 && !(loadError && !data) && (
        // B-863: primitif EmptyState bersama. "Belum terpasang" hanya
        // diklaim tanpa pencarian/kategori aktif; bila filter yang
        // mengosongkan daftar, itulah yang dikatakan.
        <EmptyState
          icon={<Terminal className="w-5 h-5" />}
          title={
            mainTab === 'installed' && !adaFilter
              ? t('cli.belumAdaPerkakasTerpasang')
              : t('cli.tidakAdaPerkakasCocok')
          }
          description={
            mainTab === 'installed' && !adaFilter
              ? t('cli.periksaTabKatalog')
              : t('cli.ubahKataKunciAtauKategori')
          }
          action={
            mainTab === 'installed' && (!adaFilter || cocokFilter.length > 0) ? (
              <Button variant="secondary" size="sm" onClick={() => setMainTab('all')}>
                {adaFilter
                  ? t('cli.cariDiKatalog')
                  : t('cli.bukaKatalogLengkap', { jumlah: data?.tools.length ?? 0 })}
              </Button>
            ) : adaFilter ? (
              <Button variant="secondary" size="sm" onClick={bersihkanFilter}>
                {t('cli.hapusFilter')}
              </Button>
            ) : undefined
          }
        />
      )}

      <PanduanShellCli
        isOpen={panduanTerbuka}
        onClose={() => setPanduanTerbuka(false)}
        publicBaseURL={publicBaseURL}
        copiedKey={copiedKey}
        onCopy={handleCopy}
        onBukaSkrip={() => setIsExportModalOpen(true)}
      />

      {/* Modal Skrip Ekspor Gabungan */}
      <CLIExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        userApiKey={userApiKey}
        copiedKey={copiedKey}
        onCopy={handleCopy}
      />
    </div>
  );
};
