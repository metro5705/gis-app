-keepattributes Signature,*Annotation*

-keepclassmembers,allowobfuscation class * {
    @com.google.gson.annotations.SerializedName <fields>;
}

# Gson reads these DTOs by reflection. Keep their original field names in
# minified release builds so request and response JSON still matches the API.
-keep class com.local.hazardmanagement.model.** { *; }
-keep class com.local.hazardmanagement.network.LoginRequest { *; }
-keep class com.local.hazardmanagement.network.ChangePasswordRequest { *; }
-keep class com.local.hazardmanagement.network.ErrorEnvelope { *; }

-keep class com.amap.api.** { *; }
-keep class com.autonavi.** { *; }
-keep class com.loc.** { *; }
-dontwarn com.amap.api.**
-dontwarn com.autonavi.**
-dontwarn com.loc.**
