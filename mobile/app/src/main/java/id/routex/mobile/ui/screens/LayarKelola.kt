package id.routex.mobile.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import id.routex.mobile.data.model.*
import id.routex.mobile.ui.components.*
import id.routex.mobile.ui.i18n.LocalKamus
import id.routex.mobile.ui.state.StateAplikasiRouteX
import id.routex.mobile.ui.theme.FontMonoTenang
import id.routex.mobile.ui.theme.LocalPaletTenang

private enum class SubTabKelola {
    ANGGARAN,
    KUNCI_API,
    AUDIT,
    SETELAN,
}

/**
 * Tab 4 — Kelola (Budgets, API Keys, Audit Log, & Setelan):
 * Menggabungkan kontrol konektor/kunci satu ketuk & log aktivitas transparan
 * ala Muse AI dengan approval gate tenang ala Claude Duet.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LayarKelola(
    state: StateAplikasiRouteX,
    onToggleAnggaran: (AnggaranDto, Boolean) -> Unit,
    onResetAnggaran: (AnggaranDto) -> Unit,
    onTogglePinAnggaran: (String) -> Unit,
    onBuatKunciApi: (nama: String, rpm: Int?, tpm: Int?) -> Unit,
    onToggleKunciApi: (KunciApiDto, Boolean) -> Unit,
    onRotasiKunciApi: (KunciApiDto) -> Unit,
    onHapusKunciApi: (KunciApiDto) -> Unit,
    onTutupDialogKunciBaru: () -> Unit,
    onBukaPindahServer: () -> Unit,
    onUbahBahasa: (BahasaAplikasi) -> Unit,
    onUbahTema: (ModeTema) -> Unit,
    onUbahBiometrik: (Boolean) -> Unit,
    onUbahPantauLatar: (Boolean, Long) -> Unit,
    onGantiSandi: (String, String) -> Unit,
    onKeluar: () -> Unit,
    onMintaAksiSensitif: (judul: String, pesan: String, label: String, aksi: () -> Unit) -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current
    val clipboard = LocalClipboardManager.current

    var subTab by remember { mutableStateOf(SubTabKelola.ANGGARAN) }
    var tampilBuatKunci by remember { mutableStateOf(false) }
    var tampilGantiSandi by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            ChipPilihanTenang(
                label = kamus.subAnggaran,
                terpilih = subTab == SubTabKelola.ANGGARAN,
                onClick = { subTab = SubTabKelola.ANGGARAN },
                modifier = Modifier.weight(1f),
            )
            ChipPilihanTenang(
                label = kamus.subKunciApi,
                terpilih = subTab == SubTabKelola.KUNCI_API,
                onClick = { subTab = SubTabKelola.KUNCI_API },
                modifier = Modifier.weight(1f),
            )
            ChipPilihanTenang(
                label = kamus.subAudit,
                terpilih = subTab == SubTabKelola.AUDIT,
                onClick = { subTab = SubTabKelola.AUDIT },
                modifier = Modifier.weight(1f),
            )
            ChipPilihanTenang(
                label = kamus.subPengaturan,
                terpilih = subTab == SubTabKelola.SETELAN,
                onClick = { subTab = SubTabKelola.SETELAN },
                modifier = Modifier.weight(1f),
            )
        }

        when (subTab) {
            SubTabKelola.ANGGARAN -> {
                if (state.daftarAnggaran.isEmpty()) {
                    StatusKosongTenang(
                        judul = "Belum ada aturan anggaran",
                        deskripsi = "Aturan anggaran global, penyedia, model, atau kunci API akan tampil di sini.",
                        ikon = Icons.Rounded.AccountBalanceWallet,
                    )
                } else {
                    LazyColumn(
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        contentPadding = PaddingValues(bottom = 20.dp),
                    ) {
                        items(state.daftarAnggaran, key = { it.id }) { b ->
                            val disemat = b.id in state.preferensi.anggaranDisematkan
                            KartuAnggaran(
                                anggaran = b,
                                disematkan = disemat,
                                onToggle = { aktif -> onToggleAnggaran(b, aktif) },
                                onTogglePin = { onTogglePinAnggaran(b.id) },
                                onReset = {
                                    onMintaAksiSensitif(
                                        kamus.resetAnggaran,
                                        "Reset angka pemakaian berjalan untuk anggaran \"${b.name}\" kembali ke \$0.00?",
                                        kamus.resetAnggaran,
                                    ) { onResetAnggaran(b) }
                                },
                            )
                        }
                    }
                }
            }

            SubTabKelola.KUNCI_API -> {
                Button(
                    onClick = { tampilBuatKunci = true },
                    modifier = Modifier.fillMaxWidth().height(44.dp),
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = palet.aksen, contentColor = Color.White),
                ) {
                    Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(kamus.buatKunciBaru, fontWeight = FontWeight.SemiBold)
                }

                if (state.daftarKunciApi.isEmpty()) {
                    StatusKosongTenang(
                        judul = "Belum ada kunci API",
                        deskripsi = "Buat kunci API untuk menghubungkan SDK OpenAI, Anthropic, atau CLI pengembang.",
                        ikon = Icons.Rounded.Key,
                    )
                } else {
                    LazyColumn(
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        contentPadding = PaddingValues(bottom = 20.dp),
                    ) {
                        items(state.daftarKunciApi, key = { it.id }) { k ->
                            KartuKunciApi(
                                kunci = k,
                                onToggle = { aktif -> onToggleKunciApi(k, aktif) },
                                onRotasi = {
                                    onMintaAksiSensitif(
                                        kamus.rotasiKunci,
                                        "Rotasi kunci \"${k.name}\"? Kunci lama akan segera tidak berlaku.",
                                        kamus.rotasiKunci,
                                    ) { onRotasiKunciApi(k) }
                                },
                                onCabut = {
                                    onMintaAksiSensitif(
                                        kamus.cabutKunci,
                                        "Cabut & hapus permanen kunci \"${k.name}\"? Klien yang memakainya akan langsung ditolak 401.",
                                        kamus.cabutKunci,
                                    ) { onHapusKunciApi(k) }
                                },
                            )
                        }
                    }
                }
            }

            SubTabKelola.AUDIT -> {
                if (state.daftarLogAudit.isEmpty()) {
                    StatusKosongTenang(
                        judul = "Log audit masih kosong",
                        deskripsi = "Seluruh aktivitas login dan perubahan konfigurasi tercatat transparan di sini.",
                        ikon = Icons.Rounded.History,
                    )
                } else {
                    LazyColumn(
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        contentPadding = PaddingValues(bottom = 20.dp),
                    ) {
                        items(state.daftarLogAudit, key = { it.id }) { log ->
                            PanelTenang(padding = PaddingValues(12.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text(
                                        text = log.action,
                                        style = MaterialTheme.typography.titleMedium,
                                        color = palet.teksUtama,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Text(
                                        text = FormatMetrik.formatWaktuRingkas(log.occurredAt, kamus.bahasa),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = palet.teksRedup,
                                    )
                                }
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    text = buildString {
                                        append(log.resourceType)
                                        if (!log.resourceId.isNullOrBlank()) append(" #${log.resourceId.take(10)}")
                                        if (!log.actorEmail.isNullOrBlank()) append(" · ${log.actorEmail}")
                                    },
                                    style = MaterialTheme.typography.labelSmall,
                                    color = palet.teksSekunder,
                                )
                            }
                        }
                    }
                }
            }

            SubTabKelola.SETELAN -> {
                KontenPengaturan(
                    state = state,
                    onBukaPindahServer = onBukaPindahServer,
                    onUbahBahasa = onUbahBahasa,
                    onUbahTema = onUbahTema,
                    onUbahBiometrik = onUbahBiometrik,
                    onUbahPantauLatar = onUbahPantauLatar,
                    onBukaGantiSandi = { tampilGantiSandi = true },
                    onKeluar = onKeluar,
                )
            }
        }
    }

    // Dialog pembuatan Kunci API baru
    if (tampilBuatKunci) {
        var nama by remember { mutableStateOf("") }
        var rpmText by remember { mutableStateOf("") }
        var tpmText by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { tampilBuatKunci = false },
            containerColor = palet.permukaan,
            shape = RoundedCornerShape(16.dp),
            title = { Text(kamus.buatKunciBaru) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = nama,
                        onValueChange = { nama = it },
                        label = { Text("Nama Kunci (mis. Claude Code HP)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = rpmText,
                        onValueChange = { rpmText = it.filter(Char::isDigit) },
                        label = { Text("Batas RPM (opsional)") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = tpmText,
                        onValueChange = { tpmText = it.filter(Char::isDigit) },
                        label = { Text("Batas TPM (opsional)") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
            dismissButton = {
                TextButton(onClick = { tampilBuatKunci = false }) { Text(kamus.batal) }
            },
            confirmButton = {
                Button(
                    onClick = {
                        onBuatKunciApi(nama, rpmText.toIntOrNull(), tpmText.toIntOrNull())
                        tampilBuatKunci = false
                    },
                    enabled = nama.isNotBlank(),
                ) { Text(kamus.simpan) }
            },
        )
    }

    // Dialog satu kali tampil untuk kunci mentah baru / hasil rotasi
    val kunciBaru = state.kunciBaruDibuat
    if (kunciBaru != null) {
        AlertDialog(
            onDismissRequest = onTutupDialogKunciBaru,
            containerColor = palet.permukaan,
            shape = RoundedCornerShape(16.dp),
            icon = { Icon(Icons.Rounded.VpnKey, contentDescription = null, tint = palet.sukses) },
            title = { Text(kunciBaru.key.name.ifBlank { "Kunci API Baru" }) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(kamus.salinKunciSekali, style = MaterialTheme.typography.bodyMedium, color = palet.peringatan)
                    PanelTenang(warnaLatar = palet.latarDasar, padding = PaddingValues(12.dp)) {
                        Text(
                            text = kunciBaru.rawKey,
                            fontFamily = FontMonoTenang,
                            style = MaterialTheme.typography.labelSmall,
                            color = palet.sukses,
                        )
                    }
                }
            },
            dismissButton = {
                TextButton(onClick = onTutupDialogKunciBaru) { Text(kamus.tutup) }
            },
            confirmButton = {
                Button(
                    onClick = {
                        clipboard.setText(AnnotatedString(kunciBaru.rawKey))
                        onTutupDialogKunciBaru()
                    },
                ) {
                    Icon(Icons.Rounded.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(kamus.salin)
                }
            },
        )
    }

    // Dialog ganti kata sandi dari menu pengaturan
    if (tampilGantiSandi) {
        var lama by remember { mutableStateOf("") }
        var baru by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { tampilGantiSandi = false },
            containerColor = palet.permukaan,
            shape = RoundedCornerShape(16.dp),
            title = { Text(kamus.gantiSandi) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = lama,
                        onValueChange = { lama = it },
                        label = { Text(kamus.sandiSaatIni) },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                    )
                    OutlinedTextField(
                        value = baru,
                        onValueChange = { baru = it },
                        label = { Text(kamus.sandiBaru) },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                    )
                }
            },
            dismissButton = {
                TextButton(onClick = { tampilGantiSandi = false }) { Text(kamus.batal) }
            },
            confirmButton = {
                Button(
                    onClick = {
                        onGantiSandi(lama, baru)
                        tampilGantiSandi = false
                    },
                    enabled = lama.isNotBlank() && baru.length >= 12,
                ) { Text(kamus.simpan) }
            },
        )
    }
}

@Composable
private fun KartuAnggaran(
    anggaran: AnggaranDto,
    disematkan: Boolean,
    onToggle: (Boolean) -> Unit,
    onTogglePin: () -> Unit,
    onReset: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current
    val rasio = anggaran.rasioPemakaian()
    val persen = (rasio * 100.0).toInt()
    val melewati = rasio >= 1.0
    val mendekati = rasio >= anggaran.ambangFraksi()
    val warnaBar = when {
        melewati -> palet.galat
        mendekati -> palet.peringatan
        else -> palet.sukses
    }

    PanelTenang(warnaBatas = if (melewati) palet.galat.copy(alpha = 0.5f) else palet.batas) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(anggaran.name, style = MaterialTheme.typography.titleMedium, color = palet.teksUtama)
                Text(
                    text = "${anggaran.scope} · ${anggaran.period} · aksi: ${anggaran.actionOnExceed ?: anggaran.action}",
                    style = MaterialTheme.typography.labelSmall,
                    color = palet.teksRedup,
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onTogglePin) {
                    Icon(
                        imageVector = Icons.Rounded.PushPin,
                        contentDescription = null,
                        tint = if (disematkan) palet.aksenTeks else palet.teksRedup,
                        modifier = Modifier.size(18.dp),
                    )
                }
                Switch(checked = anggaran.enabled, onCheckedChange = onToggle)
            }
        }

        Spacer(Modifier.height(8.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = "${FormatMetrik.formatBiayaUsd(anggaran.spentUsd)} / ${FormatMetrik.formatBiayaUsd(anggaran.batasEfektifUsd())}",
                style = MaterialTheme.typography.labelSmall,
                color = palet.teksUtama,
            )
            Text(
                text = "$persen%",
                style = MaterialTheme.typography.labelSmall,
                color = warnaBar,
            )
        }
        Spacer(Modifier.height(6.dp))
        LinearProgressIndicator(
            progress = { rasio.toFloat().coerceIn(0f, 1f) },
            modifier = Modifier.fillMaxWidth().height(7.dp).clip(RoundedCornerShape(999.dp)),
            color = warnaBar,
            trackColor = palet.permukaan2,
        )

        Spacer(Modifier.height(10.dp))
        OutlinedButton(
            onClick = onReset,
            shape = RoundedCornerShape(9.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Icon(Icons.Rounded.RestartAlt, contentDescription = null, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(6.dp))
            Text(kamus.resetAnggaran)
        }
    }
}

@Composable
private fun KartuKunciApi(
    kunci: KunciApiDto,
    onToggle: (Boolean) -> Unit,
    onRotasi: () -> Unit,
    onCabut: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current

    PanelTenang {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(kunci.name, style = MaterialTheme.typography.titleMedium, color = palet.teksUtama)
                Text(
                    text = kunci.maskedKey.ifBlank { "${kunci.prefix ?: "rx"}…${kunci.last4 ?: ""}" },
                    style = MaterialTheme.typography.labelSmall,
                    color = palet.aksenTeks,
                )
            }
            Switch(checked = kunci.enabled, onCheckedChange = onToggle)
        }

        val detailLimit = listOfNotNull(
            kunci.rpmLimit?.let { "RPM $it" },
            kunci.tpmLimit?.let { "TPM $it" },
            kunci.lastUsedAt?.let { "Terakhir ${FormatMetrik.formatWaktuRingkas(it, kamus.bahasa)}" },
        ).joinToString(" · ")
        if (detailLimit.isNotBlank()) {
            Spacer(Modifier.height(6.dp))
            Text(detailLimit, style = MaterialTheme.typography.labelSmall, color = palet.teksRedup)
        }

        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(
                onClick = onRotasi,
                shape = RoundedCornerShape(9.dp),
                modifier = Modifier.weight(1f),
            ) {
                Icon(Icons.Rounded.Autorenew, contentDescription = null, modifier = Modifier.size(15.dp))
                Spacer(Modifier.width(5.dp))
                Text(kamus.rotasiKunci, maxLines = 1)
            }
            OutlinedButton(
                onClick = onCabut,
                shape = RoundedCornerShape(9.dp),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = palet.galat),
                modifier = Modifier.weight(1f),
            ) {
                Icon(Icons.Rounded.DeleteOutline, contentDescription = null, modifier = Modifier.size(15.dp))
                Spacer(Modifier.width(5.dp))
                Text(kamus.cabutKunci, maxLines = 1)
            }
        }
    }
}

@Composable
private fun KontenPengaturan(
    state: StateAplikasiRouteX,
    onBukaPindahServer: () -> Unit,
    onUbahBahasa: (BahasaAplikasi) -> Unit,
    onUbahTema: (ModeTema) -> Unit,
    onUbahBiometrik: (Boolean) -> Unit,
    onUbahPantauLatar: (Boolean, Long) -> Unit,
    onBukaGantiSandi: () -> Unit,
    onKeluar: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current
    val pref = state.preferensi

    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 24.dp),
    ) {
        // Profil Server & Akun Aktif
        item(key = "akun") {
            PanelTenang(onClick = onBukaPindahServer) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(state.serverAktif?.nama ?: "Route-X", style = MaterialTheme.typography.titleMedium)
                        Text(
                            text = state.serverAktif?.baseUrl.orEmpty(),
                            style = MaterialTheme.typography.labelSmall,
                            color = palet.aksenTeks,
                        )
                        Text(
                            text = state.principal?.user?.email.orEmpty(),
                            style = MaterialTheme.typography.bodyMedium,
                            color = palet.teksRedup,
                        )
                    }
                    LencanaStatus(
                        teks = kamus.gantiServer,
                        warnaTeks = palet.aksenTeks,
                        warnaLatar = palet.aksenHalus,
                        tampilkanTitik = false,
                    )
                }
            }
        }

        // Bahasa ID / EN
        item(key = "bahasa") {
            PanelTenang {
                Text(kamus.pengaturanBahasa, style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ChipPilihanTenang(
                        label = "Bahasa Indonesia",
                        terpilih = pref.bahasa == BahasaAplikasi.ID,
                        onClick = { onUbahBahasa(BahasaAplikasi.ID) },
                        modifier = Modifier.weight(1f),
                    )
                    ChipPilihanTenang(
                        label = "English",
                        terpilih = pref.bahasa == BahasaAplikasi.EN,
                        onClick = { onUbahBahasa(BahasaAplikasi.EN) },
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }

        // Tema Calm Dark / Terang / Sistem
        item(key = "tema") {
            PanelTenang {
                Text(kamus.pengaturanTema, style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ChipPilihanTenang(
                        label = kamus.temaGelap,
                        terpilih = pref.tema == ModeTema.GELAP,
                        onClick = { onUbahTema(ModeTema.GELAP) },
                        modifier = Modifier.weight(1f),
                    )
                    ChipPilihanTenang(
                        label = kamus.temaTerang,
                        terpilih = pref.tema == ModeTema.TERANG,
                        onClick = { onUbahTema(ModeTema.TERANG) },
                        modifier = Modifier.weight(1f),
                    )
                    ChipPilihanTenang(
                        label = kamus.temaSistem,
                        terpilih = pref.tema == ModeTema.SISTEM,
                        onClick = { onUbahTema(ModeTema.SISTEM) },
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }

        // Keamanan Biometrik & Pemantauan Proaktif
        item(key = "keamanan") {
            PanelTenang {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(kamus.kunciBiometrik, style = MaterialTheme.typography.titleMedium)
                        Text(kamus.kunciBiometrikDesc, style = MaterialTheme.typography.bodyMedium, color = palet.teksRedup)
                    }
                    Switch(checked = pref.kunciBiometrikAktif, onCheckedChange = onUbahBiometrik)
                }
                HorizontalDivider(modifier = Modifier.padding(vertical = 10.dp), color = palet.batasHalus)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(kamus.pantauProaktif, style = MaterialTheme.typography.titleMedium)
                        Text(kamus.pantauProaktifDesc, style = MaterialTheme.typography.bodyMedium, color = palet.teksRedup)
                    }
                    Switch(
                        checked = pref.pantauLatarAktif,
                        onCheckedChange = { aktif -> onUbahPantauLatar(aktif, pref.intervalPantauMenit) },
                    )
                }
                if (pref.pantauLatarAktif) {
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(15L to "15m", 30L to "30m", 60L to "60m").forEach { (menit, label) ->
                            ChipPilihanTenang(
                                label = label,
                                terpilih = pref.intervalPantauMenit == menit,
                                onClick = { onUbahPantauLatar(true, menit) },
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }
            }
        }

        // Aksi akun (Ganti sandi & Keluar)
        item(key = "aksi_akun") {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = onBukaGantiSandi,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth().height(46.dp),
                ) {
                    Icon(Icons.Rounded.Password, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(kamus.gantiSandi)
                }
                OutlinedButton(
                    onClick = onKeluar,
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = palet.galat),
                    modifier = Modifier.fillMaxWidth().height(46.dp),
                ) {
                    Icon(Icons.Rounded.Logout, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(kamus.keluar)
                }
            }
        }
    }
}
