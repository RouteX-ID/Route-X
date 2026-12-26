package id.routex.mobile

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.routex.mobile.security.GerbangBiometrik
import id.routex.mobile.ui.components.DialogPersetujuanTenang
import id.routex.mobile.ui.components.LembarPindahServer
import id.routex.mobile.ui.components.PanelTenang
import id.routex.mobile.ui.i18n.LocalKamus
import id.routex.mobile.ui.i18n.kamusUntuk
import id.routex.mobile.ui.screens.*
import id.routex.mobile.ui.state.StateAplikasiRouteX
import id.routex.mobile.ui.state.TabUtama
import id.routex.mobile.ui.state.ViewModelRouteX
import id.routex.mobile.ui.theme.LocalPaletTenang
import id.routex.mobile.ui.theme.TemaRouteX

private data class AksiTertunda(
    val judul: String,
    val pesan: String,
    val labelKonfirmasi: String,
    val aksi: () -> Unit,
)

/**
 * Activity utama Route-X Mobile (menggunakan FragmentActivity untuk dukungan
 * BiometricPrompt penuh dan layout adaptif ponsel + tablet/foldable >= 600dp).
 */
class MainActivity : FragmentActivity() {

    private val viewModel: ViewModelRouteX by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        setContent {
            val state by viewModel.state.collectAsStateWithLifecycle()
            val kamus = remember(state.preferensi.bahasa) { kamusUntuk(state.preferensi.bahasa) }

            CompositionLocalProvider(LocalKamus provides kamus) {
                TemaRouteX(modeTema = state.preferensi.tema) {
                    AkarAplikasiRouteX(
                        activity = this,
                        state = state,
                        vm = viewModel,
                    )
                }
            }
        }
    }
}

@Composable
private fun AkarAplikasiRouteX(
    activity: FragmentActivity,
    state: StateAplikasiRouteX,
    vm: ViewModelRouteX,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current
    val context = LocalContext.current

    val snackbarHost = remember { SnackbarHostState() }
    var tampilPindahServer by remember { mutableStateOf(false) }
    var aksiTertunda by remember { mutableStateOf<AksiTertunda?>(null) }

    // Minta izin notifikasi sekali pada Android 13+ saat sudah masuk
    val peluncurIzinNotif = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { }

    LaunchedEffect(state.sudahMasuk) {
        if (state.sudahMasuk && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val izin = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
            if (izin != PackageManager.PERMISSION_GRANTED) {
                peluncurIzinNotif.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    LaunchedEffect(state.pesanStatus, state.galatAktif) {
        val pesan = state.galatAktif ?: state.pesanStatus
        if (!pesan.isNullOrBlank()) {
            snackbarHost.showSnackbar(pesan)
            vm.bersihkanPesan()
        }
    }

    // 1. Layar kunci biometrik saat aplikasi dibuka bila fitur diaktifkan
    if (state.terkunciBiometrik) {
        LaunchedEffect(Unit) {
            GerbangBiometrik.mintaVerifikasi(
                activity = activity,
                judul = kamus.layarTerkunciJudul,
                subjudul = kamus.layarTerkunciDesc,
                padaBerhasil = { vm.bukaKunciBiometrikBerhasil() },
            )
        }
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(palet.latarDasar)
                .padding(24.dp),
            contentAlignment = Alignment.Center,
        ) {
            PanelTenang(padding = PaddingValues(24.dp)) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Fingerprint,
                        contentDescription = null,
                        tint = palet.aksenTeks,
                        modifier = Modifier.size(44.dp),
                    )
                    Text(kamus.layarTerkunciJudul, style = MaterialTheme.typography.titleLarge)
                    Text(kamus.layarTerkunciDesc, style = MaterialTheme.typography.bodyMedium, color = palet.teksRedup)
                    Button(
                        onClick = {
                            GerbangBiometrik.mintaVerifikasi(
                                activity = activity,
                                judul = kamus.layarTerkunciJudul,
                                subjudul = kamus.layarTerkunciDesc,
                                padaBerhasil = { vm.bukaKunciBiometrikBerhasil() },
                            )
                        },
                        shape = RoundedCornerShape(10.dp),
                    ) {
                        Text(kamus.bukaKunci)
                    }
                }
            }
        }
        return
    }

    // 2. Splash pemuatan sesi awal yang tenang
    if (state.sedangMemuatAwal) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(palet.latarDasar),
            contentAlignment = Alignment.Center,
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                CircularProgressIndicator(color = palet.aksenTeks, strokeWidth = 2.5.dp)
                Text("Route-X", style = MaterialTheme.typography.titleMedium, color = palet.teksSekunder)
            }
        }
        return
    }

    // 3. Onboarding / Login atau Form Tambah Server
    if (!state.sudahMasuk || state.tampilkanFormTambahServer) {
        LayarMasuk(
            serverAwal = if (state.tampilkanFormTambahServer) null else state.serverAktif,
            daftarServer = state.daftarServer,
            sedangMemuat = state.sedangMemuat,
            hasilUji = state.hasilUjiServer,
            galat = state.galatAktif,
            dapatBatal = state.tampilkanFormTambahServer && state.sudahMasuk,
            onUjiKoneksi = vm::ujiKoneksiServer,
            onMasuk = vm::masukKeServer,
            onPilihServerLain = vm::gantiServerAktif,
            onBatal = { vm.bukaFormTambahServer(false) },
        )
        return
    }

    // 4. Wajib ganti kata sandi awal
    if (state.wajibGantiSandi) {
        LayarWajibGantiSandi(
            emailPengguna = state.principal?.user?.email.orEmpty(),
            sedangMemuat = state.sedangMemuat,
            galat = state.galatAktif,
            onSimpan = vm::gantiKataSandi,
            onKeluar = vm::keluarDariServer,
        )
        return
    }

    // 5. Shell Utama Adaptif (Ponsel: BottomBar | Tablet & Foldable >= 600dp: NavigationRail)
    val lebarDp = LocalConfiguration.current.screenWidthDp
    val layarLebar = lebarDp >= 600

    val daftarTab = listOf(
        Triple(TabUtama.BERANDA, kamus.tabBeranda, Icons.Rounded.SpaceDashboard),
        Triple(TabUtama.PANTAU, kamus.tabPantau, Icons.Rounded.Timeline),
        Triple(TabUtama.PENYEDIA, kamus.tabPenyedia, Icons.Rounded.Dns),
        Triple(TabUtama.KELOLA, kamus.tabKelola, Icons.Rounded.Tune),
    )

    val mintaAksiSensitif: (String, String, String, () -> Unit) -> Unit = { judul, pesan, label, aksi ->
        aksiTertunda = AksiTertunda(judul, pesan, label, aksi)
    }

    Scaffold(
        containerColor = palet.latarDasar,
        snackbarHost = { SnackbarHost(snackbarHost) },
        topBar = {
            HeaderTenangRouteX(
                state = state,
                onBukaServerSwitcher = { tampilPindahServer = true },
                onSegarkan = vm::segarkanTabAktif,
            )
        },
        bottomBar = {
            if (!layarLebar) {
                NavigationBar(
                    containerColor = palet.latarNavigasi,
                    tonalElevation = 0.dp,
                ) {
                    daftarTab.forEach { (tab, label, ikon) ->
                        val terpilih = state.tabAktif == tab
                        NavigationBarItem(
                            selected = terpilih,
                            onClick = { vm.pilihTab(tab) },
                            icon = { Icon(ikon, contentDescription = label) },
                            label = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = palet.aksenTeks,
                                selectedTextColor = palet.aksenTeks,
                                indicatorColor = palet.aksenHalus,
                                unselectedIconColor = palet.teksRedup,
                                unselectedTextColor = palet.teksRedup,
                            ),
                        )
                    }
                }
            }
        },
    ) { innerPadding ->
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding),
        ) {
            if (layarLebar) {
                NavigationRail(
                    containerColor = palet.latarNavigasi,
                ) {
                    Spacer(Modifier.height(8.dp))
                    daftarTab.forEach { (tab, label, ikon) ->
                        NavigationRailItem(
                            selected = state.tabAktif == tab,
                            onClick = { vm.pilihTab(tab) },
                            icon = { Icon(ikon, contentDescription = label) },
                            label = { Text(label) },
                            colors = NavigationRailItemDefaults.colors(
                                selectedIconColor = palet.aksenTeks,
                                selectedTextColor = palet.aksenTeks,
                                indicatorColor = palet.aksenHalus,
                                unselectedIconColor = palet.teksRedup,
                                unselectedTextColor = palet.teksRedup,
                            ),
                        )
                    }
                }
                VerticalDivider(color = palet.batas)
            }

            Box(modifier = Modifier.weight(1f).fillMaxHeight()) {
                when (state.tabAktif) {
                    TabUtama.BERANDA -> LayarBeranda(
                        state = state,
                        onUbahJendela = vm::ubahJendelaWaktu,
                        onNavigasiTab = vm::pilihTab,
                        onSegarkan = vm::segarkanTabAktif,
                    )
                    TabUtama.PANTAU -> LayarPantau(
                        state = state,
                        layarLebar = layarLebar,
                        onUbahCari = vm::ubahCariPermintaan,
                        onCariSubmit = vm::segarkanTabAktif,
                        onToggleGalat = vm::toggleFilterGalat,
                        onToggleStream = vm::toggleFilterStream,
                        onToggleAutoRefresh = vm::toggleSegarkanOtomatisPantau,
                        onPilihPermintaan = vm::bukaInspektorPermintaan,
                        onMuatPayload = vm::muatMuatanPermintaanAktif,
                        onTutupInspektor = vm::tutupInspektorPermintaan,
                    )
                    TabUtama.PENYEDIA -> LayarPenyedia(
                        state = state,
                        onTogglePenyedia = vm::ubahStatusPenyedia,
                        onProbePenyedia = vm::probePenyedia,
                        onSinkronModel = vm::sinkronModelPenyedia,
                        onTogglePinPenyedia = vm::toggleSematanPenyedia,
                        onResetPemutus = vm::resetPemutusSirkuit,
                        onBersihkanCache = vm::bersihkanCacheRespons,
                        onMintaAksiSensitif = mintaAksiSensitif,
                    )
                    TabUtama.KELOLA -> LayarKelola(
                        state = state,
                        onToggleAnggaran = vm::ubahStatusAnggaran,
                        onResetAnggaran = vm::resetAnggaran,
                        onTogglePinAnggaran = vm::toggleSematanAnggaran,
                        onBuatKunciApi = vm::buatKunciApi,
                        onToggleKunciApi = vm::ubahStatusKunciApi,
                        onRotasiKunciApi = vm::rotasiKunciApi,
                        onHapusKunciApi = vm::hapusKunciApi,
                        onTutupDialogKunciBaru = vm::tutupDialogKunciBaru,
                        onBukaPindahServer = { tampilPindahServer = true },
                        onUbahBahasa = vm::ubahBahasa,
                        onUbahTema = vm::ubahTema,
                        onUbahBiometrik = vm::ubahKunciBiometrik,
                        onUbahPantauLatar = vm::ubahPantauLatar,
                        onGantiSandi = vm::gantiKataSandi,
                        onKeluar = vm::keluarDariServer,
                        onMintaAksiSensitif = mintaAksiSensitif,
                    )
                }
            }
        }
    }

    // Bottom sheet Server Switcher ala Antigravity Mobile
    if (tampilPindahServer) {
        LembarPindahServer(
            daftarServer = state.daftarServer,
            serverAktifId = state.serverAktif?.id,
            onPilihServer = vm::gantiServerAktif,
            onTambahServer = { vm.bukaFormTambahServer(true) },
            onHapusServer = vm::hapusProfilServer,
            onTutup = { tampilPindahServer = false },
        )
    }

    // Approval Gate (Claude Duet / Muse AI) + Biometrik opsional untuk aksi sensitif
    val tertunda = aksiTertunda
    if (tertunda != null) {
        DialogPersetujuanTenang(
            judul = tertunda.judul,
            pesan = tertunda.pesan,
            labelKonfirmasi = tertunda.labelKonfirmasi,
            onBatal = { aksiTertunda = null },
            onKonfirmasi = {
                val eksekusi = tertunda.aksi
                aksiTertunda = null
                if (state.preferensi.kunciBiometrikAktif) {
                    GerbangBiometrik.mintaVerifikasi(
                        activity = activity,
                        judul = tertunda.judul,
                        subjudul = "Konfirmasi biometrik untuk menjalankan aksi ini",
                        padaBerhasil = eksekusi,
                    )
                } else {
                    eksekusi()
                }
            },
        )
    }
}

/**
 * Header atas tipis dengan tombol Server Switcher & indikator kesehatan real-time.
 */
@Composable
private fun HeaderTenangRouteX(
    state: StateAplikasiRouteX,
    onBukaServerSwitcher: () -> Unit,
    onSegarkan: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val readyOk = state.statusReadyz == null || state.statusReadyz.status == "ok"

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(palet.latarNavigasi)
            .statusBarsPadding(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // Pill Server Switcher bergaya Antigravity
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .background(palet.permukaan)
                    .clickable(onClick = onBukaServerSwitcher)
                    .padding(horizontal = 12.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .clip(CircleShape)
                        .background(if (readyOk) palet.sukses else palet.peringatan),
                )
                Text(
                    text = state.serverAktif?.nama ?: "Route-X",
                    style = MaterialTheme.typography.titleMedium,
                    color = palet.teksUtama,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Icon(
                    imageVector = Icons.Rounded.UnfoldMore,
                    contentDescription = null,
                    tint = palet.teksRedup,
                    modifier = Modifier.size(16.dp),
                )
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
                if (state.sedangMemuat) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(18.dp),
                        strokeWidth = 2.dp,
                        color = palet.aksenTeks,
                    )
                    Spacer(Modifier.width(10.dp))
                }
                IconButton(onClick = onSegarkan) {
                    Icon(Icons.Rounded.Refresh, contentDescription = null, tint = palet.teksSekunder)
                }
            }
        }
        HorizontalDivider(color = palet.batas)
    }
}
