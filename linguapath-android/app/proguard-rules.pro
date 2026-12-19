# kotlinx.serialization: keep generated serializers for course models
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** { *** Companion; }
-keepclasseswithmembers class kotlinx.serialization.json.** { kotlinx.serialization.KSerializer serializer(...); }
-keep,includedescriptorclasses class com.linguapath.app.**$$serializer { *; }
-keepclassmembers class com.linguapath.app.** { *** Companion; }
-keepclasseswithmembers class com.linguapath.app.** { kotlinx.serialization.KSerializer serializer(...); }

# Room
-keep class * extends androidx.room.RoomDatabase
