package com.couples.wallpaper

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.net.URLEncoder

private val REPORT_CATEGORIES = listOf(
    "harassment" to "Harassment or threats",
    "impersonation" to "Pretending to be someone else",
    "underage" to "Someone who seems under 13",
    "sexual_content" to "Unwanted sexual content",
    "spam" to "Spam or scams",
    "other" to "Something else",
)

class NativeSettingsActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        SyncHub.init(applicationContext)
        setContent {
            val scope = rememberCoroutineScope()
            var loading by remember { mutableStateOf(true) }
            var saving by remember { mutableStateOf(false) }
            var hasPartner by remember { mutableStateOf(false) }

            // Room settings
            var name by remember { mutableStateOf("") }
            var theme by remember { mutableStateOf("lavender") }
            var retentionSec by remember { mutableIntStateOf(0) }
            var anniversary by remember { mutableStateOf("") }
            var acceptJoinMessages by remember { mutableStateOf(false) }

            // Wallpaper privacy
            var hideWhenLocked by remember { mutableStateOf(SyncHub.store.hideWhenLocked) }

            // Blocked users
            var blockedUsers by remember { mutableStateOf<List<String>>(emptyList()) }
            var blockInput by remember { mutableStateOf("") }

            // Report a problem
            var reportCategory by remember { mutableStateOf("harassment") }
            var reportTarget by remember { mutableStateOf("partner") }
            var reportUsername by remember { mutableStateOf("") }
            var reportDetails by remember { mutableStateOf("") }
            var reportEvidence by remember { mutableStateOf("") }

            var message by remember { mutableStateOf<String?>(null) }
            var note by remember { mutableStateOf<String?>(null) }

            suspend fun loadBlocks() {
                runCatching {
                    val arr = SyncHub.api.get("/safety/blocks").getJSONArray("usernames")
                    blockedUsers = (0 until arr.length()).map { arr.getString(it) }
                }
            }

            LaunchedEffect(Unit) {
                runCatching {
                    val couple = SyncHub.api.get("/couples/me").getJSONObject("couple")
                    hasPartner = couple.optString("status") == "active"
                    if (!hasPartner) reportTarget = "user"
                    name = couple.optString("name", "Our Space")
                    theme = couple.optString("theme", "lavender")
                    retentionSec = couple.optInt("messageTtlSec", 0)
                    acceptJoinMessages = couple.optBoolean("acceptJoinMessages", false)
                    anniversary = couple.optString("anniversaryDate").takeIf { it.isNotBlank() && it != "null" }?.take(10).orEmpty()
                }.onFailure { message = it.message ?: "Could not load space settings." }
                loadBlocks()
                loading = false
            }

            com.couples.wallpaper.ui.UsPaceTheme {
                Column(
                    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Text("Space & safety settings", style = MaterialTheme.typography.headlineMedium)
                    message?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                    note?.let { Text(it, color = MaterialTheme.colorScheme.primary) }

                    if (loading) {
                        Text("Loading…")
                    } else {
                        // Room settings
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Text("Room settings", style = MaterialTheme.typography.titleMedium)
                                OutlinedTextField(name, { name = it }, label = { Text("Space name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                                Text("Theme", style = MaterialTheme.typography.labelMedium)
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    listOf("rose", "lavender", "midnight").forEach { t ->
                                        if (theme == t) Button(onClick = {}) { Text(t.replaceFirstChar { it.uppercase() }) }
                                        else OutlinedButton(onClick = { theme = t }) { Text(t.replaceFirstChar { it.uppercase() }) }
                                    }
                                }
                                Text("Disappearing messages", style = MaterialTheme.typography.labelMedium)
                                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    SpaceCore.TTL_OPTIONS.forEach { opt ->
                                        if (retentionSec == opt.sec) Button(onClick = {}) { Text(opt.label) }
                                        else OutlinedButton(onClick = { retentionSec = opt.sec }) { Text(opt.label) }
                                    }
                                }
                                OutlinedTextField(anniversary, { anniversary = it }, label = { Text("Anniversary (YYYY-MM-DD, optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Checkbox(checked = acceptJoinMessages, onCheckedChange = { acceptJoinMessages = it })
                                    Text("Accept anonymous join-interest messages")
                                }
                                Text("These are inquiries only and never add anyone to your room.", style = MaterialTheme.typography.bodySmall)
                                Button(
                                    onClick = {
                                        saving = true; message = null; note = null
                                        NativeSettingsSaver.save(scope, name, theme, retentionSec, anniversary, acceptJoinMessages) { err ->
                                            saving = false
                                            if (err != null) message = err else note = "Space settings saved."
                                        }
                                    },
                                    enabled = !saving && name.isNotBlank(),
                                    modifier = Modifier.fillMaxWidth(),
                                ) { Text(if (saving) "Saving…" else "Save space settings") }
                            }
                        }

                        // Live Wallpaper privacy
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Live wallpaper", style = MaterialTheme.typography.titleMedium)
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Checkbox(
                                        checked = hideWhenLocked,
                                        onCheckedChange = {
                                            hideWhenLocked = it
                                            SyncHub.store.hideWhenLocked = it
                                        },
                                    )
                                    Text("Hide drawing while my phone is locked")
                                }
                                OutlinedButton(
                                    onClick = { startActivity(Intent(this@NativeSettingsActivity, MainActivity::class.java)) },
                                    modifier = Modifier.fillMaxWidth(),
                                ) { Text("Open live wallpaper setup") }
                            }
                        }

                        // Blocked people
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Blocked people", style = MaterialTheme.typography.titleMedium)
                                Text("Blocked people can't use your invitation codes, and you can't use theirs.", style = MaterialTheme.typography.bodySmall)
                                blockedUsers.forEach { username ->
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                        Text("@$username")
                                        TextButton(onClick = {
                                            scope.launch {
                                                runCatching {
                                                    SyncHub.api.delete("/safety/blocks/${URLEncoder.encode(username, "UTF-8")}")
                                                    loadBlocks()
                                                }.onFailure { message = it.message ?: "Could not unblock user." }
                                            }
                                        }) { Text("Unblock") }
                                    }
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                    OutlinedTextField(blockInput, { blockInput = it }, label = { Text("Username to block") }, singleLine = true, modifier = Modifier.weight(1f))
                                    OutlinedButton(
                                        onClick = {
                                            val clean = blockInput.trim().removePrefix("@")
                                            if (clean.isNotEmpty()) scope.launch {
                                                runCatching {
                                                    SyncHub.api.post("/safety/blocks", JSONObject().put("username", clean))
                                                    blockInput = ""
                                                    loadBlocks()
                                                }.onFailure { message = it.message ?: "Could not block user." }
                                            }
                                        },
                                        enabled = blockInput.isNotBlank(),
                                    ) { Text("Block") }
                                }
                            }
                        }

                        // Report a problem
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Report a problem", style = MaterialTheme.typography.titleMedium)
                                Text("Messages are end-to-end encrypted, so our team cannot read them unless you paste text here.", style = MaterialTheme.typography.bodySmall)
                                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    REPORT_CATEGORIES.forEach { (id, label) ->
                                        if (reportCategory == id) Button(onClick = {}) { Text(label) }
                                        else OutlinedButton(onClick = { reportCategory = id }) { Text(label) }
                                    }
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    if (hasPartner) {
                                        if (reportTarget == "partner") Button(onClick = {}) { Text("My partner") }
                                        else OutlinedButton(onClick = { reportTarget = "partner" }) { Text("My partner") }
                                    }
                                    if (reportTarget == "user") Button(onClick = {}) { Text("Another person") }
                                    else OutlinedButton(onClick = { reportTarget = "user" }) { Text("Another person") }
                                }
                                if (reportTarget == "user") {
                                    OutlinedTextField(reportUsername, { reportUsername = it }, label = { Text("Their username") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                                }
                                OutlinedTextField(reportDetails, { if (it.length <= 1000) reportDetails = it }, label = { Text("Details (optional)") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                                OutlinedTextField(reportEvidence, { if (it.length <= 3000) reportEvidence = it }, label = { Text("Text you want us to see (optional)") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                                OutlinedButton(
                                    onClick = {
                                        scope.launch {
                                            message = null; note = null
                                            runCatching {
                                                val body = JSONObject().put("category", reportCategory).put("target", reportTarget)
                                                if (reportTarget == "user") body.put("username", reportUsername.trim().removePrefix("@"))
                                                if (reportDetails.isNotBlank()) body.put("details", reportDetails.trim())
                                                if (reportEvidence.isNotBlank()) body.put("evidence", reportEvidence.trim())
                                                SyncHub.api.post("/safety/reports", body)
                                                reportDetails = ""; reportEvidence = ""; reportUsername = ""
                                                note = "Thank you. Our safety team will review your report."
                                            }.onFailure { message = it.message ?: "Could not submit report." }
                                        }
                                    },
                                    enabled = reportTarget == "partner" || reportUsername.isNotBlank(),
                                    modifier = Modifier.fillMaxWidth(),
                                ) { Text("Send report") }
                            }
                        }

                        OutlinedButton(onClick = ::logout, modifier = Modifier.fillMaxWidth()) { Text("Log out") }
                    }
                }
            }
        }
    }

    private fun logout() {
        lifecycleScope.launch {
            runCatching { PushRegistration.removeCurrentToken() }
            runCatching { SyncHub.api.logout() }
            SyncHub.store.clear()
            SyncHub.api.forget()
            SyncHub.restart()
            startActivity(Intent(this@NativeSettingsActivity, NativeAuthActivity::class.java))
            finishAffinity()
        }
    }
}

private object NativeSettingsSaver {
    fun save(
        scope: kotlinx.coroutines.CoroutineScope,
        name: String,
        theme: String,
        retentionSec: Int,
        anniversary: String,
        acceptJoinMessages: Boolean,
        done: (String?) -> Unit,
    ) {
        scope.launch {
            val normalizedTheme = theme.trim().lowercase()
            if (normalizedTheme !in setOf("rose", "lavender", "midnight")) {
                done("Choose rose, lavender, or midnight.")
                return@launch
            }
            val date = anniversary.trim()
            if (date.isNotEmpty() && !Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(date)) {
                done("Use YYYY-MM-DD for the anniversary date.")
                return@launch
            }
            runCatching {
                val body = JSONObject()
                    .put("name", name.trim())
                    .put("theme", normalizedTheme)
                    .put("messageTtlSec", retentionSec)
                    .put("acceptJoinMessages", acceptJoinMessages)
                if (date.isNotEmpty()) body.put("anniversaryDate", date)
                SyncHub.api.patch("/couples/me", body)
                SyncHub.store.coupleTheme = normalizedTheme
            }.onSuccess { done(null) }.onFailure { done(it.message ?: "Could not save settings.") }
        }
    }
}
