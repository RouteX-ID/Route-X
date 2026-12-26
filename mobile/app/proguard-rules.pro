# Aturan ProGuard / R8 untuk Route-X Mobile
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt

# Pertahankan serializer kotlinx.serialization untuk DTO API Route-X
-keepclassmembers class id.routex.mobile.data.model.** {
    *** Companion;
}
-keepclasseswithmembers class id.routex.mobile.data.model.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class id.routex.mobile.data.model.**$$serializer { *; }

# OkHttp & Tink compile-only annotations
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn com.google.errorprone.annotations.**

