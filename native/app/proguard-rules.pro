# kotlinx.serialization
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**
-keepclassmembers class kotlinx.serialization.json.** { *** Companion; }
-keepclasseswithmembers class kotlinx.serialization.json.** { kotlinx.serialization.KSerializer serializer(...); }
-keep,includedescriptorclasses class com.walkerflix.app.**$$serializer { *; }
-keepclassmembers class com.walkerflix.app.** { *** Companion; }
-keepclasseswithmembers class com.walkerflix.app.** { kotlinx.serialization.KSerializer serializer(...); }
# FFmpeg decoder is loaded by reflection from DefaultRenderersFactory
-keep class androidx.media3.decoder.ffmpeg.** { *; }
-dontwarn org.slf4j.**
# Named only in the manifest, for Google's cast library
-keep class com.walkerflix.app.data.CastSetup { *; }
