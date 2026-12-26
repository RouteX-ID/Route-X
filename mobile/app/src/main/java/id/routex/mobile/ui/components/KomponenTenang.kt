package id.routex.mobile.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.routex.mobile.data.model.FormatMetrik
import id.routex.mobile.data.model.KejadianPermintaanDto
import id.routex.mobile.data.model.ProfilServer
import id.routex.mobile.data.model.TitikDeretWaktuDto
import id.routex.mobile.ui.i18n.LocalKamus
import id.routex.mobile.ui.theme.FontMonoTenang
import id.routex.mobile.ui.theme.LocalPaletTenang

/**
 * Panel dasar bergaya Calm Console: permukaan lembut, bingkai 1dp halus,
 * radius 12dp tanpa bayangan berlebih.
 */
@Composable
fun PanelTenang(
    modifier: Modifier = Modifier,
    padding: PaddingValues = PaddingValues(14.dp),
    warnaLatar: Color = LocalPaletTenang.current.permukaan,
    warnaBatas: Color = LocalPaletTenang.current.batas,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val bentuk = RoundedCornerShape(12.dp)
    Surface(
        modifier = modifier
            .clip(bentuk)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier),
        shape = bentuk,
        color = warnaLatar,
        border = BorderStroke(1.dp, warnaBatas),
        tonalElevation = 0.dp,
    ) {
        Column(modifier = Modifier.padding(padding), content = content)
    }
}

/**
 * Lencana pil status semantik (Sehat / Peringatan / Galat / Netral).
 */
@Composable
fun LencanaStatus(
    teks: String,
    warnaTeks: Color,
    warnaLatar: Color,
    modifier: Modifier = Modifier,
    tampilkanTitik: Boolean = true,
) {
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(999.dp))
            .background(warnaLatar)
            .padding(horizontal = 9.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        if (tampilkanTitik) {
            Box(
                modifier = Modifier
                    .size(6.dp)
                    .clip(CircleShape)
                    .background(warnaTeks),
            )
        }
        Text(
            text = teks,
            color = warnaTeks,
            style = MaterialTheme.typography.labelMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/**
 * Sel KPI datar bergaya Calm Console dengan angka monospace tegas.
 */
@Composable
fun SelKpiTenang(
    label: String,
    nilai: String,
    subteks: String? = null,
    warnaNilai: Color = LocalPaletTenang.current.teksUtama,
    modifier: Modifier = Modifier,
) {
    val palet = LocalPaletTenang.current
    PanelTenang(
        modifier = modifier,
        padding = PaddingValues(horizontal = 13.dp, vertical = 11.dp),
        warnaLatar = palet.permukaan1,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = palet.teksRedup,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Spacer(Modifier.height(4.dp))
        Text(
            text = nilai,
            fontFamily = FontMonoTenang,
            fontWeight = FontWeight.SemiBold,
            fontSize = 18.sp,
            color = warnaNilai,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (!subteks.isNullOrBlank()) {
            Spacer(Modifier.height(2.dp))
            Text(
                text = subteks,
                style = MaterialTheme.typography.labelMedium,
                color = palet.teksSekunder,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/**
 * Chip pilih rentang / filter satu tangan bergaya Antigravity.
 */
@Composable
fun ChipPilihanTenang(
    label: String,
    terpilih: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val palet = LocalPaletTenang.current
    val latar by animateColorAsState(
        targetValue = if (terpilih) palet.aksenHalus else palet.permukaan,
        label = "chip_latar",
    )
    val batas by animateColorAsState(
        targetValue = if (terpilih) palet.aksen else palet.batas,
        label = "chip_batas",
    )
    val warnaTeks by animateColorAsState(
        targetValue = if (terpilih) palet.aksenTeks else palet.teksSekunder,
        label = "chip_teks",
    )
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(999.dp))
            .background(latar)
            .border(1.dp, batas, RoundedCornerShape(999.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 7.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = warnaTeks,
            maxLines = 1,
        )
    }
}

/**
 * Grafik deret waktu trafik & galat berbasis Canvas native 60/120fps dengan
 * interaksi ketuk untuk melihat rincian titik tertentu.
 */
@Composable
fun GrafikTrafikTenang(
    titik: List<TitikDeretWaktuDto>,
    modifier: Modifier = Modifier,
    tinggi: Dp = 156.dp,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current
    var indeksTerpilih by remember(titik) { mutableStateOf<Int?>(null) }

    if (titik.isEmpty()) {
        Box(
            modifier = modifier
                .fillMaxWidth()
                .height(tinggi),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = kamus.tanpaTrafik,
                style = MaterialTheme.typography.bodyMedium,
                color = palet.teksRedup,
            )
        }
        return
    }

    val maksPermintaan = (titik.maxOfOrNull { it.requests } ?: 1L).coerceAtLeast(1L)

    Column(modifier = modifier.fillMaxWidth()) {
        // Tooltip ringkas titik yang disentuh (gaya Claude Duet tenang)
        val sorot = indeksTerpilih?.let { titik.getOrNull(it) } ?: titik.last()
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = FormatMetrik.formatWaktuRingkas(sorot.timestamp, kamus.bahasa),
                style = MaterialTheme.typography.labelSmall,
                color = palet.teksRedup,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "${FormatMetrik.formatAngkaRingkas(sorot.requests)} req",
                    style = MaterialTheme.typography.labelSmall,
                    color = palet.aksenTeks,
                )
                if (sorot.errors > 0) {
                    Text(
                        text = "${sorot.errors} err",
                        style = MaterialTheme.typography.labelSmall,
                        color = palet.galat,
                    )
                }
                Text(
                    text = FormatMetrik.formatLatensiMs(sorot.p95LatencyMs),
                    style = MaterialTheme.typography.labelSmall,
                    color = palet.teksSekunder,
                )
            }
        }

        Spacer(Modifier.height(10.dp))

        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(tinggi)
                .pointerInput(titik) {
                    detectTapGestures { offset ->
                        if (titik.size > 1) {
                            val rasio = (offset.x / size.width).coerceIn(0f, 1f)
                            indeksTerpilih = (rasio * (titik.size - 1)).toInt()
                        }
                    }
                },
        ) {
            val w = size.width
            val h = size.height
            val paddingAtas = 8.dp.toPx()
            val paddingBawah = 6.dp.toPx()
            val tinggiGrafik = (h - paddingAtas - paddingBawah).coerceAtLeast(1f)

            // Garis grid horizontal lembut
            for (i in 0..3) {
                val y = paddingAtas + (tinggiGrafik / 3f) * i
                drawLine(
                    color = palet.batasHalus,
                    start = Offset(0f, y),
                    end = Offset(w, y),
                    strokeWidth = 1.dp.toPx(),
                )
            }

            val langkahX = if (titik.size > 1) w / (titik.size - 1) else w
            val koordinat = titik.mapIndexed { idx, p ->
                val x = if (titik.size > 1) idx * langkahX else w / 2f
                val fraksi = p.requests.toFloat() / maksPermintaan.toFloat()
                val y = paddingAtas + tinggiGrafik * (1f - fraksi)
                Offset(x, y)
            }

            // Area gradasi di bawah kurva
            val pathArea = Path().apply {
                moveTo(koordinat.first().x, paddingAtas + tinggiGrafik)
                lineTo(koordinat.first().x, koordinat.first().y)
                for (i in 1 until koordinat.size) {
                    val prev = koordinat[i - 1]
                    val curr = koordinat[i]
                    val midX = (prev.x + curr.x) / 2f
                    cubicTo(midX, prev.y, midX, curr.y, curr.x, curr.y)
                }
                lineTo(koordinat.last().x, paddingAtas + tinggiGrafik)
                close()
            }
            drawPath(
                path = pathArea,
                brush = Brush.verticalGradient(
                    colors = listOf(palet.aksen.copy(alpha = 0.28f), Color.Transparent),
                    startY = paddingAtas,
                    endY = paddingAtas + tinggiGrafik,
                ),
            )

            // Garis kurva utama
            val pathGaris = Path().apply {
                moveTo(koordinat.first().x, koordinat.first().y)
                for (i in 1 until koordinat.size) {
                    val prev = koordinat[i - 1]
                    val curr = koordinat[i]
                    val midX = (prev.x + curr.x) / 2f
                    cubicTo(midX, prev.y, midX, curr.y, curr.x, curr.y)
                }
            }
            drawPath(
                path = pathGaris,
                color = palet.aksenTeks,
                style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round),
            )

            // Batang tipis penanda galat bila ada
            val lebarBar = (langkahX * 0.28f).coerceIn(2.dp.toPx(), 6.dp.toPx())
            titik.forEachIndexed { idx, p ->
                if (p.errors > 0) {
                    val fraksiErr = (p.errors.toFloat() / maksPermintaan.toFloat()).coerceIn(0.06f, 1f)
                    val tinggiErr = tinggiGrafik * fraksiErr
                    drawRoundRect(
                        color = palet.galat.copy(alpha = 0.85f),
                        topLeft = Offset(koordinat[idx].x - lebarBar / 2f, paddingAtas + tinggiGrafik - tinggiErr),
                        size = Size(lebarBar, tinggiErr),
                        cornerRadius = CornerRadius(2.dp.toPx()),
                    )
                }
            }

            // Titik sorot aktif
            val idxAktif = indeksTerpilih ?: (titik.size - 1)
            koordinat.getOrNull(idxAktif)?.let { pt ->
                drawLine(
                    color = palet.aksenTeks.copy(alpha = 0.35f),
                    start = Offset(pt.x, paddingAtas),
                    end = Offset(pt.x, paddingAtas + tinggiGrafik),
                    strokeWidth = 1.dp.toPx(),
                )
                drawCircle(color = palet.latarDasar, radius = 5.dp.toPx(), center = pt)
                drawCircle(color = palet.aksenTeks, radius = 3.5.dp.toPx(), center = pt)
            }
        }
    }
}

/**
 * Air terjun latensi (Latency Waterfall) native untuk Request Inspector:
 * memvisualisasikan TTFT, durasi total, dan setiap segmen kejadian upstream.
 */
@Composable
fun GrafikWaterfallTenang(
    durasiTotalMs: Long,
    ttftMs: Long?,
    kejadian: List<KejadianPermintaanDto>,
    modifier: Modifier = Modifier,
) {
    val palet = LocalPaletTenang.current
    val totalAman = durasiTotalMs.coerceAtLeast(1L).toFloat()

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        // Baris 1: Total & TTFT
        BarisWaterfall(
            label = "Total",
            nilaiMs = durasiTotalMs,
            fraksiMulai = 0f,
            fraksiLebar = 1f,
            warna = palet.aksenTeks,
        )
        if (ttftMs != null && ttftMs > 0L) {
            BarisWaterfall(
                label = "TTFT",
                nilaiMs = ttftMs,
                fraksiMulai = 0f,
                fraksiLebar = (ttftMs.toFloat() / totalAman).coerceIn(0.04f, 1f),
                warna = palet.sukses,
            )
        }

        // Baris lanjutan: kejadian ber-latensi
        var akumulasi = 0f
        kejadian.filter { (it.latencyMs ?: 0L) > 0L }.forEach { ev ->
            val lat = ev.latencyMs ?: 0L
            val lebar = (lat.toFloat() / totalAman).coerceIn(0.05f, 1f)
            val mulai = akumulasi.coerceIn(0f, (1f - lebar).coerceAtLeast(0f))
            val warnaBar = when {
                !ev.errorKind.isNullOrBlank() || (ev.statusCode != null && ev.statusCode >= 400) -> palet.galat
                ev.kind.contains("retry", ignoreCase = true) || ev.kind.contains("failover", ignoreCase = true) -> palet.peringatan
                else -> palet.info
            }
            val judul = buildString {
                append(ev.kind)
                if (!ev.providerName.isNullOrBlank()) append(" · ${ev.providerName}")
            }
            BarisWaterfall(
                label = judul,
                nilaiMs = lat,
                fraksiMulai = mulai,
                fraksiLebar = lebar,
                warna = warnaBar,
            )
            akumulasi += lebar
        }
    }
}

@Composable
private fun BarisWaterfall(
    label: String,
    nilaiMs: Long,
    fraksiMulai: Float,
    fraksiLebar: Float,
    warna: Color,
) {
    val palet = LocalPaletTenang.current
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                color = palet.teksSekunder,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Text(
                text = FormatMetrik.formatLatensiMs(nilaiMs),
                style = MaterialTheme.typography.labelSmall,
                color = palet.teksUtama,
            )
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(7.dp)
                .clip(RoundedCornerShape(999.dp))
                .background(palet.permukaan2),
        ) {
            Canvas(modifier = Modifier.fillMaxSize()) {
                val x = size.width * fraksiMulai
                val w = (size.width * fraksiLebar).coerceAtLeast(4.dp.toPx())
                drawRoundRect(
                    color = warna,
                    topLeft = Offset(x, 0f),
                    size = Size(w.coerceAtMost(size.width - x), size.height),
                    cornerRadius = CornerRadius(4.dp.toPx()),
                )
            }
        }
    }
}

/**
 * Dialog gerbang persetujuan eksplisit (gaya Claude Duet & Muse AI) untuk aksi
 * sensitif/destruktif sebelum dieksekusi ke gateway.
 */
@Composable
fun DialogPersetujuanTenang(
    judul: String,
    pesan: String,
    labelKonfirmasi: String,
    berbahaya: Boolean = true,
    onBatal: () -> Unit,
    onKonfirmasi: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current
    AlertDialog(
        onDismissRequest = onBatal,
        containerColor = palet.permukaan,
        titleContentColor = palet.teksUtama,
        textContentColor = palet.teksSekunder,
        shape = RoundedCornerShape(16.dp),
        icon = {
            Icon(
                imageVector = if (berbahaya) Icons.Rounded.WarningAmber else Icons.Rounded.VerifiedUser,
                contentDescription = null,
                tint = if (berbahaya) palet.peringatan else palet.aksenTeks,
            )
        },
        title = { Text(judul, style = MaterialTheme.typography.titleMedium) },
        text = { Text(pesan, style = MaterialTheme.typography.bodyMedium) },
        dismissButton = {
            TextButton(onClick = onBatal) {
                Text(kamus.batal, color = palet.teksSekunder)
            }
        },
        confirmButton = {
            Button(
                onClick = onKonfirmasi,
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (berbahaya) palet.galat else palet.aksen,
                    contentColor = if (berbahaya) Color(0xFF181818) else Color.White,
                ),
                shape = RoundedCornerShape(9.dp),
            ) {
                Text(labelKonfirmasi, fontWeight = FontWeight.SemiBold)
            }
        },
    )
}

/**
 * Keadaan kosong yang tenang dan jujur (tanpa data fiktif / mock).
 */
@Composable
fun StatusKosongTenang(
    judul: String,
    deskripsi: String,
    ikon: androidx.compose.ui.graphics.vector.ImageVector = Icons.Rounded.CheckCircleOutline,
    warnaIkon: Color = LocalPaletTenang.current.teksRedup,
    modifier: Modifier = Modifier,
) {
    val palet = LocalPaletTenang.current
    PanelTenang(
        modifier = modifier.fillMaxWidth(),
        padding = PaddingValues(20.dp),
    ) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Icon(
                imageVector = ikon,
                contentDescription = null,
                tint = warnaIkon,
                modifier = Modifier.size(28.dp),
            )
            Text(
                text = judul,
                style = MaterialTheme.typography.titleMedium,
                color = palet.teksUtama,
            )
            Text(
                text = deskripsi,
                style = MaterialTheme.typography.bodyMedium,
                color = palet.teksRedup,
            )
        }
    }
}

/**
 * Bottom sheet pemilih server multi-instance bergaya Antigravity Devices Switcher.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LembarPindahServer(
    daftarServer: List<ProfilServer>,
    serverAktifId: String?,
    onPilihServer: (ProfilServer) -> Unit,
    onTambahServer: () -> Unit,
    onHapusServer: (ProfilServer) -> Unit,
    onTutup: () -> Unit,
) {
    val palet = LocalPaletTenang.current
    val kamus = LocalKamus.current

    ModalBottomSheet(
        onDismissRequest = onTutup,
        containerColor = palet.permukaan,
        contentColor = palet.teksUtama,
        dragHandle = { BottomSheetDefaults.DragHandle(color = palet.batasAktif) },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(kamus.gantiServer, style = MaterialTheme.typography.titleLarge)
                FilledTonalButton(
                    onClick = {
                        onTutup()
                        onTambahServer()
                    },
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = palet.aksenHalus,
                        contentColor = palet.aksenTeks,
                    ),
                    shape = RoundedCornerShape(9.dp),
                ) {
                    Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(kamus.tambahServer)
                }
            }

            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.heightIn(max = 320.dp),
            ) {
                items(daftarServer, key = { it.id }) { srv ->
                    val aktif = srv.id == serverAktifId
                    PanelTenang(
                        warnaLatar = if (aktif) palet.aksenHalus else palet.permukaan1,
                        warnaBatas = if (aktif) palet.aksen else palet.batas,
                        onClick = {
                            onPilihServer(srv)
                            onTutup()
                        },
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Text(
                                        text = srv.nama,
                                        style = MaterialTheme.typography.titleMedium,
                                        color = palet.teksUtama,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    if (aktif) {
                                        LencanaStatus(
                                            teks = kamus.aktif,
                                            warnaTeks = palet.sukses,
                                            warnaLatar = palet.suksesHalus,
                                        )
                                    }
                                }
                                Spacer(Modifier.height(2.dp))
                                Text(
                                    text = srv.baseUrl,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = palet.teksRedup,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            if (daftarServer.size > 1) {
                                IconButton(onClick = { onHapusServer(srv) }) {
                                    Icon(
                                        imageVector = Icons.Rounded.DeleteOutline,
                                        contentDescription = kamus.hapusServer,
                                        tint = palet.teksRedup,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
