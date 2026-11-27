package com.couples.wallpaper

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.socket.client.Ack
import io.socket.client.IO
import io.socket.client.Socket
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

data class NativeChatMessage(
    val id: String,
    val senderId: String,
    val text: String,
    val createdAt: String,
    val media: NativeMediaDescriptor? = null,
    val pinned: Boolean = false,
    val clientMsgId: String = "",
    val keyVersion: Int = 0,
    val kind: String = "text",
    val sticker: String? = null,
    val replyTo: String? = null,
    val editedAt: String? = null,
    val expiresAt: String? = null,
    val deleted: Boolean = false,
)

data class NativeReaction(
    val messageId: String,
    val userId: String,
    val emoji: String,
    val keyVersion: Int,
    val nonce: String,
    val ciphertext: String,
)

data class NativeChatState(
    val loading: Boolean = true,
    val loadingOlder: Boolean = false,
    val sending: Boolean = false,
    val coupleId: String? = null,
    val partnerName: String = "Your partner",
    val keyVersion: Int? = null,
    val messageTtlSec: Int = 0,
    val messages: List<NativeChatMessage> = emptyList(),
    val pinnedMessages: List<NativeChatMessage> = emptyList(),
    val reactions: List<NativeReaction> = emptyList(),
    val unread: Int = 0,
    val partnerReadUpTo: String? = null,
    val receiptsEnabled: Boolean = true,
    val partnerOnline: Boolean = false,
    val partnerTyping: Boolean = false,
    val connStatus: String = "connecting",
    val nextCursor: String? = null,
    val heartBurstTick: Int = 0,
    val note: String? = null,
    val error: String? = null,
)

class NativeChatViewModel : ViewModel() {
    private val _state = MutableStateFlow(NativeChatState())
    val state: StateFlow<NativeChatState> = _state.asStateFlow()
    private var socket: Socket? = null
    private var lastTypingEmit = 0L
    private var typingStopJob: Job? = null

    fun load() {
        viewModelScope.launch {
            try {
                val couple = SyncHub.api.get("/couples/me").getJSONObject("couple")
                val coupleId = couple.getString("id")
                val keyVersion = couple.getInt("keyVersion")
                val ttl = couple.optInt("messageTtlSec", 0)
                val myId = SyncHub.store.userId
                val members = couple.optJSONArray("members") ?: JSONArray()
                var partnerName = "Your partner"
                for (i in 0 until members.length()) {
                    val m = members.getJSONObject(i)
                    if (m.optString("id") != myId) {
                        partnerName = m.optString("displayName").takeIf { it.isNotBlank() && it != "null" }
                            ?: m.optString("username", "Your partner")
                    }
                }
                syncKeys()
                val response = SyncHub.api.get("/messages?limit=50")
                val pinnedResp = runCatching { SyncHub.api.get("/messages/pinned").getJSONArray("messages") }.getOrNull()
                _state.value = _state.value.copy(
                    loading = false,
                    sending = false,
                    coupleId = coupleId,
                    partnerName = partnerName,
                    keyVersion = keyVersion,
                    messageTtlSec = ttl,
                    messages = decryptMessages(response.getJSONArray("messages"), coupleId),
                    pinnedMessages = pinnedResp?.let { decryptMessages(it, coupleId) } ?: emptyList(),
                    reactions = decryptReactions(response.getJSONArray("reactions"), coupleId),
                    nextCursor = response.optString("nextCursor").takeIf { it.isNotBlank() && it != "null" },
                    error = null,
                )
                loadReadState()
                connectRealtime(coupleId)
            } catch (e: Exception) {
                _state.value = _state.value.copy(loading = false, sending = false, error = e.message ?: "Could not load messages.")
            }
        }
    }

    private fun connectRealtime(coupleId: String) {
        if (socket?.connected() == true) return
        viewModelScope.launch {
            if (!SyncHub.api.refresh()) return@launch
            val token = SyncHub.api.accessToken ?: return@launch
            val options = IO.Options.builder()
                .setReconnection(true)
                .setTransports(arrayOf("websocket"))
                .setAuth(mapOf("token" to token))
                .build()
            val connection = IO.socket(SyncHub.store.baseUrl.trimEnd('/'), options)
            socket = connection
            connection.on(Socket.EVENT_CONNECT) {
                connection.emit("couple:join", Ack { args ->
                    val ok = (args.firstOrNull() as? JSONObject)?.optBoolean("ok") == true
                    _state.value = _state.value.copy(connStatus = if (ok) "online" else "offline")
                })
            }
            connection.on(Socket.EVENT_DISCONNECT) {
                _state.value = _state.value.copy(connStatus = "offline")
            }
            connection.on(Socket.EVENT_CONNECT_ERROR) {
                _state.value = _state.value.copy(connStatus = "offline")
            }
            connection.on("message:new") { args ->
                val message = args.firstOrNull() as? JSONObject ?: return@on
                decryptMessage(message, coupleId)?.let { decrypted ->
                    val burst = if (decrypted.kind == "heart" && decrypted.senderId != SyncHub.store.userId) 1 else 0
                    _state.value = _state.value.copy(
                        messages = (_state.value.messages + decrypted).distinctBy { it.id }.sortedBy { it.createdAt },
                        heartBurstTick = _state.value.heartBurstTick + burst,
                    )
                }
            }
            connection.on("message:edited") { args ->
                val message = args.firstOrNull() as? JSONObject ?: return@on
                decryptMessage(message, coupleId)?.let { decrypted ->
                    _state.value = _state.value.copy(
                        messages = _state.value.messages.map { if (it.id == decrypted.id) decrypted else it },
                        pinnedMessages = _state.value.pinnedMessages.map { if (it.id == decrypted.id) decrypted else it },
                    )
                }
            }
            connection.on("message:deleted") { args ->
                val obj = args.firstOrNull() as? JSONObject ?: return@on
                val id = obj.optString("id")
                _state.value = _state.value.copy(
                    messages = _state.value.messages.map {
                        if (it.id == id) it.copy(deleted = true, text = "Message deleted", media = null, pinned = false) else it
                    },
                    reactions = _state.value.reactions.filterNot { it.messageId == id },
                    pinnedMessages = _state.value.pinnedMessages.filterNot { it.id == id },
                )
            }
            connection.on("message:pinned") { args ->
                val obj = args.firstOrNull() as? JSONObject ?: return@on
                val id = obj.optString("id")
                val pinned = obj.optBoolean("pinned")
                _state.value = _state.value.copy(
                    messages = _state.value.messages.map { if (it.id == id) it.copy(pinned = pinned) else it },
                )
                refreshPinned(coupleId)
            }
            connection.on("keys:updated") { load() }
            connection.on("message:read") { args ->
                val read = args.firstOrNull() as? JSONObject
                if (read != null && read.optString("userId") != SyncHub.store.userId) {
                    _state.value = _state.value.copy(partnerReadUpTo = read.optString("upTo").takeIf { it.isNotBlank() })
                }
            }
            connection.on("typing:update") { args ->
                val obj = args.firstOrNull() as? JSONObject ?: return@on
                if (obj.optString("userId") != SyncHub.store.userId) {
                    _state.value = _state.value.copy(partnerTyping = obj.optBoolean("typing"))
                }
            }
            connection.on("presence:update") { args ->
                val obj = args.firstOrNull() as? JSONObject ?: return@on
                if (obj.optString("userId") != SyncHub.store.userId) {
                    _state.value = _state.value.copy(partnerOnline = obj.optBoolean("online"))
                }
            }
            connection.on("message:reaction") { args ->
                val reaction = args.firstOrNull() as? JSONObject ?: return@on
                val messageId = reaction.optString("messageId")
                val userId = reaction.optString("userId")
                val existing = _state.value.reactions.filterNot { it.messageId == messageId && it.userId == userId }
                if (reaction.optBoolean("removed")) _state.value = _state.value.copy(reactions = existing)
                else decryptReaction(reaction, coupleId)?.let { _state.value = _state.value.copy(reactions = existing + it) }
            }
            connection.connect()
        }
    }

    private fun refreshPinned(coupleId: String) {
        viewModelScope.launch {
            runCatching {
                val arr = SyncHub.api.get("/messages/pinned").getJSONArray("messages")
                _state.value = _state.value.copy(pinnedMessages = decryptMessages(arr, coupleId))
            }
        }
    }

    fun onTypingChanged(text: String) {
        val now = System.currentTimeMillis()
        if (text.isNotEmpty() && now - lastTypingEmit > 2000) {
            socket?.emit("typing:start")
            lastTypingEmit = now
        }
        typingStopJob?.cancel()
        typingStopJob = viewModelScope.launch {
            delay(2500)
            socket?.emit("typing:stop")
        }
    }

    fun loadOlder() {
        val current = _state.value
        val coupleId = current.coupleId ?: return
        val cursor = current.nextCursor ?: current.messages.firstOrNull()?.id ?: return
        if (current.loadingOlder) return
        viewModelScope.launch {
            _state.value = current.copy(loadingOlder = true, error = null)
            try {
                val response = SyncHub.api.get("/messages?limit=50&before=$cursor")
                val older = decryptMessages(response.getJSONArray("messages"), coupleId)
                _state.value = _state.value.copy(
                    loadingOlder = false,
                    messages = (older + _state.value.messages).distinctBy { it.id }.sortedBy { it.createdAt },
                    reactions = (_state.value.reactions + decryptReactions(response.getJSONArray("reactions"), coupleId))
                        .distinctBy { it.messageId + "|" + it.userId },
                    nextCursor = response.optString("nextCursor").takeIf { it.isNotBlank() && it != "null" },
                )
            } catch (e: Exception) {
                _state.value = _state.value.copy(
                    loadingOlder = false,
                    error = e.message ?: "Could not load older messages.",
                )
            }
        }
    }

    fun send(text: String, replyToClientMsgId: String? = null) {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return
        socket?.emit("typing:stop")
        sendKind("text", trimmed, null, replyToClientMsgId)
    }

    fun sendHeart() {
        _state.value = _state.value.copy(heartBurstTick = _state.value.heartBurstTick + 1)
        sendKind("heart", null, null, null)
    }

    fun sendSticker(sticker: String, replyToClientMsgId: String? = null) {
        sendKind("sticker", null, sticker, replyToClientMsgId)
    }

    private fun sendKind(kind: String, text: String?, sticker: String?, replyTo: String?) {
        val current = _state.value
        val coupleId = current.coupleId ?: return
        val keyVersion = current.keyVersion ?: return
        if (current.sending) return
        viewModelScope.launch {
            _state.value = current.copy(sending = true, error = null)
            try {
                val clientMsgId = UUID.randomUUID().toString()
                val key = SyncHub.store.roomKey(keyVersion) ?: error("This device needs key approval before it can send.")
                val payload = JSONObject()
                    .put("t", kind)
                    .put("text", text ?: JSONObject.NULL)
                    .put("sentAt", System.currentTimeMillis())
                if (sticker != null) payload.put("sticker", sticker)
                if (replyTo != null) payload.put("replyTo", replyTo)
                val (nonce, ciphertext) = Crypto.encryptPayload(
                    key,
                    payload,
                    Crypto.messageAad(coupleId, SyncHub.store.userId.orEmpty(), clientMsgId, keyVersion, kind),
                )
                val res = SyncHub.api.post(
                    "/messages",
                    JSONObject()
                        .put("clientMsgId", clientMsgId)
                        .put("deviceId", SyncHub.store.deviceId)
                        .put("keyVersion", keyVersion)
                        .put("kind", kind)
                        .put("nonce", nonce)
                        .put("ciphertext", ciphertext),
                )
                val msg = res.optJSONObject("message")?.let { decryptMessage(it, coupleId) }
                if (msg != null) {
                    _state.value = _state.value.copy(
                        sending = false,
                        messages = (_state.value.messages + msg).distinctBy { it.id }.sortedBy { it.createdAt },
                    )
                } else {
                    _state.value = _state.value.copy(sending = false)
                    load()
                }
            } catch (e: Exception) {
                _state.value = _state.value.copy(sending = false, error = e.message ?: "Could not send message.")
            }
        }
    }

    fun sendMedia(resolver: android.content.ContentResolver, uri: android.net.Uri, mime: String) {
        val current = _state.value
        if (current.coupleId == null || current.keyVersion == null || current.sending) return
        viewModelScope.launch {
            _state.value = current.copy(sending = true, error = null)
            try {
                val kind = when {
                    mime.startsWith("image/") -> "image"
                    mime.startsWith("video/") -> "video"
                    mime.startsWith("audio/") -> "audio"
                    else -> error("This file type is not supported.")
                }
                sendMediaDescriptor(NativeMediaUploader.upload(resolver, uri, kind, mime), current)
            } catch (e: Exception) {
                _state.value = _state.value.copy(sending = false, error = e.message ?: "Could not send media.")
            }
        }
    }

    fun saveMedia(
        resolver: android.content.ContentResolver,
        descriptor: NativeMediaDescriptor,
        destination: android.net.Uri,
    ) {
        viewModelScope.launch {
            try {
                resolver.openOutputStream(destination)?.use { it.write(NativeMediaUploader.download(descriptor)) }
                    ?: error("Could not open the selected destination.")
            } catch (e: Exception) {
                _state.value = _state.value.copy(error = e.message ?: "Could not save attachment.")
            }
        }
    }

    fun sendVoice(bytes: ByteArray) {
        val current = _state.value
        if (current.coupleId == null || current.keyVersion == null || current.sending) return
        viewModelScope.launch {
            _state.value = current.copy(sending = true, error = null)
            try {
                sendMediaDescriptor(NativeMediaUploader.uploadBytes(bytes, "audio", "audio/mp4"), current, true)
            } catch (e: Exception) {
                _state.value = _state.value.copy(sending = false, error = e.message ?: "Could not send voice message.")
            }
        }
    }

    private suspend fun sendMediaDescriptor(
        descriptor: NativeMediaDescriptor,
        current: NativeChatState,
        voice: Boolean = false,
    ) {
        val coupleId = current.coupleId ?: error("No active space.")
        val keyVersion = current.keyVersion ?: error("No active key.")
        val clientMsgId = UUID.randomUUID().toString()
        val key = SyncHub.store.roomKey(keyVersion) ?: error("This device needs key approval before it can send.")
        val payload = JSONObject()
            .put("t", "media")
            .put("media", NativeMediaUploader.descriptorJson(descriptor).put("voice", voice))
            .put("sentAt", System.currentTimeMillis())
        val (nonce, ciphertext) = Crypto.encryptPayload(
            key,
            payload,
            Crypto.messageAad(coupleId, SyncHub.store.userId.orEmpty(), clientMsgId, keyVersion, "media"),
        )
        SyncHub.api.post(
            "/messages",
            JSONObject()
                .put("clientMsgId", clientMsgId)
                .put("deviceId", SyncHub.store.deviceId)
                .put("keyVersion", keyVersion)
                .put("kind", "media")
                .put("nonce", nonce)
                .put("ciphertext", ciphertext)
                .put("mediaIds", JSONArray().put(descriptor.id)),
        )
        load()
    }

    fun react(messageId: String, emoji: String) {
        val current = _state.value
        val mine = current.reactions.firstOrNull {
            it.messageId == messageId && it.userId == SyncHub.store.userId
        }
        viewModelScope.launch {
            try {
                if (mine != null && mine.emoji == emoji) {
                    SyncHub.api.delete("/messages/$messageId/reaction")
                    _state.value = _state.value.copy(
                        reactions = current.reactions.filterNot {
                            it.messageId == messageId && it.userId == SyncHub.store.userId
                        },
                    )
                } else {
                    val coupleId = current.coupleId ?: return@launch
                    val version = current.keyVersion ?: return@launch
                    val key = SyncHub.store.roomKey(version) ?: error("This device needs key approval.")
                    val aad = reactionAad(coupleId, messageId, SyncHub.store.userId.orEmpty(), version)
                    val (nonce, ciphertext) = Crypto.encryptPayload(key, JSONObject().put("emoji", emoji), aad)
                    val res = SyncHub.api.put(
                        "/messages/$messageId/reaction",
                        JSONObject().put("keyVersion", version).put("nonce", nonce).put("ciphertext", ciphertext),
                    )
                    val r = res.optJSONObject("reaction")?.let { decryptReaction(it, coupleId) }
                    val filtered = _state.value.reactions.filterNot {
                        it.messageId == messageId && it.userId == SyncHub.store.userId
                    }
                    if (r != null) _state.value = _state.value.copy(reactions = filtered + r)
                    else load()
                }
            } catch (e: Exception) {
                _state.value = _state.value.copy(error = e.message ?: "Could not update reaction.")
            }
        }
    }

    fun setDisappearingTtl(sec: Int) {
        viewModelScope.launch {
            try {
                SyncHub.api.patch("/couples/me", JSONObject().put("messageTtlSec", sec))
                _state.value = _state.value.copy(messageTtlSec = sec)
            } catch (e: Exception) {
                _state.value = _state.value.copy(error = e.message ?: "Could not update disappearing messages.")
            }
        }
    }

    fun saveToMemories(message: NativeChatMessage) {
        val current = _state.value
        val coupleId = current.coupleId ?: return
        val version = current.keyVersion ?: return
        val userId = SyncHub.store.userId ?: return
        viewModelScope.launch {
            try {
                val key = SyncHub.store.roomKey(version) ?: error("Approve this device first.")
                val type = when {
                    message.media != null && message.media.mime.startsWith("image/") -> "photo"
                    message.media != null && message.media.mime.startsWith("video/") -> "video"
                    message.media != null && message.media.mime.startsWith("audio/") -> "voice"
                    else -> "message"
                }
                val payload = JSONObject().put("v", 1)
                val textVal = message.sticker ?: message.text.takeIf { it.isNotBlank() && it != "Attachment" }
                if (textVal != null) payload.put("text", textVal)
                message.media?.let { payload.put("media", JSONArray().put(NativeMediaUploader.descriptorJson(it))) }
                payload.put("from", if (message.senderId == userId) "You" else current.partnerName)
                val clientMemoryId = UUID.randomUUID().toString()
                val aad = "couples-memory-v1|$coupleId|$userId|$clientMemoryId|$version|$type"
                val (nonce, ciphertext) = Crypto.encryptPayload(key, payload, aad)
                val body = JSONObject()
                    .put("clientMemoryId", clientMemoryId)
                    .put("type", type)
                    .put("eventDate", message.createdAt.take(10))
                    .put("keyVersion", version)
                    .put("nonce", nonce)
                    .put("ciphertext", ciphertext)
                message.media?.let { body.put("mediaIds", JSONArray().put(it.id)) }
                SyncHub.api.post("/memories", body)
                _state.value = _state.value.copy(note = "Saved to Our Memories ♥")
                delay(3000)
                _state.value = _state.value.copy(note = null)
            } catch (e: Exception) {
                _state.value = _state.value.copy(error = e.message ?: "Could not save to memories.")
            }
        }
    }

    fun markRead() {
        val last = _state.value.messages.lastOrNull()?.id ?: return
        viewModelScope.launch {
            try {
                SyncHub.api.put("/messages/read", JSONObject().put("upTo", last))
                _state.value = _state.value.copy(unread = 0)
            } catch (_: Exception) { /* transient */ }
        }
    }

    fun deleteMessage(messageId: String) {
        viewModelScope.launch {
            try {
                SyncHub.api.delete("/messages/$messageId")
                load()
            } catch (e: Exception) {
                _state.value = _state.value.copy(error = e.message ?: "Could not delete message.")
            }
        }
    }

    fun editMessage(message: NativeChatMessage, text: String) {
        val replacement = text.trim()
        if (replacement.isEmpty() || message.clientMsgId.isEmpty() || message.kind != "text") return
        viewModelScope.launch {
            try {
                val coupleId = _state.value.coupleId ?: error("No active space.")
                val key = SyncHub.store.roomKey(message.keyVersion) ?: error("This device needs key approval.")
                val payload = JSONObject().put("t", "text").put("text", replacement).put("sentAt", System.currentTimeMillis())
                val (nonce, ciphertext) = Crypto.encryptPayload(
                    key,
                    payload,
                    Crypto.messageAad(coupleId, SyncHub.store.userId.orEmpty(), message.clientMsgId, message.keyVersion, message.kind),
                )
                SyncHub.api.patch(
                    "/messages/${message.id}",
                    JSONObject().put("keyVersion", message.keyVersion).put("nonce", nonce).put("ciphertext", ciphertext),
                )
                load()
            } catch (e: Exception) {
                _state.value = _state.value.copy(error = e.message ?: "Could not edit message.")
            }
        }
    }

    fun togglePin(message: NativeChatMessage) {
        viewModelScope.launch {
            try {
                if (message.pinned) SyncHub.api.delete("/messages/${message.id}/pin")
                else SyncHub.api.put("/messages/${message.id}/pin")
                load()
            } catch (e: Exception) {
                _state.value = _state.value.copy(error = e.message ?: "Could not update pinned message.")
            }
        }
    }

    private suspend fun syncKeys() {
        val deviceId = SyncHub.store.deviceId ?: error("This device is not registered.")
        val secret = SyncHub.store.deviceSecret?.let(Crypto::unb64) ?: error("This device key is unavailable.")
        val response = SyncHub.api.get("/keys/envelopes?deviceId=$deviceId")
        val envelopes = response.getJSONArray("envelopes")
        for (index in 0 until envelopes.length()) {
            val envelope = envelopes.getJSONObject(index)
            val version = envelope.getInt("keyVersion")
            if (SyncHub.store.roomKey(version) != null) continue
            val key = Crypto.unwrapRoomKey(
                envelope.getString("nonce"),
                envelope.getString("ciphertext"),
                envelope.getString("senderPublicKey"),
                secret,
            ) ?: continue
            SyncHub.store.putRoomKey(version, Crypto.b64(key))
        }
    }

    private suspend fun loadReadState() {
        val read = SyncHub.api.get("/messages/read-state")
        _state.value = _state.value.copy(
            unread = read.optInt("unread", 0),
            partnerReadUpTo = read.optString("partner").takeIf { it.isNotBlank() && it != "null" },
            receiptsEnabled = read.optBoolean("receiptsEnabled", true),
        )
    }

    private fun reactionAad(coupleId: String, messageId: String, userId: String, keyVersion: Int) =
        "couples-reaction-v1|$coupleId|$messageId|$userId|$keyVersion"

    private fun decryptReactions(items: JSONArray, coupleId: String): List<NativeReaction> =
        (0 until items.length()).mapNotNull { decryptReaction(items.getJSONObject(it), coupleId) }

    private fun decryptReaction(item: JSONObject, coupleId: String): NativeReaction? {
        val messageId = item.optString("messageId").takeIf { it.isNotBlank() } ?: return null
        val userId = item.optString("userId").takeIf { it.isNotBlank() } ?: return null
        val keyVersion = item.optInt("keyVersion", -1)
        val key = SyncHub.store.roomKey(keyVersion) ?: return null
        val plain = Crypto.decryptRaw(
            key,
            item.optString("nonce"),
            item.optString("ciphertext"),
            reactionAad(coupleId, messageId, userId, keyVersion),
        ) ?: return null
        val emoji = runCatching { JSONObject(plain).optString("emoji") }.getOrNull()
            ?.takeIf { it in SpaceCore.REACTIONS } ?: return null
        return NativeReaction(messageId, userId, emoji, keyVersion, item.getString("nonce"), item.getString("ciphertext"))
    }

    private fun decryptMessages(items: JSONArray, coupleId: String): List<NativeChatMessage> =
        (0 until items.length()).mapNotNull { decryptMessage(items.getJSONObject(it), coupleId) }

    private fun decryptMessage(item: JSONObject, coupleId: String): NativeChatMessage? {
        if (item.optBoolean("deleted") || item.isNull("nonce") || item.isNull("ciphertext")) {
            return NativeChatMessage(
                id = item.getString("id"),
                senderId = item.getString("senderId"),
                text = "Message deleted",
                createdAt = item.getString("createdAt"),
                deleted = true,
            )
        }
        val clientMsgId = item.optString("clientMsgId").takeIf { it.isNotBlank() } ?: return null
        val keyVersion = item.optInt("keyVersion", -1)
        val key = SyncHub.store.roomKey(keyVersion) ?: return null
        val kind = item.optString("kind", "text")
        val plain = Crypto.decryptRaw(
            key,
            item.getString("nonce"),
            item.getString("ciphertext"),
            Crypto.messageAad(coupleId, item.getString("senderId"), clientMsgId, keyVersion, kind),
        ) ?: return null
        val payload = runCatching { JSONObject(plain) }.getOrNull() ?: return null
        val media = if (payload.optString("t") == "media") {
            val mediaJson = payload.optJSONObject("media") ?: return null
            NativeMediaDescriptor(
                id = mediaJson.getString("id"),
                key = mediaJson.getString("key"),
                mime = mediaJson.getString("mime"),
                size = mediaJson.getInt("size"),
            )
        } else null
        val sticker = payload.optString("sticker").takeIf { it in SpaceCore.STICKERS }
        val replyTo = payload.optString("replyTo").takeIf { it.isNotBlank() && it != "null" }
        val text = when {
            kind == "heart" -> "♥"
            sticker != null -> sticker
            else -> payload.optString("text").takeIf { it.isNotBlank() && it != "null" }
                ?: if (media != null) "Attachment" else return null
        }
        return NativeChatMessage(
            id = item.getString("id"),
            senderId = item.getString("senderId"),
            text = text,
            createdAt = item.getString("createdAt"),
            media = media,
            pinned = item.optBoolean("pinned", false),
            clientMsgId = clientMsgId,
            keyVersion = keyVersion,
            kind = kind,
            sticker = sticker,
            replyTo = replyTo,
            editedAt = item.optString("editedAt").takeIf { it.isNotBlank() && it != "null" },
            expiresAt = item.optString("expiresAt").takeIf { it.isNotBlank() && it != "null" },
        )
    }

    override fun onCleared() {
        typingStopJob?.cancel()
        socket?.off()
        socket?.disconnect()
        socket = null
        super.onCleared()
    }
}
