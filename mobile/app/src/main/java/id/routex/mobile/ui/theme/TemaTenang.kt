package id.routex.mobile.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.routex.mobile.data.model.ModeTema

/**
 * Token warna kanonis Calm Console yang diselaraskan persis dengan
 * `web/tailwind.config.js` Route-X dan memenuhi target kontras WCAG 2.1 AA.
 */
@Immutable
data class PaletTenang(
    val latarDasar: Color,
    val latarNavigasi: Color,
    val permukaan: Color,
    val permukaan1: Color,
    val permukaan2: Color,
    val permukaan3: Color,
    val batas: Color,
    val batasHalus: Color,
    val batasAktif: Color,
    val teksUtama: Color,
    val teksSekunder: Color,
    val teksRedup: Color,
    val aksen: Color,
    val aksenTeks: Color,
    val aksenHalus: Color,
    val sukses: Color,
    val suksesHalus: Color,
    val galat: Color,
    val galatHalus: Color,
    val peringatan: Color,
    val peringatanHalus: Color,
    val info: Color,
    val gelap: Boolean,
)

val PaletCalmGelap = PaletTenang(
    latarDasar = Color(0xFF181818),
    latarNavigasi = Color(0xFF161616),
    permukaan = Color(0xFF1C1C1C),
    permukaan1 = Color(0xFF1F1F1F),
    permukaan2 = Color(0xFF2A2A2A),
    permukaan3 = Color(0xFF323232),
    batas = Color(0xFF2A2A2A),
    batasHalus = Color(0xFF232323),
    batasAktif = Color(0xFF3A3A3A),
    teksUtama = Color(0xFFECECEC),
    teksSekunder = Color(0xFFB9B9B9),
    teksRedup = Color(0xFF969696),
    aksen = Color(0xFF0070E0),
    aksenTeks = Color(0xFF5BACE6),
    aksenHalus = Color(0x1F0070E0),
    sukses = Color(0xFF3ECF8E),
    suksesHalus = Color(0x1F3ECF8E),
    galat = Color(0xFFF26D6D),
    galatHalus = Color(0x26F26D6D),
    peringatan = Color(0xFFF5B84C),
    peringatanHalus = Color(0x26F5B84C),
    info = Color(0xFF5BACE6),
    gelap = true,
)

val PaletCalmTerang = PaletTenang(
    latarDasar = Color(0xFFF6F6F5),
    latarNavigasi = Color(0xFFEEEEEC),
    permukaan = Color(0xFFFFFFFF),
    permukaan1 = Color(0xFFFDFDFC),
    permukaan2 = Color(0xFFE7E7E4),
    permukaan3 = Color(0xFFDADAD6),
    batas = Color(0xFFDFDFDC),
    batasHalus = Color(0xFFEBEBE8),
    batasAktif = Color(0xFFC7C7C2),
    teksUtama = Color(0xFF181818),
    teksSekunder = Color(0xFF474747),
    teksRedup = Color(0xFF666666),
    aksen = Color(0xFF0064C8),
    aksenTeks = Color(0xFF005BB8),
    aksenHalus = Color(0x180070E0),
    sukses = Color(0xFF158A5B),
    suksesHalus = Color(0x1A158A5B),
    galat = Color(0xFFC93B3B),
    galatHalus = Color(0x1AC93B3B),
    peringatan = Color(0xFFB5720A),
    peringatanHalus = Color(0x1AB5720A),
    info = Color(0xFF0064C8),
    gelap = false,
)

val LocalPaletTenang = staticCompositionLocalOf { PaletCalmGelap }

val FontMonoTenang: FontFamily = FontFamily.Monospace

private val TipografiTenang = Typography(
    headlineSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 21.sp,
        lineHeight = 28.sp,
        letterSpacing = (-0.2).sp,
    ),
    titleLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 18.sp,
        lineHeight = 24.sp,
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 15.sp,
        lineHeight = 20.sp,
    ),
    bodyLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
        lineHeight = 20.sp,
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 13.sp,
        lineHeight = 18.sp,
    ),
    labelLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 13.sp,
        lineHeight = 18.sp,
    ),
    labelMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 11.sp,
        lineHeight = 15.sp,
        letterSpacing = 0.2.sp,
    ),
    labelSmall = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontWeight = FontWeight.Medium,
        fontSize = 11.sp,
        lineHeight = 14.sp,
    ),
)

private val BentukTenang = Shapes(
    small = RoundedCornerShape(9.dp),
    medium = RoundedCornerShape(12.dp),
    large = RoundedCornerShape(16.dp),
)

@Composable
fun TemaRouteX(
    modeTema: ModeTema = ModeTema.GELAP,
    content: @Composable () -> Unit,
) {
    val gunakanGelap = when (modeTema) {
        ModeTema.GELAP -> true
        ModeTema.TERANG -> false
        ModeTema.SISTEM -> isSystemInDarkTheme()
    }
    val palet = if (gunakanGelap) PaletCalmGelap else PaletCalmTerang

    val skemaWarna = if (gunakanGelap) {
        darkColorScheme(
            primary = palet.aksen,
            onPrimary = Color.White,
            secondary = palet.aksenTeks,
            background = palet.latarDasar,
            onBackground = palet.teksUtama,
            surface = palet.permukaan,
            onSurface = palet.teksUtama,
            surfaceVariant = palet.permukaan1,
            onSurfaceVariant = palet.teksSekunder,
            outline = palet.batas,
            outlineVariant = palet.batasHalus,
            error = palet.galat,
            onError = Color(0xFF181818),
        )
    } else {
        lightColorScheme(
            primary = palet.aksen,
            onPrimary = Color.White,
            secondary = palet.aksenTeks,
            background = palet.latarDasar,
            onBackground = palet.teksUtama,
            surface = palet.permukaan,
            onSurface = palet.teksUtama,
            surfaceVariant = palet.permukaan1,
            onSurfaceVariant = palet.teksSekunder,
            outline = palet.batas,
            outlineVariant = palet.batasHalus,
            error = palet.galat,
            onError = Color.White,
        )
    }

    CompositionLocalProvider(LocalPaletTenang provides palet) {
        MaterialTheme(
            colorScheme = skemaWarna,
            typography = TipografiTenang,
            shapes = BentukTenang,
            content = content,
        )
    }
}
