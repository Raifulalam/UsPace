package com.couples.wallpaper

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

class NativeCoupleActivity : ComponentActivity() {
    private val model: NativeCoupleViewModel by viewModels()

    override fun onResume() {
        super.onResume()
        model.load()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        SyncHub.init(applicationContext)
        setContent {
            val state by model.state.collectAsState()
            UsPaceCoupleScreen(
                state = state,
                model = model,
                onContinue = { startActivity(Intent(this, NativeChatActivity::class.java)) },
                onOpenCalls = { startActivity(Intent(this, NativeCallsActivity::class.java)) },
                onOpenCanvas = { startActivity(Intent(this, NativeCanvasActivity::class.java)) },
                onOpenMemories = { startActivity(Intent(this, NativeMemoriesActivity::class.java)) },
                onOpenMedia = { startActivity(Intent(this, NativeMediaLibraryActivity::class.java)) },
                onSettings = { startActivity(Intent(this, NativeSettingsActivity::class.java)) },
                onAccount = { startActivity(Intent(this, NativeAccountActivity::class.java)) },
                onWallpaper = { startActivity(Intent(this, MainActivity::class.java)) },
            )
            LaunchedEffect(Unit) {
                while (true) {
                    model.load()
                    delay(if (state.coupleStatus == "active" && state.haveCurrentKey) 30_000L else 5_000L)
                }
            }
        }
    }
}

@Composable
private fun AvatarCircle(name: String, seed: String, modifier: Modifier = Modifier) {
    val hue = SpaceCore.hueOf(seed)
    val bg = Color.hsl(hue, 0.55f, 0.52f)
    Box(
        modifier = modifier.size(64.dp).clip(CircleShape).background(bg),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            SpaceCore.initialsOf(name),
            color = Color.White,
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold,
        )
    }
}

@Composable
private fun UsPaceCoupleScreen(
    state: NativeCoupleState,
    model: NativeCoupleViewModel,
    onContinue: () -> Unit,
    onOpenCalls: () -> Unit,
    onOpenCanvas: () -> Unit,
    onOpenMemories: () -> Unit,
    onOpenMedia: () -> Unit,
    onSettings: () -> Unit,
    onAccount: () -> Unit,
    onWallpaper: () -> Unit,
) {
    var roomName by remember { mutableStateOf("Our Space") }
    var inviteCode by remember { mutableStateOf("") }
    var restoreKey by remember { mutableStateOf("") }
    var recoverySaved by remember { mutableStateOf(false) }
    val clipboard = LocalClipboardManager.current

    com.couples.wallpaper.ui.UsPaceTheme {
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        if (state.coupleId == null) "Welcome — set up your space" else state.coupleName,
                        style = MaterialTheme.typography.headlineMedium,
                        modifier = Modifier.weight(1f),
                    )
                    TextButton(onClick = onSettings) { Text("Settings") }
                }
            }

            state.error?.let { message ->
                item { Text(message, color = MaterialTheme.colorScheme.error) }
            }

            if (state.loading) {
                item { Text("Loading…") }
            } else if (state.coupleStatus == "suspended") {
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("This room is paused", style = MaterialTheme.typography.titleMedium)
                            Text("Our safety team has paused this room while they look into a report. Nothing has been deleted. You can still use Settings, and this screen updates automatically when reopened.")
                            OutlinedButton(onClick = onSettings, modifier = Modifier.fillMaxWidth()) { Text("Open Settings") }
                        }
                    }
                }
            } else if (state.coupleId == null) {
                if (state.waitingForInvitation) {
                    item {
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Request sent 💌", style = MaterialTheme.typography.titleMedium)
                                Text("Waiting for your partner to confirm you. This page checks automatically.")
                            }
                        }
                    }
                } else {
                    item {
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                Text("Start a new space", style = MaterialTheme.typography.titleMedium)
                                OutlinedTextField(roomName, { roomName = it }, label = { Text("Room name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                                Button(onClick = { model.create(roomName) }, enabled = roomName.isNotBlank() && !state.busy, modifier = Modifier.fillMaxWidth()) {
                                    Text("Create our space")
                                }
                            }
                        }
                    }
                    item {
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                Text("I have an invite code", style = MaterialTheme.typography.titleMedium)
                                OutlinedTextField(inviteCode, { inviteCode = it.uppercase() }, label = { Text("Invite code") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                                OutlinedButton(onClick = { model.accept(inviteCode); inviteCode = "" }, enabled = inviteCode.trim().length >= 10 && !state.busy, modifier = Modifier.fillMaxWidth()) {
                                    Text("Send join request")
                                }
                            }
                        }
                    }
                }
            } else if (state.coupleStatus == "pending") {
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text("Invite your partner", style = MaterialTheme.typography.titleMedium)
                            Text("Nobody joins until you confirm them.")
                            state.issuedCode?.let { code ->
                                Text("Share this code privately (shown once, expires in 72 hours):")
                                Text(code, style = MaterialTheme.typography.headlineSmall, fontFamily = FontFamily.Monospace)
                                OutlinedButton(onClick = { clipboard.setText(AnnotatedString(code)) }) { Text("Copy code") }
                            }
                            Button(onClick = model::issueInvite, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) {
                                Text("Create invite code")
                            }
                        }
                    }
                }
                items(state.invitations) { invitation ->
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (invitation.status == "accepted" && invitation.inviteeName != null) {
                                Text("${invitation.inviteeName} (@${invitation.inviteeUsername}) wants to join. Is this your partner?")
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(onClick = { model.confirm(invitation.id) }, enabled = !state.busy) { Text("Confirm") }
                                    OutlinedButton(onClick = { model.reject(invitation.id) }, enabled = !state.busy) { Text("Decline") }
                                }
                            } else {
                                Text("Unused code${invitation.expiresAt?.let { " · expires $it" } ?: ""}")
                                OutlinedButton(onClick = { model.revoke(invitation.id) }, enabled = !state.busy) { Text("Revoke") }
                            }
                        }
                    }
                }
                item {
                    OutlinedButton(onClick = model::leave, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) {
                        Text("Delete this room")
                    }
                }
            } else if (!state.haveCurrentKey) {
                // Waiting for device approval or recovery key restore (matches Space.tsx)
                val anyHolder = state.devices.any { it.hasKey }
                val leaderId = state.members.map { it.id }.minOrNull()
                val leaderName = state.members.firstOrNull { it.id == leaderId }?.displayName ?: "your partner"
                val hint = when {
                    anyHolder -> "Open Our Space on a device that already works. It will show an approve banner. Check the code below matches before approving."
                    leaderId == SyncHub.store.userId -> "Creating your first key…"
                    else -> "$leaderName needs to open Our Space first; that creates the room's first key. Then they'll see a banner to approve this device."
                }
                val myCode = SyncHub.store.devicePub?.let { Crypto.safetyNumber(listOf(it)) } ?: "…"
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                            Text("🔑 This device needs approval", style = MaterialTheme.typography.titleMedium)
                            Text(hint, textAlign = TextAlign.Center)
                            Text(myCode, style = MaterialTheme.typography.titleLarge, fontFamily = FontFamily.Monospace)
                            Text("Device ID: ${SyncHub.store.deviceId?.take(12).orEmpty()}", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text("No other device? Use your recovery key", style = MaterialTheme.typography.titleMedium)
                            OutlinedTextField(restoreKey, { restoreKey = it }, label = { Text("Recovery key (XXXX-XXXX-…)") }, modifier = Modifier.fillMaxWidth())
                            Button(
                                onClick = { model.restoreWithRecoveryKey(restoreKey); restoreKey = "" },
                                enabled = !state.busy && restoreKey.trim().length >= 20,
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text("Restore my keys") }
                        }
                    }
                }
            } else {
                // Pending device approval banners
                val pendingDevices = state.devices.filter { !it.hasKey }
                items(pendingDevices, key = { it.id }) { d ->
                    val owner = if (d.isMine) "one of your devices" else "your partner's device"
                    val code = Crypto.safetyNumber(listOf(d.publicKey))
                    Card(
                        Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer),
                    ) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("New device \"${d.label}\" ($owner) wants to join. Code $code. Approve only if it matches what that device shows.")
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(onClick = { model.approveDevice(d) }, enabled = !state.busy) { Text("Approve") }
                                if (d.isMine) {
                                    OutlinedButton(onClick = { model.revokeOwnDevice(d) }, enabled = !state.busy) { Text("Remove") }
                                }
                            }
                        }
                    }
                }

                // Recovery key backup reminder
                if (state.hasBackup == false) {
                    item {
                        Card(Modifier.fillMaxWidth()) {
                            Row(
                                Modifier.fillMaxWidth().padding(16.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text("Set up a recovery key so you never lose your history.", Modifier.weight(1f))
                                OutlinedButton(onClick = model::createRecoveryKey, enabled = !state.busy) { Text("Create") }
                            }
                        }
                    }
                }

                // Home Anniversary Card (matches Home.tsx)
                val myId = SyncHub.store.userId
                val me = state.members.firstOrNull { it.id == myId }
                val partner = state.members.firstOrNull { it.id != myId }
                val myName = me?.displayName ?: "You"
                val partnerName = partner?.displayName ?: "Your partner"
                val info = SpaceCore.anniversaryInfo(state.anniversaryDate)
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(
                            Modifier.fillMaxWidth().padding(20.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                AvatarCircle(myName, me?.username ?: myName)
                                Text("💜", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.offset(x = (-4).dp))
                                AvatarCircle(partnerName, partner?.username ?: partnerName)
                            }
                            Text(state.coupleName, style = MaterialTheme.typography.titleLarge)
                            Text("$myName & $partnerName", style = MaterialTheme.typography.bodyMedium)
                            if (info != null) {
                                when {
                                    info.upcoming -> Text("${info.daysToNext} ${if (info.daysToNext == 1L) "day" else "days"} until your special day 💜", fontWeight = FontWeight.Medium)
                                    info.isToday -> Text(
                                        if (info.years > 0) "🎉 Happy ${info.years} ${if (info.years == 1) "year" else "years"} together!"
                                        else "🎉 Day one. Welcome to your space!",
                                        fontWeight = FontWeight.Medium,
                                    )
                                    else -> {
                                        Text("${info.daysTogether} days together", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                        Text("${info.daysToNext} ${if (info.daysToNext == 1L) "day" else "days"} until your ${info.years}${SpaceCore.ordinal(info.years)} anniversary", style = MaterialTheme.typography.bodySmall)
                                    }
                                }
                            } else {
                                Text("Add your anniversary date in Settings.", style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }

                // Navigation hub
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Your space", style = MaterialTheme.typography.titleMedium)
                            Button(onClick = onContinue, modifier = Modifier.fillMaxWidth()) {
                                if (state.unreadCount > 0) {
                                    BadgedBox(badge = { Badge { Text(if (state.unreadCount > 99) "99+" else "${state.unreadCount}") } }) {
                                        Text("Chat   ")
                                    }
                                } else {
                                    Text("Chat")
                                }
                            }
                            OutlinedButton(onClick = onOpenCanvas, modifier = Modifier.fillMaxWidth()) { Text("Shared canvas") }
                            OutlinedButton(onClick = onOpenMemories, modifier = Modifier.fillMaxWidth()) { Text("Our Memories") }
                            OutlinedButton(onClick = onOpenMedia, modifier = Modifier.fillMaxWidth()) { Text("Media library") }
                            OutlinedButton(onClick = onOpenCalls, modifier = Modifier.fillMaxWidth()) { Text("Calls") }
                            TextButton(onClick = onSettings, modifier = Modifier.fillMaxWidth()) { Text("Space & safety settings") }
                            TextButton(onClick = onAccount, modifier = Modifier.fillMaxWidth()) { Text("Account & security") }
                            TextButton(onClick = onWallpaper, modifier = Modifier.fillMaxWidth()) { Text("Live wallpaper setup") }
                        }
                    }
                }
            }
        }
    }

    state.generatedRecoveryKey?.let { rk ->
        AlertDialog(
            onDismissRequest = { if (recoverySaved) model.dismissRecoveryKey() },
            title = { Text("Save your recovery key") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("This key is shown once. Store it offline; it is the only way to restore encrypted history if all approved devices are lost.")
                    Text(rk, style = MaterialTheme.typography.titleMedium, fontFamily = FontFamily.Monospace)
                    TextButton(onClick = { clipboard.setText(AnnotatedString(rk)) }) { Text("Copy recovery key") }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = recoverySaved, onCheckedChange = { recoverySaved = it })
                        Text("I saved it somewhere safe")
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { if (recoverySaved) model.dismissRecoveryKey() }, enabled = recoverySaved) {
                    Text("Done")
                }
            },
        )
    }
}
