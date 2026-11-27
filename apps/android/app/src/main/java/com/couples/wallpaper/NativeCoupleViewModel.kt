package com.couples.wallpaper

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

data class NativeInvitation(
    val id: String,
    val status: String,
    val expiresAt: String?,
    val inviteeName: String?,
    val inviteeUsername: String?,
)

data class NativeMember(
    val id: String,
    val displayName: String,
    val username: String,
)

data class NativeCoupleDevice(
    val id: String,
    val label: String,
    val isMine: Boolean,
    val hasKey: Boolean,
    val publicKey: String,
)

data class NativeCoupleState(
    val loading: Boolean = true,
    val busy: Boolean = false,
    val coupleId: String? = null,
    val coupleName: String = "Our Space",
    val coupleStatus: String? = null,
    val theme: String = "lavender",
    val anniversaryDate: String? = null,
    val keyVersion: Int = 1,
    val members: List<NativeMember> = emptyList(),
    val devices: List<NativeCoupleDevice> = emptyList(),
    val haveCurrentKey: Boolean = false,
    val hasBackup: Boolean? = null,
    val unreadCount: Int = 0,
    val invitations: List<NativeInvitation> = emptyList(),
    val waitingForInvitation: Boolean = false,
    val issuedCode: String? = null,
    val generatedRecoveryKey: String? = null,
    val error: String? = null,
)

class NativeCoupleViewModel : ViewModel() {
    private val _state = MutableStateFlow(NativeCoupleState())
    val state: StateFlow<NativeCoupleState> = _state.asStateFlow()

    fun load() {
        viewModelScope.launch {
            try {
                val couple = try {
                    SyncHub.api.get("/couples/me").getJSONObject("couple")
                } catch (e: ApiException) {
                    if (e.status == 404) null else throw e
                }
                if (couple == null) {
                    val incoming = SyncHub.api.get("/invitations/mine").getJSONArray("invitations")
                    _state.value = NativeCoupleState(
                        loading = false,
                        waitingForInvitation = incoming.length() > 0,
                    )
                    return@launch
                }

                val coupleId = couple.getString("id")
                val coupleName = couple.optString("name", "Our Space")
                val coupleStatus = couple.optString("status")
                val theme = couple.optString("theme", "lavender")
                SyncHub.store.coupleTheme = theme
                val anniversaryDate = couple.optString("anniversaryDate")
                    .takeIf { it.isNotBlank() && it != "null" }
                val keyVersion = couple.optInt("keyVersion", 1)
                val membersArr = couple.optJSONArray("members") ?: JSONArray()
                val members = (0 until membersArr.length()).map { idx ->
                    val m = membersArr.getJSONObject(idx)
                    NativeMember(
                        id = m.getString("id"),
                        displayName = m.optString("displayName").takeIf { it.isNotBlank() && it != "null" }
                            ?: m.optString("username", "Partner"),
                        username = m.optString("username", ""),
                    )
                }

                if (coupleStatus != "active") {
                    _state.value = _state.value.copy(
                        loading = false,
                        coupleId = coupleId,
                        coupleName = coupleName,
                        coupleStatus = coupleStatus,
                        theme = theme,
                        anniversaryDate = anniversaryDate,
                        keyVersion = keyVersion,
                        members = members,
                        waitingForInvitation = false,
                        invitations = if (coupleStatus == "pending") {
                            invitations(SyncHub.api.get("/couples/me/invitations").getJSONArray("invitations"))
                        } else emptyList(),
                        error = null,
                    )
                    return@launch
                }

                // Active space: sync room keys and bootstrap first key if needed
                syncEnvelopes()
                var devices = fetchCoupleDevices()
                var haveCurrent = SyncHub.store.roomKey(keyVersion) != null
                var generatedRecovery: String? = _state.value.generatedRecoveryKey

                if (!haveCurrent && devices.none { it.hasKey } && shouldBootstrapFirstKey(members, devices)) {
                    val myDeviceId = SyncHub.store.deviceId
                    val myPub = SyncHub.store.devicePub?.let(Crypto::unb64)
                    val mySecret = SyncHub.store.deviceSecret?.let(Crypto::unb64)
                    if (myDeviceId != null && myPub != null && mySecret != null) {
                        val freshKey = Crypto.newRoomKey()
                        val (nonce, ciphertext) = Crypto.wrapRoomKey(freshKey, myPub, mySecret)
                        val envelopes = JSONArray().put(
                            JSONObject()
                                .put("keyVersion", keyVersion)
                                .put("deviceId", myDeviceId)
                                .put("nonce", nonce)
                                .put("ciphertext", ciphertext),
                        )
                        SyncHub.api.put(
                            "/keys/envelopes",
                            JSONObject().put("senderDeviceId", myDeviceId).put("envelopes", envelopes),
                        )
                        SyncHub.store.putRoomKey(keyVersion, Crypto.b64(freshKey))
                        haveCurrent = true
                        devices = fetchCoupleDevices()
                        generatedRecovery = createRecoveryInternal()
                    }
                }

                val hasBackup = if (haveCurrent) {
                    try {
                        SyncHub.api.get("/keys/recovery")
                        true
                    } catch (e: ApiException) {
                        if (e.status == 404) false else null
                    }
                } else null

                val unread = if (haveCurrent) {
                    runCatching { SyncHub.api.get("/messages/read-state").optInt("unread", 0) }.getOrDefault(0)
                } else 0

                _state.value = _state.value.copy(
                    loading = false,
                    coupleId = coupleId,
                    coupleName = coupleName,
                    coupleStatus = coupleStatus,
                    theme = theme,
                    anniversaryDate = anniversaryDate,
                    keyVersion = keyVersion,
                    members = members,
                    devices = devices,
                    haveCurrentKey = haveCurrent,
                    hasBackup = hasBackup,
                    unreadCount = unread,
                    waitingForInvitation = false,
                    invitations = emptyList(),
                    generatedRecoveryKey = generatedRecovery,
                    error = null,
                )
            } catch (e: Exception) {
                _state.value = _state.value.copy(loading = false, error = e.message ?: "Could not load your space.")
            }
        }
    }

    private fun shouldBootstrapFirstKey(members: List<NativeMember>, devices: List<NativeCoupleDevice>): Boolean {
        val myId = SyncHub.store.userId ?: return false
        val myDeviceId = SyncHub.store.deviceId ?: return false
        val leaderId = members.map { it.id }.minOrNull() ?: return false
        if (leaderId != myId) return false
        val earliestMine = devices.firstOrNull { it.isMine }?.id
        return earliestMine == myDeviceId
    }

    private suspend fun fetchCoupleDevices(): List<NativeCoupleDevice> {
        val arr = SyncHub.api.get("/keys/couple-devices").getJSONArray("devices")
        return (0 until arr.length()).map { i ->
            val d = arr.getJSONObject(i)
            NativeCoupleDevice(
                id = d.getString("id"),
                label = d.optString("label", "Device"),
                isMine = d.optBoolean("isMine"),
                hasKey = d.optBoolean("hasKey"),
                publicKey = d.getString("publicKey"),
            )
        }
    }

    private suspend fun syncEnvelopes() {
        val deviceId = SyncHub.store.deviceId ?: return
        val secret = SyncHub.store.deviceSecret?.let(Crypto::unb64) ?: return
        val envelopes = SyncHub.api.get("/keys/envelopes?deviceId=$deviceId").getJSONArray("envelopes")
        for (i in 0 until envelopes.length()) {
            val e = envelopes.getJSONObject(i)
            val version = e.getInt("keyVersion")
            if (SyncHub.store.roomKey(version) != null) continue
            Crypto.unwrapRoomKey(
                e.getString("nonce"),
                e.getString("ciphertext"),
                e.getString("senderPublicKey"),
                secret,
            )?.let { SyncHub.store.putRoomKey(version, Crypto.b64(it)) }
        }
    }

    private suspend fun createRecoveryInternal(): String {
        val recoveryKey = Crypto.newRecoveryKey()
        val userId = SyncHub.store.userId ?: error("Sign in again.")
        val (nonce, ciphertext) = Crypto.createRecoveryBlob(recoveryKey, SyncHub.store.roomKeys(), userId)
        SyncHub.api.put(
            "/keys/recovery",
            JSONObject().put("version", 1).put("nonce", nonce).put("ciphertext", ciphertext),
        )
        return Crypto.formatRecoveryKey(recoveryKey)
    }

    fun createRecoveryKey() = runAction {
        val formatted = createRecoveryInternal()
        _state.value = _state.value.copy(generatedRecoveryKey = formatted, hasBackup = true)
        JSONObject()
    }

    fun dismissRecoveryKey() {
        _state.value = _state.value.copy(generatedRecoveryKey = null)
    }

    fun restoreWithRecoveryKey(input: String) = runAction {
        val userId = SyncHub.store.userId ?: error("Sign in again.")
        val blob = SyncHub.api.get("/keys/recovery")
        val restored = Crypto.openRecoveryBlob(
            Crypto.parseRecoveryKey(input),
            blob.getString("nonce"),
            blob.getString("ciphertext"),
            userId,
        )
        restored.forEach { (version, key) -> SyncHub.store.putRoomKey(version, key) }
        SyncHub.restart()
        JSONObject()
    }

    fun approveDevice(target: NativeCoupleDevice) = runAction {
        val senderDeviceId = SyncHub.store.deviceId ?: error("This device is not registered.")
        val secret = SyncHub.store.deviceSecret?.let(Crypto::unb64) ?: error("Device secret is unavailable.")
        val envelopes = JSONArray()
        SyncHub.store.roomKeys().forEach { (version, keyText) ->
            val (nonce, ciphertext) = Crypto.wrapRoomKey(
                Crypto.unb64(keyText),
                Crypto.unb64(target.publicKey),
                secret,
            )
            envelopes.put(
                JSONObject()
                    .put("keyVersion", version)
                    .put("deviceId", target.id)
                    .put("nonce", nonce)
                    .put("ciphertext", ciphertext),
            )
        }
        require(envelopes.length() > 0) { "This device does not hold any room keys to share." }
        SyncHub.api.put(
            "/keys/envelopes",
            JSONObject().put("senderDeviceId", senderDeviceId).put("envelopes", envelopes),
        )
    }

    fun revokeOwnDevice(target: NativeCoupleDevice) = runAction {
        val before = SyncHub.api.get("/keys/couple-devices")
        val oldVersion = before.getInt("keyVersion")
        val oldKey = SyncHub.store.roomKey(oldVersion) ?: error("This device does not hold the current room key.")
        val deviceId = SyncHub.store.deviceId ?: error("This device is not registered.")
        val secret = SyncHub.store.deviceSecret?.let(Crypto::unb64) ?: error("Device secret is unavailable.")
        val deviceList = before.getJSONArray("devices")
        val trusted = (0 until deviceList.length()).map { deviceList.getJSONObject(it) }
            .filter { it.optBoolean("hasKey") && it.getString("id") != target.id }
        val deleted = SyncHub.api.delete("/devices/${target.id}")
        val newVersion = deleted.optInt("keyVersion", 0)
        if (newVersion > 0 && trusted.isNotEmpty()) {
            val freshKey = Crypto.newRoomKey()
            val envelopes = JSONArray()
            trusted.forEach { device ->
                val (nonce, ciphertext) = Crypto.wrapRoomKey(
                    freshKey,
                    Crypto.unb64(device.getString("publicKey")),
                    secret,
                )
                envelopes.put(
                    JSONObject()
                        .put("keyVersion", newVersion)
                        .put("deviceId", device.getString("id"))
                        .put("nonce", nonce)
                        .put("ciphertext", ciphertext),
                )
            }
            SyncHub.api.put(
                "/keys/envelopes",
                JSONObject().put("senderDeviceId", deviceId).put("envelopes", envelopes),
            )
            SyncHub.store.putRoomKey(oldVersion, Crypto.b64(oldKey))
            SyncHub.store.putRoomKey(newVersion, Crypto.b64(freshKey))
            SyncHub.restart()
        }
        JSONObject()
    }

    fun create(name: String) = runAction {
        SyncHub.api.post("/couples", JSONObject().put("name", name.trim()))
    }

    fun accept(code: String) = runAction {
        SyncHub.api.post("/invitations/accept", JSONObject().put("code", code.trim()))
    }

    fun issueInvite() = viewModelScope.launch {
        runCatching {
            SyncHub.api.post("/couples/me/invitations").getString("code")
        }.onSuccess { code ->
            _state.value = _state.value.copy(issuedCode = code, error = null)
            load()
        }.onFailure { error ->
            _state.value = _state.value.copy(error = error.message ?: "Could not create an invitation.")
        }
    }

    fun confirm(id: String) = runAction {
        SyncHub.api.post("/couples/me/invitations/$id/confirm")
    }

    fun reject(id: String) = runAction {
        SyncHub.api.post("/couples/me/invitations/$id/reject")
    }

    fun revoke(id: String) = runAction {
        SyncHub.api.delete("/couples/me/invitations/$id")
    }

    fun leave() = runAction {
        SyncHub.api.post("/couples/me/leave")
    }

    private fun runAction(action: suspend () -> JSONObject) = viewModelScope.launch {
        _state.value = _state.value.copy(busy = true, error = null)
        runCatching { action() }
            .onSuccess {
                _state.value = _state.value.copy(busy = false)
                load()
            }
            .onFailure { error ->
                _state.value = _state.value.copy(busy = false, error = error.message ?: "That action could not be completed.")
            }
    }

    private fun invitations(items: JSONArray): List<NativeInvitation> =
        (0 until items.length()).map { index ->
            val item = items.getJSONObject(index)
            val invitee = item.optJSONObject("invitee")
            NativeInvitation(
                id = item.getString("id"),
                status = item.optString("status"),
                expiresAt = item.optString("expiresAt").takeIf { it.isNotBlank() },
                inviteeName = invitee?.optString("displayName"),
                inviteeUsername = invitee?.optString("username"),
            )
        }
}
