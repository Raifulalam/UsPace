package com.couples.wallpaper

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.os.Bundle
import android.view.MotionEvent
import android.view.View
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.UUID

private data class CanvasMeta(val id: String, val name: String, val favorite: Boolean)

private val STROKE_COLORS = listOf("#db2777", "#7c3aed", "#2563eb", "#059669", "#f59e0b", "#111827", "#ffffff")
private val BG_COLORS = listOf("#fff7fb", "#f3e8ff", "#e0f2fe", "#fde7f3", "#ffffff", "#0b1030")
private val BG_PATTERNS = listOf("none", "dots", "grid", "lines", "hearts")
private val STICKER_KINDS = listOf("heart" to "♥", "star" to "★", "flower" to "✿", "arrow" to "➜", "spark" to "✦")

class NativeCanvasActivity : ComponentActivity() {
    override fun onResume() {
        super.onResume()
        SyncHub.acquire(this)
    }

    override fun onPause() {
        SyncHub.release()
        super.onPause()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        SyncHub.init(applicationContext)
        setContent {
            var loading by remember { mutableStateOf(true) }
            var error by remember { mutableStateOf<String?>(null) }
            var info by remember { mutableStateOf<String?>(null) }
            var canvases by remember { mutableStateOf<List<CanvasMeta>>(emptyList()) }
            var selectedCanvasId by remember { mutableStateOf<String?>(null) }
            var coupleId by remember { mutableStateOf<String?>(null) }
            var keyVersion by remember { mutableStateOf<Int?>(null) }
            var partnerName by remember { mutableStateOf("Your partner") }

            var tool by remember { mutableStateOf("pen") } // pen | brush | eraser | text | sticker
            var strokeColor by remember { mutableStateOf("#db2777") }
            var brushSize by remember { mutableFloatStateOf(6f) }
            var stickerKind by remember { mutableStateOf("heart") }
            var refresh by remember { mutableIntStateOf(0) }
            var partnerDrawing by remember { mutableStateOf(false) }

            var confirmClear by remember { mutableStateOf(false) }
            var confirmDelete by remember { mutableStateOf(false) }
            var textPromptPos by remember { mutableStateOf<Pair<Int, Int>?>(null) }
            var textInput by remember { mutableStateOf("") }
            val redoStack = remember { mutableStateListOf<String>() }
            val scope = rememberCoroutineScope()

            fun renderSceneToPng(): ByteArray {
                val bmp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888)
                val c = Canvas(bmp)
                CanvasRenderer().drawScene(c, W, H, SyncHub.scene, emptyList())
                val out = ByteArrayOutputStream()
                bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
                bmp.recycle()
                return out.toByteArray()
            }

            val exportPngLauncher = rememberLauncherForActivityResult(
                ActivityResultContracts.CreateDocument("image/png"),
            ) { uri ->
                if (uri != null) scope.launch {
                    runCatching {
                        val bytes = renderSceneToPng()
                        contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                            ?: error("Could not open destination.")
                        info = "PNG exported."
                    }.onFailure { error = it.message ?: "Could not export PNG." }
                }
            }

            suspend fun loadCanvases() {
                val items = SyncHub.api.get("/canvases").getJSONArray("canvases")
                canvases = (0 until items.length()).mapIndexed { idx, _ ->
                    val c = items.getJSONObject(idx)
                    CanvasMeta(
                        id = c.getString("id"),
                        name = c.optString("name").takeIf { it.isNotBlank() && it != "null" } ?: "Canvas ${idx + 1}",
                        favorite = c.optBoolean("favorite", false),
                    )
                }
                if (selectedCanvasId == null || canvases.none { it.id == selectedCanvasId }) {
                    selectedCanvasId = canvases.lastOrNull()?.id
                    selectedCanvasId?.let { SyncHub.selectCanvas(it) }
                }
                val couple = SyncHub.api.get("/couples/me").getJSONObject("couple")
                coupleId = couple.getString("id")
                keyVersion = couple.getInt("keyVersion")
                val myId = SyncHub.store.userId
                val members = couple.optJSONArray("members") ?: JSONArray()
                for (i in 0 until members.length()) {
                    val m = members.getJSONObject(i)
                    if (m.optString("id") != myId) {
                        partnerName = m.optString("displayName").takeIf { it.isNotBlank() && it != "null" }
                            ?: m.optString("username", "Your partner")
                    }
                }
            }

            suspend fun saveOp(payload: JSONObject) {
                val canvasId = selectedCanvasId ?: throw IllegalStateException("Start a canvas first.")
                val roomId = coupleId ?: throw IllegalStateException("No active shared space.")
                val version = keyVersion ?: throw IllegalStateException("Room key is not ready.")
                val senderId = SyncHub.store.userId ?: throw IllegalStateException("Sign in again to continue.")
                val deviceId = SyncHub.store.deviceId ?: throw IllegalStateException("This device is not registered.")
                val key = SyncHub.store.roomKey(version) ?: throw IllegalStateException("Approve this device before drawing.")
                val t = payload.optString("t")
                if (t != "undo" && t != "redo") redoStack.clear()
                val clientOpId = UUID.randomUUID().toString()
                val aad = "couples-canvas-op-v1|$roomId|$canvasId|$senderId|$clientOpId|$version"
                val (nonce, ciphertext) = Crypto.encryptPayload(key, payload, aad)
                SyncHub.api.post(
                    "/canvases/$canvasId/ops",
                    JSONObject()
                        .put("clientOpId", clientOpId)
                        .put("deviceId", deviceId)
                        .put("keyVersion", version)
                        .put("nonce", nonce)
                        .put("ciphertext", ciphertext),
                )
            }

            LaunchedEffect(Unit) {
                runCatching { loadCanvases() }.onFailure { error = it.message ?: "Could not load canvases." }
                loading = false
            }

            LaunchedEffect(Unit) {
                while (true) {
                    delay(400)
                    refresh = SyncHub.version.toInt()
                    val now = System.currentTimeMillis()
                    val myId = SyncHub.store.userId
                    partnerDrawing = SyncHub.live.values.any { it.senderId != myId && now - it.lastAt < 1800 }
                }
            }

            val currentCanvas = canvases.firstOrNull { it.id == selectedCanvasId }
            val currentBgColorHex = "#" + "%06x".format(SyncHub.scene.bg.color and 0xFFFFFF)

            com.couples.wallpaper.ui.UsPaceTheme {
                Column(
                    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Shared canvas", style = MaterialTheme.typography.headlineSmall)
                        Text(
                            if (partnerDrawing) "💜 $partnerName is drawing…" else "End-to-end encrypted",
                            style = MaterialTheme.typography.labelSmall,
                        )
                    }

                    // Canvas selector + actions
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        canvases.forEach { canvas ->
                            val label = (if (canvas.favorite) "★ " else "") + canvas.name
                            if (selectedCanvasId == canvas.id) {
                                Button(onClick = { selectedCanvasId = canvas.id; SyncHub.selectCanvas(canvas.id); redoStack.clear() }) { Text(label) }
                            } else {
                                OutlinedButton(onClick = { selectedCanvasId = canvas.id; SyncHub.selectCanvas(canvas.id); redoStack.clear() }) { Text(label) }
                            }
                        }
                        OutlinedButton(onClick = {
                            scope.launch {
                                runCatching {
                                    SyncHub.api.post("/canvases", JSONObject())
                                    SyncHub.followNewestCanvas()
                                    selectedCanvasId = null
                                    loadCanvases()
                                }.onFailure { error = it.message ?: "Could not start a canvas." }
                            }
                        }) { Text("+ New") }
                    }

                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        OutlinedButton(onClick = {
                            val c = currentCanvas ?: return@OutlinedButton
                            scope.launch {
                                runCatching {
                                    SyncHub.api.patch("/canvases/${c.id}", JSONObject().put("favorite", !c.favorite))
                                    loadCanvases()
                                }.onFailure { error = it.message ?: "Could not update favorite." }
                            }
                        }) { Text(if (currentCanvas?.favorite == true) "★ Favorited" else "☆ Favorite") }
                        OutlinedButton(onClick = { exportPngLauncher.launch("our-drawing.png") }) { Text("Export PNG") }
                        OutlinedButton(onClick = {
                            val cid = selectedCanvasId ?: return@OutlinedButton
                            val rid = coupleId ?: return@OutlinedButton
                            val ver = keyVersion ?: return@OutlinedButton
                            val uid = SyncHub.store.userId ?: return@OutlinedButton
                            scope.launch {
                                info = "Saving to Our Memories…"
                                runCatching {
                                    val key = SyncHub.store.roomKey(ver) ?: error("Approve this device first.")
                                    val png = renderSceneToPng()
                                    val desc = NativeMediaUploader.uploadBytes(png, "image", "image/png")
                                    val memId = UUID.randomUUID().toString()
                                    val payload = JSONObject().put("v", 1).put("title", "Our drawing")
                                        .put("media", JSONArray().put(NativeMediaUploader.descriptorJson(desc)))
                                    val (nonce, ciphertext) = Crypto.encryptPayload(key, payload, "couples-memory-v1|$rid|$uid|$memId|$ver|drawing")
                                    SyncHub.api.post(
                                        "/memories",
                                        JSONObject()
                                            .put("clientMemoryId", memId)
                                            .put("type", "drawing")
                                            .put("eventDate", java.time.LocalDate.now().toString())
                                            .put("canvasId", cid)
                                            .put("keyVersion", ver)
                                            .put("nonce", nonce)
                                            .put("ciphertext", ciphertext)
                                            .put("mediaIds", JSONArray().put(desc.id)),
                                    )
                                    info = "Saved to Our Memories ♥"
                                }.onFailure { info = null; error = it.message ?: "Could not save to memories." }
                            }
                        }) { Text("Save to Memories") }
                        OutlinedButton(onClick = { confirmDelete = true }, enabled = selectedCanvasId != null) { Text("Delete") }
                    }

                    // Drawing canvas view
                    AndroidView(
                        modifier = Modifier.fillMaxWidth().height(360.dp).border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(16.dp)),
                        factory = { context ->
                            CanvasEditorView(
                                context = context,
                                onStroke = { points ->
                                    scope.launch {
                                        runCatching {
                                            val payload = JSONObject()
                                                .put("t", "stroke")
                                                .put("id", UUID.randomUUID().toString())
                                                .put("tool", tool)
                                                .put("color", strokeColor)
                                                .put("size", brushSize.toInt())
                                                .put("pts", JSONArray(points.toList()))
                                            saveOp(payload)
                                            error = null
                                        }.onFailure { error = it.message ?: "Could not save drawing." }
                                    }
                                },
                                onTap = { x, y ->
                                    if (tool == "text") {
                                        textPromptPos = x to y
                                    } else if (tool == "sticker") {
                                        scope.launch {
                                            runCatching {
                                                val payload = JSONObject()
                                                    .put("t", "sticker")
                                                    .put("id", UUID.randomUUID().toString())
                                                    .put("kind", stickerKind)
                                                    .put("x", x)
                                                    .put("y", y)
                                                    .put("color", strokeColor)
                                                    .put("size", 24 + brushSize.toInt() * 4)
                                                    .put("rot", 0)
                                                saveOp(payload)
                                            }.onFailure { error = it.message ?: "Could not place sticker." }
                                        }
                                    }
                                },
                            )
                        },
                        update = { view ->
                            view.tool = tool
                            view.strokeColorInt = Color.parseColor(strokeColor)
                            view.brushSize = brushSize
                            if (refresh >= 0) view.invalidate()
                        },
                    )

                    // Tools row
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("pen" to "Pen", "brush" to "Brush", "eraser" to "Eraser", "text" to "Text").forEach { (id, label) ->
                            if (tool == id) Button(onClick = { tool = id }) { Text(label) }
                            else OutlinedButton(onClick = { tool = id }) { Text(label) }
                        }
                        STICKER_KINDS.forEach { (id, glyph) ->
                            val selected = tool == "sticker" && stickerKind == id
                            if (selected) Button(onClick = { tool = "sticker"; stickerKind = id }) { Text(glyph) }
                            else OutlinedButton(onClick = { tool = "sticker"; stickerKind = id }) { Text(glyph) }
                        }
                    }

                    // Undo / Redo / Clear
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        OutlinedButton(onClick = {
                            val userId = SyncHub.store.userId
                            val own = SyncHub.scene.visible.lastOrNull { it.senderId == userId && drawableId(it.op) != null }
                            val target = own?.let { drawableId(it.op) }
                            if (target == null) error = "Nothing from you to undo."
                            else scope.launch {
                                runCatching {
                                    redoStack.add(target)
                                    saveOp(JSONObject().put("t", "undo").put("target", target))
                                }.onFailure { error = it.message ?: "Could not undo." }
                            }
                        }) { Text("Undo") }
                        OutlinedButton(
                            onClick = {
                                val hidden = SyncHub.scene.hidden.mapNotNull { drawableId(it.op) }.toSet()
                                val target = redoStack.lastOrNull { it in hidden }
                                if (target != null) {
                                    redoStack.remove(target)
                                    scope.launch {
                                        runCatching { saveOp(JSONObject().put("t", "redo").put("target", target)) }
                                            .onFailure { error = it.message ?: "Could not redo." }
                                    }
                                }
                            },
                            enabled = redoStack.isNotEmpty(),
                        ) { Text("Redo") }
                        OutlinedButton(onClick = { confirmClear = true }) { Text("Clear") }
                    }

                    // Color palette + brush size
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        STROKE_COLORS.forEach { hex ->
                            val selected = strokeColor.equals(hex, ignoreCase = true)
                            Box(
                                Modifier
                                    .size(if (selected) 32.dp else 26.dp)
                                    .clip(CircleShape)
                                    .background(androidx.compose.ui.graphics.Color(Color.parseColor(hex)))
                                    .border(if (selected) 3.dp else 1.dp, MaterialTheme.colorScheme.onSurface, CircleShape)
                                    .clickable { strokeColor = hex },
                            )
                        }
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Size: ${brushSize.toInt()}", style = MaterialTheme.typography.labelMedium)
                        Slider(value = brushSize, onValueChange = { brushSize = it }, valueRange = 2f..40f, modifier = Modifier.weight(1f))
                    }

                    // Background color + pattern
                    Row(Modifier.horizontalScroll(rememberScrollState()), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Bg:", style = MaterialTheme.typography.labelMedium)
                        BG_COLORS.forEach { hex ->
                            Box(
                                Modifier
                                    .size(26.dp)
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(androidx.compose.ui.graphics.Color(Color.parseColor(hex)))
                                    .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(6.dp))
                                    .clickable {
                                        scope.launch {
                                            runCatching { saveOp(JSONObject().put("t", "bg").put("color", hex).put("pattern", SyncHub.scene.bg.pattern)) }
                                                .onFailure { error = it.message ?: "Could not change background." }
                                        }
                                    },
                            )
                        }
                        BG_PATTERNS.forEach { pat ->
                            if (SyncHub.scene.bg.pattern == pat) {
                                Button(onClick = {}) { Text(pat) }
                            } else {
                                OutlinedButton(onClick = {
                                    scope.launch {
                                        runCatching { saveOp(JSONObject().put("t", "bg").put("color", currentBgColorHex).put("pattern", pat)) }
                                            .onFailure { error = it.message ?: "Could not change pattern." }
                                    }
                                }) { Text(pat) }
                            }
                        }
                    }

                    info?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                    if (loading) Text("Loading canvases…")
                }
            }

            textPromptPos?.let { (tx, ty) ->
                AlertDialog(
                    onDismissRequest = { textPromptPos = null; textInput = "" },
                    title = { Text("Add text to canvas") },
                    text = {
                        OutlinedTextField(
                            value = textInput,
                            onValueChange = { if (it.length <= 280) textInput = it },
                            label = { Text("Your text") },
                            modifier = Modifier.fillMaxWidth(),
                        )
                    },
                    confirmButton = {
                        TextButton(
                            onClick = {
                                val txt = textInput.trim()
                                textPromptPos = null
                                textInput = ""
                                if (txt.isNotEmpty()) {
                                    scope.launch {
                                        runCatching {
                                            val payload = JSONObject()
                                                .put("t", "text")
                                                .put("id", UUID.randomUUID().toString())
                                                .put("text", txt)
                                                .put("x", tx)
                                                .put("y", ty)
                                                .put("color", strokeColor)
                                                .put("size", 10 + brushSize.toInt() * 2)
                                            saveOp(payload)
                                        }.onFailure { error = it.message ?: "Could not add text." }
                                    }
                                }
                            },
                            enabled = textInput.isNotBlank(),
                        ) { Text("Place") }
                    },
                    dismissButton = {
                        TextButton(onClick = { textPromptPos = null; textInput = "" }) { Text("Cancel") }
                    },
                )
            }

            if (confirmClear) {
                AlertDialog(
                    onDismissRequest = { confirmClear = false },
                    title = { Text("Clear shared canvas?") },
                    text = { Text("This removes the current picture for both of you and cannot be undone.") },
                    confirmButton = {
                        TextButton(onClick = {
                            confirmClear = false
                            scope.launch {
                                runCatching { saveOp(JSONObject().put("t", "clear")) }
                                    .onFailure { error = it.message ?: "Could not clear canvas." }
                            }
                        }) { Text("Clear") }
                    },
                    dismissButton = { TextButton(onClick = { confirmClear = false }) { Text("Cancel") } },
                )
            }

            if (confirmDelete) {
                AlertDialog(
                    onDismissRequest = { confirmDelete = false },
                    title = { Text("Delete this canvas?") },
                    text = { Text("This removes the canvas for both of you.") },
                    confirmButton = {
                        TextButton(onClick = {
                            confirmDelete = false
                            val cid = selectedCanvasId ?: return@TextButton
                            scope.launch {
                                runCatching {
                                    SyncHub.api.delete("/canvases/$cid")
                                    selectedCanvasId = null
                                    loadCanvases()
                                }.onFailure { error = it.message ?: "Could not delete canvas." }
                            }
                        }) { Text("Delete") }
                    },
                    dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Cancel") } },
                )
            }
        }
    }
}

private class CanvasEditorView(
    context: android.content.Context,
    private val onStroke: (IntArray) -> Unit,
    private val onTap: (Int, Int) -> Unit,
) : View(context) {
    private val renderer = CanvasRenderer()
    private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(219, 39, 119)
        strokeWidth = 6f
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val activePoints = ArrayList<Int>(256)
    var tool: String = "pen"
    var strokeColorInt: Int = Color.rgb(219, 39, 119)
    var brushSize: Float = 6f

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        renderer.drawScene(canvas, width, height, SyncHub.scene, SyncHub.live.values)
        if (activePoints.size >= 4) {
            canvas.save()
            canvas.scale(width.toFloat() / W, height.toFloat() / H)
            if (tool == "eraser") {
                strokePaint.color = 0x73A0A0B0
                strokePaint.strokeWidth = brushSize * 3f
            } else {
                strokePaint.color = strokeColorInt
                strokePaint.strokeWidth = if (tool == "brush") brushSize * 1.8f else brushSize
            }
            val path = Path().apply {
                moveTo(activePoints[0].toFloat(), activePoints[1].toFloat())
                for (i in 2 until activePoints.size step 2) lineTo(activePoints[i].toFloat(), activePoints[i + 1].toFloat())
            }
            canvas.drawPath(path, strokePaint)
            canvas.restore()
        }
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (width <= 0 || height <= 0) return false
        val x = (event.x * W / width).toInt().coerceIn(-50, W + 50)
        val y = (event.y * H / height).toInt().coerceIn(-50, H + 50)
        if (tool == "text" || tool == "sticker") {
            if (event.actionMasked == MotionEvent.ACTION_UP) {
                onTap(x, y)
                performClick()
            }
            return true
        }
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                activePoints.clear(); activePoints.add(x); activePoints.add(y); invalidate(); return true
            }
            MotionEvent.ACTION_MOVE -> {
                for (i in 0 until event.historySize) {
                    activePoints.add((event.getHistoricalX(i) * W / width).toInt().coerceIn(-50, W + 50))
                    activePoints.add((event.getHistoricalY(i) * H / height).toInt().coerceIn(-50, H + 50))
                }
                activePoints.add(x); activePoints.add(y)
                if (activePoints.size > MAX_STROKE_COORDS) activePoints.subList(MAX_STROKE_COORDS, activePoints.size).clear()
                invalidate(); return true
            }
            MotionEvent.ACTION_UP -> {
                activePoints.add(x); activePoints.add(y)
                val points = activePoints.toIntArray()
                activePoints.clear(); invalidate()
                if (points.size >= 4) onStroke(points)
                performClick(); return true
            }
            MotionEvent.ACTION_CANCEL -> { activePoints.clear(); invalidate(); return true }
        }
        return true
    }

    override fun performClick(): Boolean { super.performClick(); return true }
}
