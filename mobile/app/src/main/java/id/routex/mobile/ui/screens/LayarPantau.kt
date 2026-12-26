package id.routex.mobile.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import id.routex.mobile.data.model.FormatMetrik
import id.routex.mobile.data.model.KejadianPermintaanDto
import id.routex.mobile.data.model.LogPermintaanDto
import id.routex.mobile.data.model.MuatanPermintaanDto
import id.routex.mobile.ui.components.*
import id.routex.mobile.ui.i18n.LocalKamus
import id.routex.mobile.ui.state.StateAplikasiRouteX
import id.routex.mobile.ui.theme.FontMonoTenang
import id.routex.mobile.ui.theme.LocalPaletTenang
import kotlinx.coroutines.delay

/**
 * Tab 2 — Pantau (Live Request Feed & Request Inspector):
 * Mendukung mode satu kolom + bottom sheet di ponsel dan mode two-pane
 * side-by-side otomatis pada tablet / foldable (>= 600dp) ala Antigravity Android.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LayarPantau(
    state: StateAplikasiRouteX,
    layarLebar: Boolean,
    onUbahCari: (String) -> Unit,
    onCariSubmit: () -> Unit,
    onToggleGalat: () -> Unit,
    onToggleStream: () -> Unit,
    onToggleAutoRefresh: () -> Unit,
    onPilihPermintaan: (LogPermintaanDto) -> Unit,
    onMuatPayload: () -> Unit,
    onTutupInspektor: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current

    // Mode live polling tenang setiap 6 detik bila pengguna mengaktifkan tombol Live
    LaunchedEffect(state.segarkanOtomatisPantau) {
        while (state.segarkanOtomatisPantau) {
            delay(6_000L)
            onCariSubmit()
        }
    }

    val daftarTersaring = remember(state.daftarPermintaan, state.filterHanyaStream, state.kataCariPermintaan) {
        state.daftarPermintaan.filter { item ->
            val cocokStream = !state.filterHanyaStream || item.isStream
            val q = state.kataCariPermintaan.trim()
            val cocokCari = q.isEmpty() ||
                item.requestId.contains(q, ignoreCase = true) ||
                (item.requestedModel ?: item.modelId).orEmpty().contains(q, ignoreCase = true) ||
                item.providerName.orEmpty().contains(q, ignoreCase = true)
            cocokStream && cocokCari
        }
    }

    Row(modifier = Modifier.fillMaxSize()) {
        // Panel Kiri / Utama: Daftar Permintaan
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            OutlinedTextField(
                value = state.kataCariPermintaan,
                onValueChange = onUbahCari,
                placeholder = { Text("${kamus.cari} model, provider, request ID…") },
                singleLine = true,
                leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null, tint = palet.teksRedup) },
                trailingIcon = {
                    IconButton(onClick = onCariSubmit) {
                        Icon(Icons.Rounded.Refresh, contentDescription = kamus.muatUlang, tint = palet.aksenTeks)
                    }
                },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(10.dp),
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                ChipPilihanTenang(
                    label = kamus.filterGalat,
                    terpilih = state.filterHanyaGalat,
                    onClick = onToggleGalat,
                )
                ChipPilihanTenang(
                    label = kamus.filterStream,
                    terpilih = state.filterHanyaStream,
                    onClick = onToggleStream,
                )
                Spacer(Modifier.weight(1f))
                ChipPilihanTenang(
                    label = if (state.segarkanOtomatisPantau) "● ${kamus.segarkanOtomatis}" else kamus.segarkanOtomatis,
                    terpilih = state.segarkanOtomatisPantau,
                    onClick = onToggleAutoRefresh,
                )
            }

            if (daftarTersaring.isEmpty()) {
                StatusKosongTenang(
                    judul = kamus.tanpaPermintaan,
                    deskripsi = "Tarik atau ketuk muat ulang setelah ada trafik melalui /v1/*.",
                    ikon = Icons.Rounded.GraphicEq,
                )
            } else {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    contentPadding = PaddingValues(bottom = 20.dp),
                ) {
                    items(daftarTersaring, key = { it.id.ifBlank { it.requestId } }) { item ->
                        val terpilih = state.permintaanTerpilih?.id == item.id && item.id.isNotBlank()
                        KartuLogPermintaan(
                            item = item,
                            terpilih = terpilih && layarLebar,
                            onClick = { onPilihPermintaan(item) },
                        )
                    }
                }
            }
        }

        // Panel Kanan (Two-Pane pada Tablet & Foldable >= 600dp)
        if (layarLebar) {
            VerticalDivider(color = palet.batas)
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .padding(16.dp),
            ) {
                val terpilih = state.permintaanTerpilih
                if (terpilih == null) {
                    StatusKosongTenang(
                        judul = kamus.inspektorPermintaan,
                        deskripsi = "Pilih salah satu baris permintaan di sebelah kiri untuk membuka air terjun latensi dan linimasa kejadian.",
                        ikon = Icons.Rounded.Timeline,
                    )
                } else {
                    KontenInspektorPermintaan(
                        item = terpilih,
                        kejadian = state.kejadianPermintaan,
                        muatan = state.muatanPermintaan,
                        sedangMemuat = state.sedangMuatInspektor,
                        onMuatPayload = onMuatPayload,
                    )
                }
            }
        }
    }

    // Bottom Sheet Inspektor untuk ponsel (< 600dp)
    if (!layarLebar && state.permintaanTerpilih != null) {
        ModalBottomSheet(
            onDismissRequest = onTutupInspektor,
            containerColor = palet.permukaan,
            contentColor = palet.teksUtama,
            dragHandle = { BottomSheetDefaults.DragHandle(color = palet.batasAktif) },
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 620.dp)
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 24.dp),
            ) {
                KontenInspektorPermintaan(
                    item = state.permintaanTerpilih,
                    kejadian = state.kejadianPermintaan,
                    muatan = state.muatanPermintaan,
                    sedangMemuat = state.sedangMuatInspektor,
                    onMuatPayload = onMuatPayload,
                )
            }
        }
    }
}

@Composable
private fun KartuLogPermintaan(
    item: LogPermintaanDto,
    terpilih: Boolean,
    onClick: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current
    val sukses = item.statusCode in 200..299
    val warnaStatus = if (sukses) palet.sukses else palet.galat
    val latarStatus = if (sukses) palet.suksesHalus else palet.galatHalus

    PanelTenang(
        warnaLatar = if (terpilih) palet.aksenHalus else palet.permukaan,
        warnaBatas = if (terpilih) palet.aksen else palet.batas,
        onClick = onClick,
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.weight(1f),
            ) {
                LencanaStatus(
                    teks = item.statusCode.toString(),
                    warnaTeks = warnaStatus,
                    warnaLatar = latarStatus,
                    tampilkanTitik = false,
                )
                Text(
                    text = item.requestedModel ?: item.modelId ?: "unknown-model",
                    style = MaterialTheme.typography.titleMedium,
                    color = palet.teksUtama,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Text(
                text = FormatMetrik.formatWaktuRingkas(item.createdAt, kamus.bahasa),
                style = MaterialTheme.typography.labelSmall,
                color = palet.teksRedup,
            )
        }

        Spacer(Modifier.height(6.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = buildString {
                    append(item.providerName ?: "gateway")
                    if (item.isStream) append(" · SSE")
                    if (item.usageSource == "lantai") append(" · est")
                },
                style = MaterialTheme.typography.labelMedium,
                color = palet.teksSekunder,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = FormatMetrik.formatLatensiMs(item.durationMs),
                    style = MaterialTheme.typography.labelSmall,
                    color = palet.teksSekunder,
                )
                Text(
                    text = "${FormatMetrik.formatAngkaRingkas(item.totalTokens)} tok",
                    style = MaterialTheme.typography.labelSmall,
                    color = palet.teksSekunder,
                )
                Text(
                    text = FormatMetrik.formatBiayaUsd(item.costUsd, item.unpriced, kamus.belumAdaHarga),
                    style = MaterialTheme.typography.labelSmall,
                    color = if (item.unpriced == true) palet.peringatan else palet.aksenTeks,
                )
            }
        }

        if (!item.errorMessage.isNullOrBlank()) {
            Spacer(Modifier.height(6.dp))
            Text(
                text = item.errorMessage,
                style = MaterialTheme.typography.bodyMedium,
                color = palet.galat,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun KontenInspektorPermintaan(
    item: LogPermintaanDto,
    kejadian: List<KejadianPermintaanDto>,
    muatan: MuatanPermintaanDto?,
    sedangMemuat: Boolean,
    onMuatPayload: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(kamus.inspektorPermintaan, style = MaterialTheme.typography.titleLarge)
                Text(
                    text = item.requestId.ifBlank { item.id },
                    style = MaterialTheme.typography.labelSmall,
                    color = palet.teksRedup,
                )
            }
            LencanaStatus(
                teks = "HTTP ${item.statusCode}",
                warnaTeks = if (item.statusCode in 200..299) palet.sukses else palet.galat,
                warnaLatar = if (item.statusCode in 200..299) palet.suksesHalus else palet.galatHalus,
            )
        }

        // Ringkasan KPI permintaan (presisi biaya 8-desimal)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SelKpiTenang(
                label = "Durasi",
                nilai = FormatMetrik.formatLatensiMs(item.durationMs),
                subteks = "TTFT ${FormatMetrik.formatLatensiMs(item.ttftMs)}",
                modifier = Modifier.weight(1f),
            )
            SelKpiTenang(
                label = "Biaya",
                nilai = FormatMetrik.formatBiayaUsd(item.costUsd, item.unpriced, kamus.belumAdaHarga, presisiPenuh = true),
                subteks = "${item.promptTokens} in · ${item.completionTokens} out",
                warnaNilai = if (item.unpriced == true) palet.peringatan else palet.aksenTeks,
                modifier = Modifier.weight(1f),
            )
        }

        // Air Terjun Latensi (Latency Waterfall)
        PanelTenang(warnaLatar = palet.permukaan1) {
            Text(kamus.airTerjunLatensi, style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(10.dp))
            GrafikWaterfallTenang(
                durasiTotalMs = item.durationMs,
                ttftMs = item.ttftMs,
                kejadian = kejadian,
            )
        }

        // Linimasa Kejadian
        PanelTenang(warnaLatar = palet.permukaan1) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(kamus.linimasaKejadian, style = MaterialTheme.typography.titleMedium)
                if (sedangMemuat) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                }
            }
            Spacer(Modifier.height(8.dp))
            if (kejadian.isEmpty()) {
                Text("Tidak ada event tambahan tercatat.", style = MaterialTheme.typography.bodyMedium, color = palet.teksRedup)
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    kejadian.forEach { ev ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "#${ev.seq} ${ev.kind}",
                                    style = MaterialTheme.typography.labelLarge,
                                    color = palet.teksUtama,
                                )
                                val detailBaris = listOfNotNull(
                                    ev.providerName,
                                    ev.upstreamModel,
                                    ev.statusCode?.let { "HTTP $it" },
                                    ev.errorKind,
                                ).joinToString(" · ")
                                if (detailBaris.isNotBlank()) {
                                    Text(detailBaris, style = MaterialTheme.typography.labelSmall, color = palet.teksRedup)
                                }
                                if (!ev.errorMessage.isNullOrBlank()) {
                                    Text(ev.errorMessage, style = MaterialTheme.typography.bodyMedium, color = palet.galat)
                                }
                            }
                            Text(
                                text = FormatMetrik.formatLatensiMs(ev.latencyMs),
                                style = MaterialTheme.typography.labelSmall,
                                color = palet.aksenTeks,
                            )
                        }
                    }
                }
            }
        }

        // Muatan JSON opsional (on-demand agar hemat kuota seluler)
        PanelTenang(warnaLatar = palet.permukaan1) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(kamus.muatanJson, style = MaterialTheme.typography.titleMedium)
                if (muatan == null) {
                    OutlinedButton(onClick = onMuatPayload, shape = RoundedCornerShape(9.dp)) {
                        Text(kamus.muatMuatan)
                    }
                }
            }
            if (muatan != null) {
                Spacer(Modifier.height(8.dp))
                Text(
                    text = "Request Body:",
                    style = MaterialTheme.typography.labelMedium,
                    color = palet.teksRedup,
                )
                Text(
                    text = muatan.requestBody?.toString()?.take(1500) ?: "—",
                    fontFamily = FontMonoTenang,
                    style = MaterialTheme.typography.labelSmall,
                    color = palet.teksSekunder,
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    text = "Response Body:",
                    style = MaterialTheme.typography.labelMedium,
                    color = palet.teksRedup,
                )
                Text(
                    text = muatan.responseBody?.toString()?.take(1500) ?: "—",
                    fontFamily = FontMonoTenang,
                    style = MaterialTheme.typography.labelSmall,
                    color = palet.teksSekunder,
                )
            }
        }
    }
}
