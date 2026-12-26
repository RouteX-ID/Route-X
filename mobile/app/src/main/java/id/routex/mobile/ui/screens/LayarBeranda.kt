package id.routex.mobile.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import id.routex.mobile.data.model.FormatMetrik
import id.routex.mobile.ui.components.*
import id.routex.mobile.ui.i18n.LocalKamus
import id.routex.mobile.ui.state.ItemTriase
import id.routex.mobile.ui.state.StateAplikasiRouteX
import id.routex.mobile.ui.state.TabUtama
import id.routex.mobile.ui.theme.FontMonoTenang
import id.routex.mobile.ui.theme.LocalPaletTenang

/**
 * Tab 1 — Beranda (Calm Brief & Dasbor):
 * Memadukan ringkasan tenang ala Claude Duet, kartu triage satu tangan ala
 * Antigravity, Quick-Pins ala Muse AI, dan KPI Strip datar Route-X Calm Console.
 */
@Composable
fun LayarBeranda(
    state: StateAplikasiRouteX,
    onUbahJendela: (String) -> Unit,
    onNavigasiTab: (TabUtama) -> Unit,
    onSegarkan: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current
    val butirTriase = state.hitungButirTriase()
    val ringkasan = state.ringkasan
    val penyediaDisemat = state.daftarPenyedia.filter { it.id in state.preferensi.penyediaDisematkan }
    val anggaranDisemat = state.daftarAnggaran.filter { it.id in state.preferensi.anggaranDisematkan }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // 1. Kartu Calm Brief / Triage "Perlu Perhatian"
        item(key = "brief") {
            if (butirTriase.isEmpty()) {
                PanelTenang(
                    warnaLatar = palet.permukaan1,
                    warnaBatas = palet.sukses.copy(alpha = 0.35f),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(10.dp)
                                .clip(CircleShape)
                                .background(palet.sukses),
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = kamus.semuaTenang,
                                style = MaterialTheme.typography.titleMedium,
                                color = palet.teksUtama,
                            )
                            Text(
                                text = kamus.semuaTenangSub,
                                style = MaterialTheme.typography.bodyMedium,
                                color = palet.teksRedup,
                            )
                        }
                        IconButton(onClick = onSegarkan) {
                            Icon(Icons.Rounded.Refresh, contentDescription = kamus.muatUlang, tint = palet.teksSekunder)
                        }
                    }
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "${kamus.perluPerhatian} (${butirTriase.size})",
                            style = MaterialTheme.typography.titleMedium,
                            color = palet.peringatan,
                        )
                        IconButton(onClick = onSegarkan, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Rounded.Refresh, contentDescription = kamus.muatUlang, tint = palet.teksSekunder)
                        }
                    }
                    butirTriase.forEach { item ->
                        KartuItemTriase(item = item, onClick = { onNavigasiTab(item.tabTujuan) })
                    }
                }
            }
        }

        // 2. Pemilih rentang waktu (1j, 24j, 7h, 30h)
        item(key = "window_chips") {
            val opsi = listOf(
                "1h" to if (kamus.bahasa.name == "ID") "1j" else "1h",
                "24h" to if (kamus.bahasa.name == "ID") "24j" else "24h",
                "7d" to if (kamus.bahasa.name == "ID") "7h" else "7d",
                "30d" to if (kamus.bahasa.name == "ID") "30h" else "30d",
            )
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(opsi) { (nilai, label) ->
                    ChipPilihanTenang(
                        label = label,
                        terpilih = state.jendelaWaktu == nilai,
                        onClick = { onUbahJendela(nilai) },
                    )
                }
            }
        }

        // 3. Flat KPI Strip 2x2 bergaya Calm Console
        item(key = "kpi_strip") {
            val unpricedCount = ringkasan?.unpricedRequests ?: 0L
            val subBiaya = buildString {
                append("${FormatMetrik.formatAngkaRingkas(ringkasan?.totalTokens ?: 0L)} tok")
                if (unpricedCount > 0L) append(" · $unpricedCount ${kamus.belumAdaHarga.lowercase()}")
            }
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    SelKpiTenang(
                        label = kamus.kpiPermintaan,
                        nilai = FormatMetrik.formatAngkaRingkas(ringkasan?.totalRequests ?: 0L),
                        subteks = "${ringkasan?.activeProviders ?: state.daftarPenyedia.count { it.enabled }} ${kamus.subPenyedia.lowercase()} aktif",
                        modifier = Modifier.weight(1f),
                    )
                    SelKpiTenang(
                        label = kamus.kpiTokenBiaya,
                        nilai = FormatMetrik.formatBiayaUsd(ringkasan?.totalCostUsd),
                        subteks = subBiaya,
                        warnaNilai = palet.aksenTeks,
                        modifier = Modifier.weight(1f),
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    SelKpiTenang(
                        label = kamus.kpiLatensiP95,
                        nilai = FormatMetrik.formatLatensiMs(ringkasan?.p95LatencyMs),
                        subteks = "Avg ${FormatMetrik.formatLatensiMs(ringkasan?.avgLatencyMs)}",
                        modifier = Modifier.weight(1f),
                    )
                    val galatTinggi = (ringkasan?.errorRate ?: 0.0) >= 0.05
                    SelKpiTenang(
                        label = kamus.kpiTingkatGalat,
                        nilai = FormatMetrik.formatPersenGalat(ringkasan?.errorRate),
                        subteks = "${ringkasan?.errorRequests ?: 0L} ${kamus.filterGalat.lowercase()}",
                        warnaNilai = if (galatTinggi) palet.galat else palet.sukses,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }

        // 4. Grafik Trafik Interaktif
        item(key = "traffic_chart") {
            PanelTenang {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(kamus.grafikTrafik, style = MaterialTheme.typography.titleMedium, color = palet.teksUtama)
                    Text(
                        text = state.jendelaWaktu,
                        style = MaterialTheme.typography.labelSmall,
                        color = palet.teksRedup,
                    )
                }
                Spacer(Modifier.height(10.dp))
                GrafikTrafikTenang(titik = state.deretWaktu)
            }
        }

        // 5. Quick-Pins ala Muse AI (Penyedia & Anggaran yang disematkan)
        if (penyediaDisemat.isNotEmpty() || anggaranDisemat.isNotEmpty()) {
            item(key = "pinned_section") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(kamus.disematkan, style = MaterialTheme.typography.titleMedium, color = palet.teksUtama)
                    penyediaDisemat.forEach { p ->
                        val sehat = p.lastHealthStatus.equals("healthy", ignoreCase = true)
                        PanelTenang(onClick = { onNavigasiTab(TabUtama.PENYEDIA) }) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(p.displayName.ifBlank { p.name }, style = MaterialTheme.typography.titleMedium)
                                    Text(
                                        text = "${p.kind} · ${FormatMetrik.formatLatensiMs(p.lastLatencyMs)}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = palet.teksRedup,
                                    )
                                }
                                LencanaStatus(
                                    teks = if (sehat) kamus.sehat else (p.lastHealthStatus ?: kamus.nonaktif),
                                    warnaTeks = if (sehat) palet.sukses else palet.peringatan,
                                    warnaLatar = if (sehat) palet.suksesHalus else palet.peringatanHalus,
                                )
                            }
                        }
                    }
                    anggaranDisemat.forEach { b ->
                        val rasio = b.rasioPemakaian().toFloat().coerceIn(0f, 1f)
                        val kritis = b.rasioPemakaian() >= b.ambangFraksi()
                        PanelTenang(onClick = { onNavigasiTab(TabUtama.KELOLA) }) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(b.name, style = MaterialTheme.typography.titleMedium)
                                Text(
                                    text = "${FormatMetrik.formatBiayaUsd(b.spentUsd)} / ${FormatMetrik.formatBiayaUsd(b.batasEfektifUsd())}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (kritis) palet.peringatan else palet.teksSekunder,
                                )
                            }
                            Spacer(Modifier.height(8.dp))
                            LinearProgressIndicator(
                                progress = { rasio },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(6.dp)
                                    .clip(RoundedCornerShape(999.dp)),
                                color = if (kritis) palet.peringatan else palet.aksenTeks,
                                trackColor = palet.permukaan2,
                            )
                        }
                    }
                }
            }
        }

        // 6. Distribusi Trafik per Penyedia
        if (state.pecahanPenyedia.isNotEmpty()) {
            item(key = "breakdown") {
                PanelTenang {
                    Text(kamus.pecahanPenyedia, style = MaterialTheme.typography.titleMedium, color = palet.teksUtama)
                    Spacer(Modifier.height(10.dp))
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        state.pecahanPenyedia.take(5).forEach { item ->
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text(
                                        text = item.name.ifBlank { item.id },
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = palet.teksUtama,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Text(
                                        text = "${FormatMetrik.formatAngkaRingkas(item.requests)} · ${FormatMetrik.formatBiayaUsd(item.costUsd)} (${String.format("%.1f%%", item.percentage)})",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = palet.teksSekunder,
                                    )
                                }
                                LinearProgressIndicator(
                                    progress = { (item.percentage / 100.0).toFloat().coerceIn(0f, 1f) },
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(5.dp)
                                        .clip(RoundedCornerShape(999.dp)),
                                    color = palet.aksen,
                                    trackColor = palet.permukaan2,
                                )
                            }
                        }
                    }
                }
            }
        }

        item { Spacer(Modifier.height(16.dp)) }
    }
}

@Composable
private fun KartuItemTriase(
    item: ItemTriase,
    onClick: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kritis = item.tingkat == "kritis"
    val warna = if (kritis) palet.galat else palet.peringatan
    val latar = if (kritis) palet.galatHalus else palet.peringatanHalus

    PanelTenang(
        warnaLatar = latar,
        warnaBatas = warna.copy(alpha = 0.45f),
        onClick = onClick,
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(
                imageVector = if (kritis) Icons.Rounded.ErrorOutline else Icons.Rounded.WarningAmber,
                contentDescription = null,
                tint = warna,
                modifier = Modifier.size(20.dp),
            )
            Column(modifier = Modifier.weight(1f)) {
                Text(item.judul, style = MaterialTheme.typography.titleMedium, color = palet.teksUtama)
                Text(
                    text = item.detail,
                    style = MaterialTheme.typography.bodyMedium,
                    color = palet.teksSekunder,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = warna)
        }
    }
}
