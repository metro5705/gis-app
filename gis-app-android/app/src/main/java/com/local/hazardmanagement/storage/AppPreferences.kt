package com.local.hazardmanagement.storage

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.local.hazardmanagement.core.ServerConfiguration
import com.local.hazardmanagement.core.ServerScheme
import kotlinx.coroutines.flow.first
import java.util.UUID

private val Context.dataStore by preferencesDataStore(name = "hazard_preferences")

class AppPreferences(private val context: Context) {
    private object Keys {
        val scheme = stringPreferencesKey("server_scheme")
        val host = stringPreferencesKey("server_host")
        val port = intPreferencesKey("server_port")
        val token = stringPreferencesKey("auth_token")
        val deviceID = stringPreferencesKey("mobile_device_id")
        val privacyAccepted = booleanPreferencesKey("privacy_policy_accepted_v1")
    }

    suspend fun loadServerConfiguration(): ServerConfiguration {
        val prefs = context.dataStore.data.first()
        val scheme = when (prefs[Keys.scheme]) {
            "https" -> ServerScheme.Https
            "http" -> ServerScheme.Http
            else -> return ServerConfiguration.Default
        }
        val host = prefs[Keys.host] ?: return ServerConfiguration.Default
        val port = prefs[Keys.port] ?: return ServerConfiguration.Default
        val stored = ServerConfiguration.create(scheme, host, port) ?: return ServerConfiguration.Default
        val configuration = ServerConfiguration.migrateBundledDefault(stored)
        if (configuration != stored) saveServerConfiguration(configuration)
        return configuration
    }

    suspend fun saveServerConfiguration(config: ServerConfiguration) {
        context.dataStore.edit {
            it[Keys.scheme] = config.scheme.raw
            it[Keys.host] = config.host
            it[Keys.port] = config.port
        }
    }

    suspend fun loadToken(): String? = context.dataStore.data.first()[Keys.token]
    suspend fun saveToken(token: String?) {
        context.dataStore.edit {
            if (token.isNullOrBlank()) it.remove(Keys.token) else it[Keys.token] = token
        }
    }

    suspend fun deviceID(): String {
        val existing = context.dataStore.data.first()[Keys.deviceID]
        if (!existing.isNullOrBlank()) return existing
        val generated = UUID.randomUUID().toString()
        context.dataStore.edit { it[Keys.deviceID] = generated }
        return generated
    }

    suspend fun acceptPrivacyPolicy() {
        context.dataStore.edit { it[Keys.privacyAccepted] = true }
    }
}
