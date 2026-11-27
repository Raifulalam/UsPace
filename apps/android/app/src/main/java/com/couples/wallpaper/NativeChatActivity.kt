package com.couples.wallpaper

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaRecorder
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.File

class NativeChatActivity : ComponentActivity() {
    private val model: NativeChatViewModel by viewModels()
    private var recorder: MediaRecorder? = null
    private var recordingFile: File? = null
    private var recordingLimitJob: Job? = null
    private val recording = mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        SyncHub.init(applicationContext)
        setContent {
            val state by model.state.collectAsState()
            val isRecording by recording
            val scope = rememberCoroutineScope()
            val listState = rememberLazyListState()
            var draft by remember { mutableStateOf("") }
            var editingMessage by remember { mutableStateOf<NativeChatMessage?>(null) }
            var replyToMessage by remember { mutableStateOf<NativeChatMessage?>(null) }
            var pendingMedia by remember { mutableStateOf<NativeMediaDescriptor?>(null) }
            var showSearch by remember { mutableStateOf(false) }
            var searchQuery by remember { mutableStateOf("") }
            var panel by remember { mutableStateOf<String?>(null) } // "stickers" | "timer" | "pins"
            var reactTargetId by remember { mutableStateOf<String?>(null) }

            val mediaPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
                if (uri != null) model.sendMedia(contentResolver, uri, contentResolver.getType(uri).orEmpty())
            }
            val saveMediaPicker = rememberLauncherForActivityResult(
                ActivityResultContracts.CreateDocument("application/octet-stream"),
            ) { destination ->
                val descriptor = pendingMedia
                pendingMedia = null
                if (destination != null && descriptor != null) model.saveMedia(contentResolver, descriptor, destination)
            }

            val myId = SyncHub.store.userId
            val shownMessages = remember(state.messages, searchQuery) {
                val q = searchQuery.trim().lowercase()
                if (q.isEmpty()) state.messages
                else state.messages.filter { !it.deleted && (it.text.lowercase().contains(q) || (it.media?.mime?.lowercase()?.contains(q) == true)) }
            }
            val byClientId = remember(state.messages) { state.messages.associateBy { it.clientMsgId } }
            val seenId = remember(state.messages, state.partnerReadUpTo, state.receiptsEnabled) {
                if (!state.receiptsEnabled || state.partnerReadUpTo == null) null
                else state.messages.lastOrNull { it.senderId == myId && it.id <= state.partnerReadUpTo!! }?.id
            }

            LaunchedEffect(state.messages.lastOrNull()?.id) { model.markRead() }

            com.couples.wallpaper.ui.UsPaceTheme {
                Column(Modifier.fillMaxSize().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    // Header with presence, pins, timer, search
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(state.partnerName, style = MaterialTheme.typography.titleLarge)
                            Text(
                                "E2EE · ${if (state.partnerOnline) "Online" else "Offline"} · ${state.connStatus}",
                                style = MaterialTheme.typography.labelSmall,
                            )
                        }
                        if (state.pinnedMessages.isNotEmpty()) {
                            TextButton(onClick = { panel = if (panel == "pins") null else "pins" }) {
                                Text("📌 ${state.pinnedMessages.size}")
                            }
                        }
                        TextButton(onClick = { panel = if (panel == "timer") null else "timer" }) {
                            val ttlLabel = SpaceCore.TTL_OPTIONS.firstOrNull { it.sec == state.messageTtlSec }?.label ?: "Off"
                            Text("⏳ $ttlLabel")
                        }
                        TextButton(onClick = { showSearch = !showSearch; if (!showSearch) searchQuery = "" }) {
                            Text(if (showSearch) "Close" else "Search")
                        }
                    }

                    if (showSearch) {
                        OutlinedTextField(
                            value = searchQuery,
                            onValueChange = { searchQuery = it },
                            label = { Text("Search messages") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }

                    if (panel == "timer") {
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Disappearing messages (for new messages):", style = MaterialTheme.typography.labelMedium)
                                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    SpaceCore.TTL_OPTIONS.forEach { opt ->
                                        if (state.messageTtlSec == opt.sec) {
                                            Button(onClick = { model.setDisappearingTtl(opt.sec); panel = null }) { Text(opt.label) }
                                        } else {
                                            OutlinedButton(onClick = { model.setDisappearingTtl(opt.sec); panel = null }) { Text(opt.label) }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if (panel == "pins") {
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text("Pinned messages", style = MaterialTheme.typography.titleSmall)
                                state.pinnedMessages.forEach { pm ->
                                    TextButton(onClick = {
                                        val idx = shownMessages.indexOfFirst { it.id == pm.id }
                                        if (idx >= 0) scope.launch { listState.animateScrollToItem(idx) }
                                        panel = null
                                    }) {
                                        Text("📌 ${pm.text.take(60)}")
                                    }
                                }
                            }
                        }
                    }

                    state.error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                    state.note?.let { Text(it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall) }

                    OutlinedButton(
                        onClick = model::loadOlder,
                        enabled = !state.loadingOlder && state.messages.isNotEmpty(),
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text(if (state.loadingOlder) "Loading older…" else "Load older messages") }

                    LazyColumn(
                        state = listState,
                        modifier = Modifier.weight(1f).fillMaxWidth(),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        items(shownMessages.indices.toList(), key = { shownMessages[it].id }) { idx ->
                            val message = shownMessages[idx]
                            val dayKey = SpaceCore.dayKey(message.createdAt)
                            val prevDay = if (idx > 0) SpaceCore.dayKey(shownMessages[idx - 1].createdAt) else null
                            if (dayKey.isNotEmpty() && dayKey != prevDay) {
                                Box(Modifier.fillMaxWidth().padding(vertical = 4.dp), contentAlignment = Alignment.Center) {
                                    Text(SpaceCore.formatDayHeader(dayKey), style = MaterialTheme.typography.labelSmall)
                                }
                            }

                            val isMine = message.senderId == myId
                            val align = if (isMine) Alignment.End else Alignment.Start
                            val bubbleColor = if (isMine) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant

                            Column(Modifier.fillMaxWidth(), horizontalAlignment = align) {
                                Card(
                                    colors = CardDefaults.cardColors(containerColor = bubbleColor),
                                    shape = RoundedCornerShape(16.dp),
                                    modifier = Modifier.widthIn(max = 310.dp),
                                ) {
                                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        message.replyTo?.let { refId ->
                                            val quoted = byClientId[refId]
                                            Text(
                                                "↩ ${quoted?.text?.take(70) ?: "Original message unavailable"}",
                                                style = MaterialTheme.typography.labelSmall,
                                                fontStyle = FontStyle.Italic,
                                            )
                                        }
                                        if (message.deleted) {
                                            Text("Message deleted", fontStyle = FontStyle.Italic)
                                        } else if (message.kind == "heart" || message.sticker != null) {
                                            Text(message.text, fontSize = 32.sp)
                                        } else {
                                            Text(message.text)
                                        }

                                        message.media?.let { media ->
                                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                Button(onClick = {
                                                    startActivity(
                                                        Intent(this@NativeChatActivity, NativeMediaPreviewActivity::class.java)
                                                            .putExtra(NativeMediaPreviewActivity.EXTRA_ID, media.id)
                                                            .putExtra(NativeMediaPreviewActivity.EXTRA_KEY, media.key)
                                                            .putExtra(NativeMediaPreviewActivity.EXTRA_MIME, media.mime)
                                                            .putExtra(NativeMediaPreviewActivity.EXTRA_SIZE, media.size),
                                                    )
                                                }) { Text("Open") }
                                                OutlinedButton(onClick = {
                                                    pendingMedia = media
                                                    saveMediaPicker.launch("uspace-${media.id}.bin")
                                                }) { Text("Save") }
                                            }
                                        }

                                        val timeText = SpaceCore.formatTime(message.createdAt) +
                                            if (message.editedAt != null) " · edited" else ""
                                        Text(timeText, style = MaterialTheme.typography.labelSmall)

                                        // Reactions summary
                                        val grouped = state.reactions.filter { it.messageId == message.id }.groupBy { it.emoji }
                                        if (grouped.isNotEmpty()) {
                                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                                grouped.forEach { (emoji, list) ->
                                                    val mineReacted = list.any { it.userId == myId }
                                                    Text(
                                                        "$emoji ${list.size}",
                                                        fontWeight = if (mineReacted) FontWeight.Bold else FontWeight.Normal,
                                                        modifier = Modifier
                                                            .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(10.dp))
                                                            .padding(horizontal = 6.dp, vertical = 2.dp),
                                                    )
                                                }
                                            }
                                        }

                                        if (!message.deleted) {
                                            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                                TextButton(onClick = { reactTargetId = if (reactTargetId == message.id) null else message.id }) { Text("React") }
                                                TextButton(onClick = { editingMessage = null; replyToMessage = message }) { Text("Reply") }
                                                TextButton(onClick = { model.togglePin(message) }) { Text(if (message.pinned) "Unpin" else "Pin") }
                                                TextButton(onClick = { model.saveToMemories(message) }) { Text("Save ♥") }
                                                if (isMine) {
                                                    if (message.kind == "text") {
                                                        TextButton(onClick = { replyToMessage = null; editingMessage = message; draft = message.text }) { Text("Edit") }
                                                    }
                                                    TextButton(onClick = { model.deleteMessage(message.id) }) { Text("Delete") }
                                                }
                                            }
                                            if (reactTargetId == message.id) {
                                                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                                    SpaceCore.REACTIONS.forEach { emoji ->
                                                        TextButton(onClick = { model.react(message.id, emoji); reactTargetId = null }) {
                                                            Text(emoji, fontSize = 18.sp)
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                                if (message.id == seenId) {
                                    Text("Seen", style = MaterialTheme.typography.labelSmall, modifier = Modifier.padding(end = 6.dp))
                                }
                            }
                        }
                    }

                    if (state.partnerTyping) {
                        Text("${state.partnerName} is typing…", style = MaterialTheme.typography.labelSmall)
                    }

                    if (panel == "stickers") {
                        Card(Modifier.fillMaxWidth()) {
                            Row(
                                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(8.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                SpaceCore.STICKERS.forEach { s ->
                                    TextButton(onClick = {
                                        model.sendSticker(s, replyToMessage?.clientMsgId)
                                        replyToMessage = null
                                        panel = null
                                    }) { Text(s, fontSize = 24.sp) }
                                }
                            }
                        }
                    }

                    if (replyToMessage != null || editingMessage != null) {
                        Row(
                            Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(10.dp)).padding(horizontal = 10.dp, vertical = 4.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                if (editingMessage != null) "Editing message"
                                else "Replying to: ${replyToMessage!!.text.take(45)}",
                                style = MaterialTheme.typography.labelMedium,
                                modifier = Modifier.weight(1f),
                            )
                            TextButton(onClick = { replyToMessage = null; editingMessage = null; draft = "" }) { Text("Cancel") }
                        }
                    }

                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        TextButton(onClick = { model.sendHeart() }, enabled = !state.sending) { Text("💜", fontSize = 20.sp) }
                        TextButton(onClick = { panel = if (panel == "stickers") null else "stickers" }) { Text("😊", fontSize = 20.sp) }
                        TextButton(onClick = { mediaPicker.launch(arrayOf("image/*", "video/*", "audio/*")) }, enabled = !state.sending) { Text("📎", fontSize = 18.sp) }
                        TextButton(onClick = { if (isRecording) stopVoiceRecording() else startVoiceRecording() }, enabled = !state.sending) {
                            Text(if (isRecording) "⏹" else "🎙️", fontSize = 18.sp)
                        }
                        OutlinedTextField(
                            value = draft,
                            onValueChange = { draft = it; model.onTypingChanged(it) },
                            label = { Text(if (editingMessage != null) "Edit" else "Message") },
                            modifier = Modifier.weight(1f),
                        )
                        Button(
                            onClick = {
                                editingMessage?.let { model.editMessage(it, draft) } ?: model.send(draft, replyToMessage?.clientMsgId)
                                editingMessage = null
                                replyToMessage = null
                                draft = ""
                            },
                            enabled = !state.sending && draft.isNotBlank(),
                        ) { Text(if (editingMessage == null) "Send" else "Save") }
                    }
                }
            }
            LaunchedEffect(Unit) { model.load() }
        }
    }

    private fun startVoiceRecording() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), VOICE_PERMISSION_REQUEST)
            return
        }
        val file = File.createTempFile("uspace-voice-", ".m4a", cacheDir)
        recordingFile = file
        try {
            recorder = MediaRecorder(this).apply {
                setAudioSource(MediaRecorder.AudioSource.MIC)
                setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                setOutputFile(file.absolutePath)
                prepare()
                start()
            }
        } catch (_: Exception) {
            recorder?.release()
            recorder = null
            file.delete()
            recordingFile = null
            return
        }
        recording.value = true
        recordingLimitJob = lifecycleScope.launch {
            delay(MAX_VOICE_DURATION_MS)
            if (recording.value) stopVoiceRecording()
        }
    }

    private fun stopVoiceRecording() {
        val active = recorder ?: return
        val file = recordingFile
        recorder = null
        recordingFile = null
        recordingLimitJob?.cancel()
        recordingLimitJob = null
        recording.value = false
        runCatching { active.stop() }
        active.release()
        if (file != null && file.exists()) {
            val bytes = file.readBytes()
            file.delete()
            if (bytes.isNotEmpty()) model.sendVoice(bytes)
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, results)
        if (requestCode == VOICE_PERMISSION_REQUEST && results.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
            startVoiceRecording()
        }
    }

    override fun onDestroy() {
        recorder?.let { runCatching { it.stop() }; it.release() }
        recorder = null
        recordingLimitJob?.cancel()
        recordingLimitJob = null
        recordingFile?.delete()
        recordingFile = null
        super.onDestroy()
    }

    companion object {
        private const val VOICE_PERMISSION_REQUEST = 4101
        private const val MAX_VOICE_DURATION_MS = 5 * 60 * 1000L
    }
}
