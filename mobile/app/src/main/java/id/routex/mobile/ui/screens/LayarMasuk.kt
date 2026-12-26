package id.routex.mobile.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import id.routex.mobile.data.model.ProfilServer
import id.routex.mobile.ui.components.LencanaStatus
import id.routex.mobile.ui.components.PanelTenang
import id.routex.mobile.ui.i18n.LocalKamus
import id.routex.mobile.ui.state.HasilUjiServer
import id.routex.mobile.ui.theme.FontMonoTenang
import id.routex.mobile.ui.theme.LocalPaletTenang

/**
 * Layar onboarding & masuk multi-server bergaya Antigravity + Calm Console:
 * mendukung uji koneksi langsung ke /healthz & /readyz, petunjuk onboarding
 * /api/auth/setup-hint, dan opsi "Ingat sesi 30 hari".
 */
@Composable
fun LayarMasuk(
    serverAwal: ProfilServer?,
    daftarServer: List<ProfilServer>,
    sedangMemuat: Boolean,
    hasilUji: HasilUjiServer?,
    galat: String?,
    dapatBatal: Boolean,
    onUjiKoneksi: (String) -> Unit,
    onMasuk: (nama: String, url: String, email: String, password: String, keepSignedIn: Boolean) -> Unit,
    onPilihServerLain: (ProfilServer) -> Unit,
    onBatal: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current

    var namaServer by remember(serverAwal?.id) { mutableStateOf(serverAwal?.nama.orEmpty()) }
    var urlServer by remember(serverAwal?.id) { mutableStateOf(serverAwal?.baseUrl.orEmpty()) }
    var email by remember(serverAwal?.id) { mutableStateOf(serverAwal?.emailTerakhir.orEmpty()) }
    var kataSandi by remember { mutableStateOf("") }
    var tampilkanSandi by remember { mutableStateOf(false) }
    var ingatSaya by remember { mutableStateOf(true) }

    // Isi otomatis email dari setup-hint jika server baru di-bootstrap
    LaunchedEffect(hasilUji?.petunjukSetup?.defaultEmail) {
        val defaultEmail = hasilUji?.petunjukSetup?.defaultEmail
        if (!defaultEmail.isNullOrBlank() && email.isBlank()) {
            email = defaultEmail
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(palet.latarDasar)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        // Header tenang dengan tombol kembali bila menambah server baru
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(palet.aksenHalus),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Hub,
                        contentDescription = null,
                        tint = palet.aksenTeks,
                        modifier = Modifier.size(20.dp),
                    )
                }
                Column {
                    Text("Route-X", style = MaterialTheme.typography.titleLarge, color = palet.teksUtama)
                    Text("Calm Mobile Console", style = MaterialTheme.typography.labelMedium, color = palet.teksRedup)
                }
            }
            if (dapatBatal) {
                TextButton(onClick = onBatal) {
                    Text(kamus.batal, color = palet.teksSekunder)
                }
            }
        }

        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(kamus.judulMasuk, style = MaterialTheme.typography.headlineSmall, color = palet.teksUtama)
            Text(kamus.subjudulMasuk, style = MaterialTheme.typography.bodyMedium, color = palet.teksRedup)
        }

        // Pilih cepat server tersimpan bila sudah pernah menambahkan lebih dari satu
        if (daftarServer.isNotEmpty() && !dapatBatal) {
            PanelTenang(padding = PaddingValues(12.dp), warnaLatar = palet.permukaan1) {
                Text(kamus.gantiServer, style = MaterialTheme.typography.labelMedium, color = palet.teksRedup)
                Spacer(Modifier.height(8.dp))
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    daftarServer.forEach { srv ->
                        val dipilih = srv.baseUrl.equals(urlServer.trim(), ignoreCase = true)
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (dipilih) palet.aksenHalus else Color.Transparent)
                                .padding(horizontal = 8.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(srv.nama, style = MaterialTheme.typography.labelLarge, color = palet.teksUtama)
                                Text(srv.baseUrl, style = MaterialTheme.typography.labelSmall, color = palet.teksRedup)
                            }
                            TextButton(onClick = {
                                namaServer = srv.nama
                                urlServer = srv.baseUrl
                                email = srv.emailTerakhir
                                onPilihServerLain(srv)
                            }) {
                                Text(kamus.aktif, color = palet.aksenTeks)
                            }
                        }
                    }
                }
            }
        }

        // Formulir koneksi server & uji /healthz + /readyz
        PanelTenang(padding = PaddingValues(16.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(
                    value = namaServer,
                    onValueChange = { namaServer = it },
                    label = { Text(kamus.namaServer) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(10.dp),
                )

                OutlinedTextField(
                    value = urlServer,
                    onValueChange = { urlServer = it },
                    label = { Text(kamus.urlServer) },
                    placeholder = { Text("https://gateway.domainkamu.id", fontFamily = FontMonoTenang) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(10.dp),
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    OutlinedButton(
                        onClick = { onUjiKoneksi(urlServer) },
                        enabled = urlServer.isNotBlank() && !sedangMemuat,
                        shape = RoundedCornerShape(9.dp),
                    ) {
                        Icon(Icons.Rounded.NetworkCheck, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(kamus.ujiKoneksi)
                    }

                    if (hasilUji != null) {
                        LencanaStatus(
                            teks = if (hasilUji.berhasil) kamus.serverTerjangkau else kamus.serverGagalDijangkau,
                            warnaTeks = if (hasilUji.berhasil) palet.sukses else palet.galat,
                            warnaLatar = if (hasilUji.berhasil) palet.suksesHalus else palet.galatHalus,
                        )
                    }
                }

                if (hasilUji != null) {
                    Text(
                        text = hasilUji.pesan,
                        style = MaterialTheme.typography.labelSmall,
                        color = if (hasilUji.berhasil) palet.teksSekunder else palet.galat,
                    )
                    if (hasilUji.petunjukSetup?.hasDefaultAdmin == true) {
                        Text(
                            text = hasilUji.petunjukSetup.message
                                ?: "Admin awal terdeteksi (${hasilUji.petunjukSetup.defaultEmail ?: "admin"}). Siapkan kata sandi dari konfigurasi server.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = palet.peringatan,
                        )
                    }
                }

                HorizontalDivider(color = palet.batasHalus)

                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it },
                    label = { Text(kamus.email) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(10.dp),
                )

                OutlinedTextField(
                    value = kataSandi,
                    onValueChange = { kataSandi = it },
                    label = { Text(kamus.kataSandi) },
                    singleLine = true,
                    visualTransformation = if (tampilkanSandi) VisualTransformation.None else PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    trailingIcon = {
                        IconButton(onClick = { tampilkanSandi = !tampilkanSandi }) {
                            Icon(
                                imageVector = if (tampilkanSandi) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                contentDescription = null,
                                tint = palet.teksRedup,
                            )
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(10.dp),
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(kamus.ingatSaya, style = MaterialTheme.typography.bodyMedium, color = palet.teksSekunder)
                    Switch(checked = ingatSaya, onCheckedChange = { ingatSaya = it })
                }

                if (!galat.isNullOrBlank()) {
                    PanelTenang(
                        warnaLatar = palet.galatHalus,
                        warnaBatas = palet.galat.copy(alpha = 0.45f),
                        padding = PaddingValues(12.dp),
                    ) {
                        Text(galat, style = MaterialTheme.typography.bodyMedium, color = palet.galat)
                    }
                }

                Button(
                    onClick = { onMasuk(namaServer, urlServer, email, kataSandi, ingatSaya) },
                    enabled = urlServer.isNotBlank() && email.isNotBlank() && kataSandi.isNotBlank() && !sedangMemuat,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp),
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = palet.aksen,
                        contentColor = Color.White,
                    ),
                ) {
                    if (sedangMemuat) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = Color.White,
                        )
                    } else {
                        Text(kamus.tombolMasuk, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
    }
}

/**
 * Layar wajib ganti kata sandi awal mengikuti kontrak `must_change_password` backend.
 */
@Composable
fun LayarWajibGantiSandi(
    emailPengguna: String,
    sedangMemuat: Boolean,
    galat: String?,
    onSimpan: (sandiSaatIni: String, sandiBaru: String) -> Unit,
    onKeluar: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current
    var sandiLama by remember { mutableStateOf("") }
    var sandiBaru by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(palet.latarDasar)
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(20.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        PanelTenang(padding = PaddingValues(18.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(Icons.Rounded.LockReset, contentDescription = null, tint = palet.peringatan, modifier = Modifier.size(28.dp))
                Text(kamus.wajibGantiSandiJudul, style = MaterialTheme.typography.titleLarge, color = palet.teksUtama)
                Text("${kamus.wajibGantiSandiDesc} ($emailPengguna)", style = MaterialTheme.typography.bodyMedium, color = palet.teksSekunder)

                OutlinedTextField(
                    value = sandiLama,
                    onValueChange = { sandiLama = it },
                    label = { Text(kamus.sandiSaatIni) },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(10.dp),
                )
                OutlinedTextField(
                    value = sandiBaru,
                    onValueChange = { sandiBaru = it },
                    label = { Text(kamus.sandiBaru) },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(10.dp),
                )

                if (!galat.isNullOrBlank()) {
                    Text(galat, style = MaterialTheme.typography.bodyMedium, color = palet.galat)
                }

                Button(
                    onClick = { onSimpan(sandiLama, sandiBaru) },
                    enabled = sandiLama.isNotBlank() && sandiBaru.length >= 12 && !sedangMemuat,
                    modifier = Modifier.fillMaxWidth().height(46.dp),
                    shape = RoundedCornerShape(10.dp),
                ) {
                    Text(kamus.simpanSandi, fontWeight = FontWeight.SemiBold)
                }

                TextButton(onClick = onKeluar, modifier = Modifier.align(Alignment.CenterHorizontally)) {
                    Text(kamus.keluar, color = palet.teksRedup)
                }
            }
        }
    }
}
