package id.routex.mobile.ui.state

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import id.routex.mobile.data.model.*
import id.routex.mobile.data.network.AdaptorSesiTerenkripsi
import id.routex.mobile.data.network.GalatApi
import id.routex.mobile.data.network.KlienApiRouteX
import id.routex.mobile.data.storage.PenyimpananAman
import id.routex.mobile.worker.PenjadwalPantauProaktif
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.util.UUID

enum class TabUtama {
    BERANDA,
    PANTAU,
    PENYEDIA,
    KELOLA,
}

data class ItemTriase(
    val id: String,
    val tingkat: String, // "kritis" atau "peringatan"
    val judul: String,
    val detail: String,
    val tabTujuan: TabUtama,
)

data class HasilUjiServer(
    val berhasil: Boolean,
    val statusReady: String,
    val pesan: String,
    val petunjukSetup: PetunjukSetupDto? = null,
)

data class StateAplikasiRouteX(
    val sedangMemuatAwal: Boolean = true,
    val sedangMemuat: Boolean = false,
    val terkunciBiometrik: Boolean = false,
    val tabAktif: TabUtama = TabUtama.BERANDA,
    val preferensi: PreferensiPengguna = PreferensiPengguna(),
    val daftarServer: List<ProfilServer> = emptyList(),
    val serverAktif: ProfilServer? = null,
    val principal: PrincipalDto? = null,
    val wajibGantiSandi: Boolean = false,
    val tampilkanFormTambahServer: Boolean = false,
    val hasilUjiServer: HasilUjiServer? = null,
    val pesanStatus: String? = null,
    val galatAktif: String? = null,
    // Beranda & Observabilitas
    val jendelaWaktu: String = "24h",
    val statusReadyz: ResponsReadyz? = null,
    val ringkasan: RingkasanObservabilitasDto? = null,
    val deretWaktu: List<TitikDeretWaktuDto> = emptyList(),
    val pecahanPenyedia: List<ItemPecahanDto> = emptyList(),
    val kesehatanPenyedia: List<StatusKesehatanPenyediaDto> = emptyList(),
    // Pantau (Permintaan & Inspektor)
    val daftarPermintaan: List<LogPermintaanDto> = emptyList(),
    val kataCariPermintaan: String = "",
    val filterHanyaGalat: Boolean = false,
    val filterHanyaStream: Boolean = false,
    val segarkanOtomatisPantau: Boolean = false,
    val permintaanTerpilih: LogPermintaanDto? = null,
    val kejadianPermintaan: List<KejadianPermintaanDto> = emptyList(),
    val muatanPermintaan: MuatanPermintaanDto? = null,
    val sedangMuatInspektor: Boolean = false,
    // Penyedia, Breakers, Sistem
    val daftarPenyedia: List<PenyediaDto> = emptyList(),
    val daftarPemutus: List<PemutusSirkuitDto> = emptyList(),
    val ikhtisarSistem: IkhtisarSistemDto? = null,
    val statistikCache: StatistikCacheDto? = null,
    // Kelola (Budgets, API Keys, Audit Log)
    val daftarAnggaran: List<AnggaranDto> = emptyList(),
    val daftarKunciApi: List<KunciApiDto> = emptyList(),
    val kunciBaruDibuat: ResponsKunciDibuatDto? = null,
    val daftarLogAudit: List<EntriLogAuditDto> = emptyList(),
) {
    val sudahMasuk: Boolean get() = principal != null && serverAktif != null

    /**
     * Menghitung butir triage "Perlu Perhatian" secara deterministik dari data riil
     * (gaya Claude Duet & Antigravity: kosong bila semua tenang).
     */
    fun hitungButirTriase(): List<ItemTriase> {
        val hasil = mutableListOf<ItemTriase>()

        val ready = statusReadyz
        if (ready != null && ready.status != "ok") {
            hasil.add(
                ItemTriase(
                    id = "readyz_${ready.status}",
                    tingkat = if (ready.status == "down") "kritis" else "peringatan",
                    judul = "Readiness Gateway: ${ready.status.uppercase()}",
                    detail = ready.checks.entries
                        .filter { it.value != "ok" }
                        .joinToString(", ") { "${it.key}: ${it.value}" }
                        .ifBlank { "Periksa dependensi PostgreSQL / Redis pada tab Penyedia." },
                    tabTujuan = TabUtama.PENYEDIA,
                ),
            )
        }

        val pemutusTerbuka = daftarPemutus.filter { it.state.equals("open", ignoreCase = true) }
        if (pemutusTerbuka.isNotEmpty()) {
            val contoh = pemutusTerbuka.take(2).joinToString(", ") { it.model }
            hasil.add(
                ItemTriase(
                    id = "breaker_open_${pemutusTerbuka.size}",
                    tingkat = "kritis",
                    judul = "${pemutusTerbuka.size} Pemutus Sirkuit Terbuka",
                    detail = "Model terdampak: $contoh",
                    tabTujuan = TabUtama.PENYEDIA,
                ),
            )
        }

        val penyediaBermasalah = daftarPenyedia.filter {
            it.enabled && it.lastHealthStatus.equals("unhealthy", ignoreCase = true)
        }
        if (penyediaBermasalah.isNotEmpty()) {
            val nama = penyediaBermasalah.take(2).joinToString(", ") { it.displayName.ifBlank { it.name } }
            hasil.add(
                ItemTriase(
                    id = "provider_unhealthy_${penyediaBermasalah.size}",
                    tingkat = "kritis",
                    judul = "${penyediaBermasalah.size} Penyedia Tidak Sehat",
                    detail = nama,
                    tabTujuan = TabUtama.PENYEDIA,
                ),
            )
        }

        val anggaranKritis = daftarAnggaran.filter {
            it.enabled && it.rasioPemakaian() >= it.ambangFraksi()
        }
        if (anggaranKritis.isNotEmpty()) {
            val puncak = anggaranKritis.maxByOrNull { it.rasioPemakaian() }!!
            val persen = (puncak.rasioPemakaian() * 100.0).toInt()
            hasil.add(
                ItemTriase(
                    id = "budget_high_${anggaranKritis.size}",
                    tingkat = if (persen >= 100) "kritis" else "peringatan",
                    judul = "${anggaranKritis.size} Anggaran Mendekati Batas",
                    detail = "${puncak.name}: $persen% terpakai (${FormatMetrik.formatBiayaUsd(puncak.spentUsd)} / ${FormatMetrik.formatBiayaUsd(puncak.batasEfektifUsd())})",
                    tabTujuan = TabUtama.KELOLA,
                ),
            )
        }

        return hasil
    }
}

/**
 * ViewModel pusat aplikasi Route-X Mobile: mengelola siklus sesi multi-server,
 * sinkronisasi data konsol secara paralel, serta pemantauan proaktif WorkManager.
 */
class ViewModelRouteX(application: Application) : AndroidViewModel(application) {

    private val penyimpanan = PenyimpananAman(application)
    private val adaptorSesi = AdaptorSesiTerenkripsi(penyimpanan)
    private val api = KlienApiRouteX(
        sesi = adaptorSesi,
        padaSesiKedaluwarsa = {
            _state.update {
                it.copy(
                    principal = null,
                    wajibGantiSandi = false,
                    galatAktif = "Sesi berakhir. Silakan masuk kembali.",
                )
            }
        },
    )

    private val _state = MutableStateFlow(StateAplikasiRouteX())
    val state: StateFlow<StateAplikasiRouteX> = _state.asStateFlow()

    init {
        inisialisasiAplikasi()
    }

    private fun inisialisasiAplikasi() {
        val pref = penyimpanan.ambilPreferensi()
        val daftarServer = penyimpanan.ambilDaftarServer()
        val serverAktif = penyimpanan.ambilServerAktif()

        _state.update {
            it.copy(
                preferensi = pref,
                daftarServer = daftarServer,
                serverAktif = serverAktif,
                terkunciBiometrik = pref.kunciBiometrikAktif && serverAktif != null,
            )
        }

        sinkronkanJadwalLatar(pref)

        if (serverAktif == null) {
            _state.update { it.copy(sedangMemuatAwal = false) }
            return
        }

        viewModelScope.launch {
            pulihkanSesiServer(serverAktif)
        }
    }

    private suspend fun pulihkanSesiServer(server: ProfilServer) {
        _state.update { it.copy(sedangMemuatAwal = true, galatAktif = null) }
        try {
            val principal = api.ambilPrincipal(server.baseUrl)
            val wajibGanti = principal.mustChangePassword == true || principal.user.mustChangePassword
            _state.update {
                it.copy(
                    serverAktif = server,
                    principal = principal,
                    wajibGantiSandi = wajibGanti,
                    sedangMemuatAwal = false,
                    tampilkanFormTambahServer = false,
                )
            }
            if (!wajibGanti) {
                muatSemuaDataDasbor()
            }
        } catch (_: Exception) {
            _state.update {
                it.copy(
                    serverAktif = server,
                    principal = null,
                    sedangMemuatAwal = false,
                )
            }
        }
    }

    // --- Navigasi & UI Umum --------------------------------------------------

    fun pilihTab(tab: TabUtama) {
        _state.update { it.copy(tabAktif = tab) }
        when (tab) {
            TabUtama.BERANDA -> viewModelScope.launch { muatSemuaDataDasbor() }
            TabUtama.PANTAU -> viewModelScope.launch { muatPermintaan() }
            TabUtama.PENYEDIA -> viewModelScope.launch { muatPenyediaDanSistem() }
            TabUtama.KELOLA -> viewModelScope.launch { muatKelola() }
        }
    }

    fun bukaKunciBiometrikBerhasil() {
        _state.update { it.copy(terkunciBiometrik = false) }
    }

    fun bersihkanPesan() {
        _state.update { it.copy(pesanStatus = null, galatAktif = null) }
    }

    fun bukaFormTambahServer(buka: Boolean) {
        _state.update { it.copy(tampilkanFormTambahServer = buka, hasilUjiServer = null) }
    }

    // --- Koneksi Server & Autentikasi ----------------------------------------

    fun ujiKoneksiServer(urlMentah: String) {
        val baseUrl = FormatMetrik.normalisasiBaseUrl(urlMentah)
        if (baseUrl.isBlank()) {
            _state.update {
                it.copy(hasilUjiServer = HasilUjiServer(false, "invalid", "URL server tidak valid"))
            }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(sedangMemuat = true, hasilUjiServer = null) }
            try {
                val health = api.cekHealthz(baseUrl)
                val ready = runCatching { api.cekReadyz(baseUrl) }.getOrNull()
                val hint = runCatching { api.ambilPetunjukSetup(baseUrl) }.getOrNull()
                _state.update {
                    it.copy(
                        sedangMemuat = false,
                        hasilUjiServer = HasilUjiServer(
                            berhasil = health.status == "ok",
                            statusReady = ready?.status ?: health.status,
                            pesan = "healthz=${health.status}, readyz=${ready?.status ?: "?"}",
                            petunjukSetup = hint,
                        ),
                    )
                }
            } catch (e: Exception) {
                _state.update {
                    it.copy(
                        sedangMemuat = false,
                        hasilUjiServer = HasilUjiServer(
                            berhasil = false,
                            statusReady = "down",
                            pesan = e.message ?: "Gagal menghubungi server",
                        ),
                    )
                }
            }
        }
    }

    fun masukKeServer(
        namaServer: String,
        urlMentah: String,
        email: String,
        password: String,
        keepSignedIn: Boolean,
    ) {
        val baseUrl = FormatMetrik.normalisasiBaseUrl(urlMentah)
        if (baseUrl.isBlank() || email.isBlank() || password.isBlank()) {
            _state.update { it.copy(galatAktif = "URL server, email, dan kata sandi wajib diisi.") }
            return
        }

        viewModelScope.launch {
            _state.update { it.copy(sedangMemuat = true, galatAktif = null) }
            try {
                val principal = api.masuk(baseUrl, email, password, keepSignedIn)
                val hostLabel = baseUrl.toHttpUrlOrNull()?.host ?: baseUrl
                val namaRapi = namaServer.trim().ifBlank { hostLabel }

                val daftarLama = penyimpanan.ambilDaftarServer().toMutableList()
                val cocok = daftarLama.indexOfFirst { it.baseUrl.equals(baseUrl, ignoreCase = true) }
                val profilBaru = if (cocok >= 0) {
                    daftarLama[cocok].copy(nama = namaRapi, emailTerakhir = email.trim()).also {
                        daftarLama[cocok] = it
                    }
                } else {
                    ProfilServer(
                        id = UUID.randomUUID().toString(),
                        nama = namaRapi,
                        baseUrl = baseUrl,
                        emailTerakhir = email.trim(),
                    ).also { daftarLama.add(0, it) }
                }

                penyimpanan.simpanDaftarServer(daftarLama)
                penyimpanan.simpanServerAktifId(profilBaru.id)

                val wajibGanti = principal.mustChangePassword == true || principal.user.mustChangePassword
                _state.update {
                    it.copy(
                        sedangMemuat = false,
                        daftarServer = daftarLama,
                        serverAktif = profilBaru,
                        principal = principal,
                        wajibGantiSandi = wajibGanti,
                        tampilkanFormTambahServer = false,
                        hasilUjiServer = null,
                    )
                }
                sinkronkanJadwalLatar(_state.value.preferensi)
                if (!wajibGanti) {
                    muatSemuaDataDasbor()
                }
            } catch (e: GalatApi) {
                val tambahan = e.retryAfterDetik?.let { " (coba lagi dalam ${it}d)" }.orEmpty()
                _state.update { it.copy(sedangMemuat = false, galatAktif = e.message + tambahan) }
            } catch (e: Exception) {
                _state.update { it.copy(sedangMemuat = false, galatAktif = e.message ?: "Gagal masuk") }
            }
        }
    }

    fun gantiServerAktif(server: ProfilServer) {
        penyimpanan.simpanServerAktifId(server.id)
        _state.update {
            it.copy(
                serverAktif = server,
                principal = null,
                ringkasan = null,
                deretWaktu = emptyList(),
                daftarPermintaan = emptyList(),
                daftarPenyedia = emptyList(),
                daftarPemutus = emptyList(),
                daftarAnggaran = emptyList(),
                daftarKunciApi = emptyList(),
                daftarLogAudit = emptyList(),
                tampilkanFormTambahServer = false,
            )
        }
        viewModelScope.launch { pulihkanSesiServer(server) }
    }

    fun hapusProfilServer(server: ProfilServer) {
        val baru = penyimpanan.ambilDaftarServer().filterNot { it.id == server.id }
        server.baseUrl.toHttpUrlOrNull()?.host?.let { penyimpanan.hapusSesiUntukHost(it) }
        penyimpanan.simpanDaftarServer(baru)
        val aktifBaru = baru.firstOrNull()
        penyimpanan.simpanServerAktifId(aktifBaru?.id)
        _state.update {
            it.copy(
                daftarServer = baru,
                serverAktif = aktifBaru,
                principal = if (it.serverAktif?.id == server.id) null else it.principal,
            )
        }
        if (aktifBaru != null && _state.value.principal == null) {
            viewModelScope.launch { pulihkanSesiServer(aktifBaru) }
        }
    }

    fun gantiKataSandi(sandiSaatIni: String, sandiBaru: String) {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        viewModelScope.launch {
            _state.update { it.copy(sedangMemuat = true, galatAktif = null) }
            try {
                api.gantiKataSandi(baseUrl, sandiSaatIni, sandiBaru)
                val principalBaru = runCatching { api.ambilPrincipal(baseUrl) }.getOrNull()
                _state.update {
                    it.copy(
                        sedangMemuat = false,
                        principal = principalBaru ?: it.principal,
                        wajibGantiSandi = false,
                        pesanStatus = "Kata sandi berhasil diperbarui",
                    )
                }
                muatSemuaDataDasbor()
            } catch (e: Exception) {
                _state.update { it.copy(sedangMemuat = false, galatAktif = e.message ?: "Gagal memperbarui kata sandi") }
            }
        }
    }

    fun keluarDariServer() {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        viewModelScope.launch {
            runCatching { api.keluar(baseUrl) }
            _state.update {
                it.copy(
                    principal = null,
                    wajibGantiSandi = false,
                    ringkasan = null,
                    deretWaktu = emptyList(),
                    daftarPermintaan = emptyList(),
                    pesanStatus = "Berhasil keluar dari sesi gateway",
                )
            }
        }
    }

    // --- Beranda & Observabilitas --------------------------------------------

    fun ubahJendelaWaktu(jendela: String) {
        _state.update { it.copy(jendelaWaktu = jendela) }
        viewModelScope.launch { muatSemuaDataDasbor() }
    }

    fun segarkanTabAktif() {
        when (_state.value.tabAktif) {
            TabUtama.BERANDA -> viewModelScope.launch { muatSemuaDataDasbor() }
            TabUtama.PANTAU -> viewModelScope.launch { muatPermintaan() }
            TabUtama.PENYEDIA -> viewModelScope.launch { muatPenyediaDanSistem() }
            TabUtama.KELOLA -> viewModelScope.launch { muatKelola() }
        }
    }

    suspend fun muatSemuaDataDasbor() {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        val window = _state.value.jendelaWaktu
        _state.update { it.copy(sedangMemuat = true, galatAktif = null) }
        try {
            coroutineScope {
                val readyzDef = async { runCatching { api.cekReadyz(baseUrl) }.getOrNull() }
                val ringkasanDef = async { runCatching { api.ambilRingkasan(baseUrl, window) }.getOrNull() }
                val deretDef = async { runCatching { api.ambilDeretWaktu(baseUrl, "requests", window) }.getOrDefault(emptyList()) }
                val pecahanDef = async { runCatching { api.ambilPecahan(baseUrl, "provider", window) }.getOrDefault(emptyList()) }
                val healthDef = async { runCatching { api.ambilKesehatanPenyedia(baseUrl) }.getOrDefault(emptyList()) }
                val penyediaDef = async { runCatching { api.ambilDaftarPenyedia(baseUrl) }.getOrDefault(emptyList()) }
                val pemutusDef = async { runCatching { api.ambilPemutusSirkuit(baseUrl) }.getOrDefault(emptyList()) }
                val anggaranDef = async { runCatching { api.ambilDaftarAnggaran(baseUrl) }.getOrDefault(emptyList()) }

                _state.update {
                    it.copy(
                        sedangMemuat = false,
                        statusReadyz = readyzDef.await() ?: it.statusReadyz,
                        ringkasan = ringkasanDef.await() ?: it.ringkasan,
                        deretWaktu = deretDef.await(),
                        pecahanPenyedia = pecahanDef.await(),
                        kesehatanPenyedia = healthDef.await(),
                        daftarPenyedia = penyediaDef.await(),
                        daftarPemutus = pemutusDef.await(),
                        daftarAnggaran = anggaranDef.await(),
                    )
                }
            }
        } catch (e: Exception) {
            _state.update { it.copy(sedangMemuat = false, galatAktif = e.message) }
        }
    }

    // --- Pantau (Live Request Feed & Request Inspector) ----------------------

    fun ubahCariPermintaan(kueri: String) {
        _state.update { it.copy(kataCariPermintaan = kueri) }
    }

    fun toggleFilterGalat() {
        _state.update { it.copy(filterHanyaGalat = !it.filterHanyaGalat) }
        viewModelScope.launch { muatPermintaan() }
    }

    fun toggleFilterStream() {
        _state.update { it.copy(filterHanyaStream = !it.filterHanyaStream) }
    }

    fun toggleSegarkanOtomatisPantau() {
        _state.update { it.copy(segarkanOtomatisPantau = !it.segarkanOtomatisPantau) }
    }

    suspend fun muatPermintaan() {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        val s = _state.value
        _state.update { it.copy(sedangMemuat = true) }
        try {
            val statusParam = if (s.filterHanyaGalat) "error" else null
            val res = api.ambilDaftarPermintaan(
                baseUrl = baseUrl,
                limit = 60,
                status = statusParam,
                search = s.kataCariPermintaan.takeIf { it.isNotBlank() },
            )
            _state.update { it.copy(sedangMemuat = false, daftarPermintaan = res.items) }
        } catch (e: Exception) {
            _state.update { it.copy(sedangMemuat = false, galatAktif = e.message) }
        }
    }

    fun bukaInspektorPermintaan(item: LogPermintaanDto) {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        _state.update {
            it.copy(
                permintaanTerpilih = item,
                kejadianPermintaan = emptyList(),
                muatanPermintaan = null,
                sedangMuatInspektor = true,
            )
        }
        viewModelScope.launch {
            val idCari = item.id.ifBlank { item.requestId }
            val kejadian = runCatching {
                api.ambilKejadianPermintaan(baseUrl, idCari, item.createdAt)
            }.getOrDefault(emptyList())
            _state.update {
                it.copy(kejadianPermintaan = kejadian, sedangMuatInspektor = false)
            }
        }
    }

    fun muatMuatanPermintaanAktif() {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        val item = _state.value.permintaanTerpilih ?: return
        viewModelScope.launch {
            _state.update { it.copy(sedangMuatInspektor = true) }
            try {
                val idCari = item.id.ifBlank { item.requestId }
                val payload = api.ambilMuatanPermintaan(baseUrl, idCari, item.createdAt)
                _state.update { it.copy(muatanPermintaan = payload, sedangMuatInspektor = false) }
            } catch (e: Exception) {
                _state.update { it.copy(sedangMuatInspektor = false, galatAktif = e.message) }
            }
        }
    }

    fun tutupInspektorPermintaan() {
        _state.update {
            it.copy(
                permintaanTerpilih = null,
                kejadianPermintaan = emptyList(),
                muatanPermintaan = null,
            )
        }
    }

    // --- Penyedia, Pemutus Sirkuit, & Kesehatan Sistem -----------------------

    suspend fun muatPenyediaDanSistem() {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        _state.update { it.copy(sedangMemuat = true) }
        try {
            coroutineScope {
                val penyediaDef = async { runCatching { api.ambilDaftarPenyedia(baseUrl) }.getOrDefault(emptyList()) }
                val pemutusDef = async { runCatching { api.ambilPemutusSirkuit(baseUrl) }.getOrDefault(emptyList()) }
                val readyzDef = async { runCatching { api.cekReadyz(baseUrl) }.getOrNull() }
                val sistemDef = async { runCatching { api.ambilIkhtisarSistem(baseUrl) }.getOrNull() }
                val cacheDef = async { runCatching { api.ambilStatistikCache(baseUrl) }.getOrNull() }

                _state.update {
                    it.copy(
                        sedangMemuat = false,
                        daftarPenyedia = penyediaDef.await(),
                        daftarPemutus = pemutusDef.await(),
                        statusReadyz = readyzDef.await() ?: it.statusReadyz,
                        ikhtisarSistem = sistemDef.await() ?: it.ikhtisarSistem,
                        statistikCache = cacheDef.await() ?: it.statistikCache,
                    )
                }
            }
        } catch (e: Exception) {
            _state.update { it.copy(sedangMemuat = false, galatAktif = e.message) }
        }
    }

    fun ubahStatusPenyedia(penyedia: PenyediaDto, aktifBaru: Boolean) {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        viewModelScope.launch {
            try {
                val diperbarui = api.ubahStatusPenyedia(baseUrl, penyedia.id, aktifBaru)
                _state.update { s ->
                    s.copy(
                        daftarPenyedia = s.daftarPenyedia.map { if (it.id == diperbarui.id) diperbarui else it },
                        pesanStatus = "${diperbarui.displayName.ifBlank { diperbarui.name }} ${if (aktifBaru) "diaktifkan" else "dinonaktifkan"}",
                    )
                }
            } catch (e: Exception) {
                _state.update { it.copy(galatAktif = e.message) }
            }
        }
    }

    fun probePenyedia(penyedia: PenyediaDto) {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        viewModelScope.launch {
            try {
                val hasil = api.probePenyedia(baseUrl, penyedia.id)
                val pesan = buildString {
                    append("${penyedia.displayName.ifBlank { penyedia.name }}: ${hasil.status} (${hasil.latencyMs} ms)")
                    if (!hasil.error.isNullOrBlank()) append(" · ${hasil.error}")
                }
                _state.update { it.copy(pesanStatus = pesan) }
                muatPenyediaDanSistem()
            } catch (e: Exception) {
                _state.update { it.copy(galatAktif = e.message) }
            }
        }
    }

    fun sinkronModelPenyedia(penyedia: PenyediaDto) {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        viewModelScope.launch {
            try {
                val hasil = api.sinkronModelPenyedia(baseUrl, penyedia.id)
                _state.update {
                    it.copy(pesanStatus = hasil.message.ifBlank { "Tersinkron ${hasil.count} model" })
                }
            } catch (e: Exception) {
                _state.update { it.copy(galatAktif = e.message) }
            }
        }
    }

    fun resetPemutusSirkuit(breaker: PemutusSirkuitDto) {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        viewModelScope.launch {
            try {
                api.resetPemutusSirkuit(baseUrl, breaker.providerId, breaker.model)
                _state.update { it.copy(pesanStatus = "Pemutus sirkuit ${breaker.model} berhasil direset") }
                muatPenyediaDanSistem()
            } catch (e: Exception) {
                _state.update { it.copy(galatAktif = e.message) }
            }
        }
    }

    fun bersihkanCacheRespons() {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        viewModelScope.launch {
            try {
                val hasil = api.bersihkanCache(baseUrl)
                _state.update { it.copy(pesanStatus = hasil.message.ifBlank { "${hasil.deleted} entri cache dibersihkan" }) }
                muatPenyediaDanSistem()
            } catch (e: Exception) {
                _state.update { it.copy(galatAktif = e.message) }
            }
        }
    }

    // --- Kelola (Anggaran, Kunci API, Audit, Setelan) ------------------------

    suspend fun muatKelola() {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        _state.update { it.copy(sedangMemuat = true) }
        try {
            coroutineScope {
                val anggaranDef = async { runCatching { api.ambilDaftarAnggaran(baseUrl) }.getOrDefault(emptyList()) }
                val kunciDef = async { runCatching { api.ambilDaftarKunciApi(baseUrl) }.getOrDefault(emptyList()) }
                val auditDef = async { runCatching { api.ambilLogAudit(baseUrl, 60) }.getOrDefault(emptyList()) }
                _state.update {
                    it.copy(
                        sedangMemuat = false,
                        daftarAnggaran = anggaranDef.await(),
                        daftarKunciApi = kunciDef.await(),
                        daftarLogAudit = auditDef.await(),
                    )
                }
            }
        } catch (e: Exception) {
            _state.update { it.copy(sedangMemuat = false, galatAktif = e.message) }
        }
    }

    fun ubahStatusAnggaran(anggaran: AnggaranDto, aktifBaru: Boolean) {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        viewModelScope.launch {
            try {
                val diperbarui = api.ubahStatusAnggaran(baseUrl, anggaran.id, aktifBaru)
                _state.update { s ->
                    s.copy(
                        daftarAnggaran = s.daftarAnggaran.map { if (it.id == diperbarui.id) diperbarui else it },
                        pesanStatus = "Anggaran ${diperbarui.name} ${if (aktifBaru) "diaktifkan" else "dinonaktifkan"}",
                    )
                }
            } catch (e: Exception) {
                _state.update { it.copy(galatAktif = e.message) }
            }
        }
    }

    fun resetAnggaran(anggaran: AnggaranDto) {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        viewModelScope.launch {
            try {
                val diperbarui = api.resetAnggaran(baseUrl, anggaran.id)
                _state.update { s ->
                    s.copy(
                        daftarAnggaran = s.daftarAnggaran.map { if (it.id == diperbarui.id) diperbarui else it },
                        pesanStatus = "Pemakaian anggaran ${diperbarui.name} direset",
                    )
                }
            } catch (e: Exception) {
                _state.update { it.copy(galatAktif = e.message) }
            }
        }
    }

    fun buatKunciApi(nama: String, rpm: Int?, tpm: Int?) {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        if (nama.isBlank()) return
        viewModelScope.launch {
            try {
                val dibuat = api.buatKunciApi(baseUrl, nama, rpm, tpm)
                _state.update { it.copy(kunciBaruDibuat = dibuat) }
                muatKelola()
            } catch (e: Exception) {
                _state.update { it.copy(galatAktif = e.message) }
            }
        }
    }

    fun ubahStatusKunciApi(kunci: KunciApiDto, aktifBaru: Boolean) {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        viewModelScope.launch {
            try {
                val diperbarui = api.ubahStatusKunciApi(baseUrl, kunci.id, aktifBaru)
                _state.update { s ->
                    s.copy(
                        daftarKunciApi = s.daftarKunciApi.map { if (it.id == diperbarui.id) diperbarui else it },
                        pesanStatus = "Kunci ${diperbarui.name} ${if (aktifBaru) "diaktifkan" else "dinonaktifkan"}",
                    )
                }
            } catch (e: Exception) {
                _state.update { it.copy(galatAktif = e.message) }
            }
        }
    }

    fun rotasiKunciApi(kunci: KunciApiDto) {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        viewModelScope.launch {
            try {
                val hasil = api.rotasiKunciApi(baseUrl, kunci.id)
                _state.update { it.copy(kunciBaruDibuat = hasil) }
                muatKelola()
            } catch (e: Exception) {
                _state.update { it.copy(galatAktif = e.message) }
            }
        }
    }

    fun hapusKunciApi(kunci: KunciApiDto) {
        val baseUrl = _state.value.serverAktif?.baseUrl ?: return
        viewModelScope.launch {
            try {
                api.hapusKunciApi(baseUrl, kunci.id)
                _state.update { s ->
                    s.copy(
                        daftarKunciApi = s.daftarKunciApi.filterNot { it.id == kunci.id },
                        pesanStatus = "Kunci ${kunci.name} dicabut & dihapus",
                    )
                }
            } catch (e: Exception) {
                _state.update { it.copy(galatAktif = e.message) }
            }
        }
    }

    fun tutupDialogKunciBaru() {
        _state.update { it.copy(kunciBaruDibuat = null) }
    }

    // --- Quick-Pins (Muse AI) & Preferensi -----------------------------------

    fun toggleSematanPenyedia(id: String) {
        perbaruiPreferensi { pref ->
            val setBaru = pref.penyediaDisematkan.toMutableSet()
            if (!setBaru.add(id)) setBaru.remove(id)
            pref.copy(penyediaDisematkan = setBaru)
        }
    }

    fun toggleSematanAnggaran(id: String) {
        perbaruiPreferensi { pref ->
            val setBaru = pref.anggaranDisematkan.toMutableSet()
            if (!setBaru.add(id)) setBaru.remove(id)
            pref.copy(anggaranDisematkan = setBaru)
        }
    }

    fun ubahBahasa(bahasa: BahasaAplikasi) = perbaruiPreferensi { it.copy(bahasa = bahasa) }

    fun ubahTema(tema: ModeTema) = perbaruiPreferensi { it.copy(tema = tema) }

    fun ubahKunciBiometrik(aktif: Boolean) = perbaruiPreferensi { it.copy(kunciBiometrikAktif = aktif) }

    fun ubahPantauLatar(aktif: Boolean, intervalMenit: Long = _state.value.preferensi.intervalPantauMenit) {
        perbaruiPreferensi { it.copy(pantauLatarAktif = aktif, intervalPantauMenit = intervalMenit) }
    }

    private fun perbaruiPreferensi(ubah: (PreferensiPengguna) -> PreferensiPengguna) {
        val baru = ubah(_state.value.preferensi)
        penyimpanan.simpanPreferensi(baru)
        _state.update { it.copy(preferensi = baru) }
        sinkronkanJadwalLatar(baru)
    }

    private fun sinkronkanJadwalLatar(pref: PreferensiPengguna) {
        val ctx = getApplication<Application>()
        if (pref.pantauLatarAktif && penyimpanan.ambilServerAktif() != null) {
            PenjadwalPantauProaktif.jadwalkan(ctx, pref.intervalPantauMenit)
        } else {
            PenjadwalPantauProaktif.batalkan(ctx)
        }
    }
}
