package com.local.hazardmanagement

import android.app.Application
import com.amap.api.maps.MapsInitializer

class HazardApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        MapsInitializer.updatePrivacyShow(this, true, false)
        MapsInitializer.updatePrivacyAgree(this, false)
    }
}
