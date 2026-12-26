package id.routex.mobile.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import id.routex.mobile.data.model.FormatMetrik
import id.routex.mobile.data.model.PemutusSirkuitDto
import id.routex.mobile.data.model.PenyediaDto
import id.routex.mobile.ui.components.*
import id.routex.mobile.ui.i18n.LocalKamus
import id.routex.mobile.ui.state.StateAplikasiRouteX
import id.routex.mobile.ui.theme.LocalPaletTenang

private enum class SubTabPenyedia {
    PENYEDIA,
    PEMUTUS,
    SISTEM,
}

/**
 * Tab 3 — Penyedia, Pemutus Sirkuit, & Kesehatan Sistem:
 * Dirancang untuk kontrol cepat satu tangan lewat modal bottom sheet dan
 * gerbang persetujuan untuk aksi reset pemutus sirkuit / bersihkan cache.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LayarPenyedia(
    state: StateAplikasiRouteX,
    onTogglePenyedia: (PenyediaDto, Boolean) -> Unit,
    onProbePenyedia: (PenyediaDto) -> Unit,
    onSinkronModel: (PenyediaDto) -> Unit,
    onTogglePinPenyedia: (String) -> Unit,
    onResetPemutus: (PemutusSirkuitDto) -> Unit,
    onBersihkanCache: () -> Unit,
    onMintaAksiSensitif: (judul: String, pesan: String, label: String, aksi: () -> Unit) -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current
    var subTab by remember { mutableStateOf(SubTabPenyedia.PENYEDIA) }
    var penyediaSheet by remember { mutableStateOf<PenyediaDto?>(null) }

    val jumlahTerbuka = state.daftarPemutus.count { it.state.equals("open", ignoreCase = true) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        // Pemilih segmen cepat satu tangan
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            ChipPilihanTenang(
                label = "${kamus.subPenyedia} (${state.daftarPenyedia.size})",
                terpilih = subTab == SubTabPenyedia.PENYEDIA,
                onClick = { subTab = SubTabPenyedia.PENYEDIA },
                modifier = Modifier.weight(1f),
            )
            ChipPilihanTenang(
                label = if (jumlahTerbuka > 0) "${kamus.subPemutus} ($jumlahTerbuka!)" else kamus.subPemutus,
                terpilih = subTab == SubTabPenyedia.PEMUTUS,
                onClick = { subTab = SubTabPenyedia.PEMUTUS },
                modifier = Modifier.weight(1f),
            )
            ChipPilihanTenang(
                label = kamus.subSistem,
                terpilih = subTab == SubTabPenyedia.SISTEM,
                onClick = { subTab = SubTabPenyedia.SISTEM },
                modifier = Modifier.weight(1f),
            )
        }

        when (subTab) {
            SubTabPenyedia.PENYEDIA -> {
                if (state.daftarPenyedia.isEmpty()) {
                    StatusKosongTenang(
                        judul = "Belum ada penyedia terdaftar",
                        deskripsi = "Tambahkan penyedia upstream melalui konsol web Route-X agar tampil di sini.",
                        ikon = Icons.Rounded.CloudOff,
                    )
                } else {
                    LazyColumn(
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        contentPadding = PaddingValues(bottom = 20.dp),
                    ) {
                        items(state.daftarPenyedia, key = { it.id }) { p ->
                            val disemat = p.id in state.preferensi.penyediaDisematkan
                            KartuPenyedia(
                                penyedia = p,
                                disematkan = disemat,
                                onClick = { penyediaSheet = p },
                                onToggle = { aktif -> onTogglePenyedia(p, aktif) },
                            )
                        }
                    }
                }
            }

            SubTabPenyedia.PEMUTUS -> {
                if (state.daftarPemutus.isEmpty()) {
                    StatusKosongTenang(
                        judul = kamus.semuaPemutusTertutup,
                        deskripsi = "Tidak ada pemutus sirkuit yang sedang terbuka atau setengah terbuka.",
                        ikon = Icons.Rounded.Verified,
                        warnaIkon = palet.sukses,
                    )
                } else {
                    LazyColumn(
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        contentPadding = PaddingValues(bottom = 20.dp),
                    ) {
                        items(state.daftarPemutus, key = { "${it.providerId}:${it.model}" }) { cb ->
                            KartuPemutusSirkuit(
                                breaker = cb,
                                onResetClick = {
                                    onMintaAksiSensitif(
                                        kamus.resetPemutus,
                                        "Reset pemutus sirkuit untuk model ${cb.model} kembali ke status Closed?",
                                        kamus.resetPemutus,
                                    ) { onResetPemutus(cb) }
                                },
                            )
                        }
                    }
                }
            }

            SubTabPenyedia.SISTEM -> {
                KontenKesehatanSistem(
                    state = state,
                    onBersihkanCacheClick = {
                        onMintaAksiSensitif(
                            kamus.bersihCache,
                            "Seluruh entri cache respons di Redis akan dihapus dan permintaan berikutnya akan memukul upstream.",
                            kamus.bersihCache,
                            onBersihkanCache,
                        )
                    },
                )
            }
        }
    }

    // Bottom sheet aksi cepat satu tangan untuk penyedia (gaya Antigravity + Muse AI)
    val pAktif = penyediaSheet
    if (pAktif != null) {
        val disemat = pAktif.id in state.preferensi.penyediaDisematkan
        ModalBottomSheet(
            onDismissRequest = { penyediaSheet = null },
            containerColor = palet.permukaan,
            contentColor = palet.teksUtama,
            dragHandle = { BottomSheetDefaults.DragHandle(color = palet.batasAktif) },
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 26.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(pAktif.displayName.ifBlank { pAktif.name }, style = MaterialTheme.typography.titleLarge)
                Text(
                    text = "${pAktif.kind} · ${pAktif.baseUrl}",
                    style = MaterialTheme.typography.labelSmall,
                    color = palet.teksRedup,
                )
                HorizontalDivider(color = palet.batasHalus)

                BarisAksiSheet(
                    ikon = Icons.Rounded.NetworkPing,
                    judul = kamus.ujiProbe,
                    subjudul = "Uji konektivitas & ukur latensi upstream sekarang",
                    onClick = {
                        penyediaSheet = null
                        onProbePenyedia(pAktif)
                    },
                )
                BarisAksiSheet(
                    ikon = Icons.Rounded.Sync,
                    judul = kamus.sinkronModel,
                    subjudul = "Ambil daftar model terbaru dari endpoint upstream",
                    onClick = {
                        penyediaSheet = null
                        onSinkronModel(pAktif)
                    },
                )
                BarisAksiSheet(
                    ikon = if (disemat) Icons.Rounded.PushPin else Icons.Rounded.OutlinedFlag,
                    judul = if (disemat) kamus.lepasSematan else kamus.sematkanBeranda,
                    subjudul = "Tampilkan status penyedia ini di beranda Calm Brief",
                    onClick = {
                        penyediaSheet = null
                        onTogglePinPenyedia(pAktif.id)
                    },
                )
            }
        }
    }
}

@Composable
private fun KartuPenyedia(
    penyedia: PenyediaDto,
    disematkan: Boolean,
    onClick: () -> Unit,
    onToggle: (Boolean) -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current
    val status = penyedia.lastHealthStatus?.lowercase().orEmpty()
    val (warnaStatus, latarStatus, teksStatus) = when {
        !penyedia.enabled -> Triple(palet.teksRedup, palet.permukaan2, kamus.nonaktif)
        status == "healthy" -> Triple(palet.sukses, palet.suksesHalus, kamus.sehat)
        status == "unhealthy" -> Triple(palet.galat, palet.galatHalus, kamus.mati)
        else -> Triple(palet.peringatan, palet.peringatanHalus, status.ifBlank { "Siaga" })
    }

    PanelTenang(onClick = onClick) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = penyedia.displayName.ifBlank { penyedia.name },
                        style = MaterialTheme.typography.titleMedium,
                        color = palet.teksUtama,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (disematkan) {
                        Icon(
                            imageVector = Icons.Rounded.PushPin,
                            contentDescription = null,
                            tint = palet.aksenTeks,
                            modifier = Modifier.size(14.dp),
                        )
                    }
                }
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    LencanaStatus(teks = teksStatus, warnaTeks = warnaStatus, warnaLatar = latarStatus)
                    Text(
                        text = "${penyedia.kind} · P${penyedia.priority} · W${penyedia.weight}",
                        style = MaterialTheme.typography.labelSmall,
                        color = palet.teksRedup,
                    )
                }
            }
            Switch(
                checked = penyedia.enabled,
                onCheckedChange = onToggle,
            )
        }

        Spacer(Modifier.height(8.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = penyedia.baseUrl,
                style = MaterialTheme.typography.labelSmall,
                color = palet.teksRedup,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(8.dp))
            // Menghormati B-1841: null = "—", 0 = "0 ms"
            Text(
                text = FormatMetrik.formatLatensiMs(penyedia.lastLatencyMs),
                style = MaterialTheme.typography.labelSmall,
                color = palet.aksenTeks,
            )
        }
    }
}

@Composable
private fun KartuPemutusSirkuit(
    breaker: PemutusSirkuitDto,
    onResetClick: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current
    val terbuka = breaker.state.equals("open", ignoreCase = true)
    val setengah = breaker.state.equals("half_open", ignoreCase = true)
    val warna = when {
        terbuka -> palet.galat
        setengah -> palet.peringatan
        else -> palet.sukses
    }
    val latar = when {
        terbuka -> palet.galatHalus
        setengah -> palet.peringatanHalus
        else -> palet.suksesHalus
    }
    val label = when {
        terbuka -> kamus.terbuka
        setengah -> kamus.setengahTerbuka
        else -> kamus.tertutup
    }

    PanelTenang(warnaBatas = if (terbuka) palet.galat.copy(alpha = 0.5f) else palet.batas) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(breaker.model, style = MaterialTheme.typography.titleMedium, color = palet.teksUtama)
                Text(
                    text = "Provider: ${breaker.providerId} · Gagal: ${breaker.failureCount}",
                    style = MaterialTheme.typography.labelSmall,
                    color = palet.teksRedup,
                )
            }
            LencanaStatus(teks = label, warnaTeks = warna, warnaLatar = latar)
        }
        if (terbuka || setengah) {
            Spacer(Modifier.height(10.dp))
            OutlinedButton(
                onClick = onResetClick,
                shape = RoundedCornerShape(9.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Icon(Icons.Rounded.RestartAlt, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(kamus.resetPemutus)
            }
        }
    }
}

@Composable
private fun KontenKesehatanSistem(
    state: StateAplikasiRouteX,
    onBersihkanCacheClick: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current
    val ready = state.statusReadyz
    val sys = state.ikhtisarSistem
    val cache = state.statistikCache

    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 20.dp),
    ) {
        item(key = "readyz") {
            PanelTenang {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Readiness (/readyz)", style = MaterialTheme.typography.titleMedium)
                    val ok = ready?.status == "ok"
                    LencanaStatus(
                        teks = ready?.status?.uppercase() ?: "—",
                        warnaTeks = if (ok) palet.sukses else palet.peringatan,
                        warnaLatar = if (ok) palet.suksesHalus else palet.peringatanHalus,
                    )
                }
                if (ready != null && ready.checks.isNotEmpty()) {
                    Spacer(Modifier.height(10.dp))
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        ready.checks.forEach { (nama, st) ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(nama, style = MaterialTheme.typography.bodyMedium, color = palet.teksSekunder)
                                Text(
                                    text = st,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (st == "ok") palet.sukses else palet.galat,
                                )
                            }
                        }
                    }
                }
            }
        }

        if (sys != null) {
            item(key = "sys_overview") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SelKpiTenang(
                            label = "Uptime",
                            nilai = FormatMetrik.formatUptime(sys.uptimeSeconds, kamus.bahasa),
                            subteks = "${sys.goVersion} · ${sys.osArch}",
                            modifier = Modifier.weight(1f),
                        )
                        SelKpiTenang(
                            label = "In-Flight",
                            nilai = sys.inFlightRequests.toString(),
                            subteks = "${sys.numGoroutine} goroutines",
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SelKpiTenang(
                            label = "Memori Proses",
                            nilai = FormatMetrik.formatByte(sys.processRssBytes),
                            subteks = "Heap ${FormatMetrik.formatByte(sys.goHeapBytes)}",
                            modifier = Modifier.weight(1f),
                        )
                        SelKpiTenang(
                            label = "CPU Gateway",
                            nilai = String.format("%.1f%%", sys.proxyCpuPct),
                            subteks = "Host ${String.format("%.1f%%", sys.hostCpuPct)}",
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
        }

        if (cache != null) {
            item(key = "cache_stats") {
                PanelTenang {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Response Cache (Redis)", style = MaterialTheme.typography.titleMedium)
                        LencanaStatus(
                            teks = if (cache.enabled) kamus.aktif else kamus.nonaktif,
                            warnaTeks = if (cache.enabled) palet.sukses else palet.teksRedup,
                            warnaLatar = if (cache.enabled) palet.suksesHalus else palet.permukaan2,
                        )
                    }
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = "Entri: ${cache.totalEntries} · Hits: ${cache.hits} · Misses: ${cache.misses} · TTL: ${cache.ttlSeconds}s",
                        style = MaterialTheme.typography.labelSmall,
                        color = palet.teksSekunder,
                    )
                    Spacer(Modifier.height(10.dp))
                    OutlinedButton(
                        onClick = onBersihkanCacheClick,
                        shape = RoundedCornerShape(9.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Icon(Icons.Rounded.CleaningServices, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(kamus.bersihCache)
                    }
                }
            }
        }
    }
}

@Composable
private fun BarisAksiSheet(
    ikon: androidx.compose.ui.graphics.vector.ImageVector,
    judul: String,
    subjudul: String,
    onClick: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    PanelTenang(warnaLatar = palet.permukaan1, onClick = onClick) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(ikon, contentDescription = null, tint = palet.aksenTeks)
            Column(modifier = Modifier.weight(1f)) {
                Text(judul, style = MaterialTheme.typography.titleMedium, color = palet.teksUtama)
                Text(subjudul, style = MaterialTheme.typography.bodyMedium, color = palet.teksRedup)
            }
            Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = palet.teksRedup)
        }
    }
}
