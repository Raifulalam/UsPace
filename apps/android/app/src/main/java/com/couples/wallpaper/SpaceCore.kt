package com.couples.wallpaper

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToLong

data class AnniversaryInfo(
    val upcoming: Boolean,
    val daysTogether: Long,
    val daysToNext: Long,
    val years: Int,
    val isToday: Boolean,
    val nextDate: String,
)

data class TtlOption(val sec: Int, val label: String)

object SpaceCore {
    val TTL_OPTIONS = listOf(
        TtlOption(0, "Off"),
        TtlOption(3600, "1 hour"),
        TtlOption(86400, "24 hours"),
        TtlOption(604800, "7 days"),
        TtlOption(2592000, "30 days"),
    )

    val REACTIONS = listOf("👍", "❤️", "😂", "😮", "😢", "🔥")
    val STICKERS = listOf("💜", "🥰", "😘", "🤗", "😍", "🎉", "✨", "🌹", "🍕", "🎶", "🏖️", "🌙")

    fun anniversaryInfo(dateStr: String?, today: LocalDate = LocalDate.now()): AnniversaryInfo? {
        if (dateStr.isNullOrBlank()) return null
        val start = runCatching { LocalDate.parse(dateStr.take(10)) }.getOrNull() ?: return null
        if (start.isAfter(today)) {
            return AnniversaryInfo(
                upcoming = true,
                daysTogether = ChronoUnit.DAYS.between(start, today),
                daysToNext = ChronoUnit.DAYS.between(today, start),
                years = 0,
                isToday = false,
                nextDate = start.toString(),
            )
        }
        fun anniversaryFor(year: Int): LocalDate {
            val day = if (start.monthValue == 2 && start.dayOfMonth == 29 && !java.time.Year.isLeap(year.toLong())) 28 else start.dayOfMonth
            return LocalDate.of(year, start.monthValue, day)
        }
        var year = today.year
        var next = anniversaryFor(year)
        if (next.isBefore(today)) {
            year += 1
            next = anniversaryFor(year)
        }
        return AnniversaryInfo(
            upcoming = false,
            daysTogether = ChronoUnit.DAYS.between(start, today),
            daysToNext = ChronoUnit.DAYS.between(today, next),
            years = year - start.year,
            isToday = next == today,
            nextDate = next.toString(),
        )
    }

    fun ordinal(n: Int): String = when {
        n % 100 in 11..13 -> "th"
        n % 10 == 1 -> "st"
        n % 10 == 2 -> "nd"
        n % 10 == 3 -> "rd"
        else -> "th"
    }

    fun initialsOf(name: String?): String {
        val words = name.orEmpty().trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (words.isEmpty()) return "?"
        val first = words.first().take(1).uppercase(Locale.getDefault())
        return if (words.size == 1) first else first + words.last().take(1).uppercase(Locale.getDefault())
    }

    fun hueOf(str: String): Float {
        var h = 0L
        for (ch in str) {
            h = ((h * 31L) + ch.code.toLong()) and 0xFFFFFFFFL
        }
        return (h % 360L).toFloat()
    }

    fun formatRelative(isoString: String?, nowMs: Long = System.currentTimeMillis()): String {
        val thenMs = runCatching { Instant.parse(isoString).toEpochMilli() }.getOrNull() ?: return ""
        val s = max(0L, ((nowMs - thenMs) / 1000.0).roundToLong())
        if (s < 45) return "just now"
        val m = (s / 60.0).roundToLong()
        if (m < 60) return "$m min ago"
        val h = (m / 60.0).roundToLong()
        if (h < 24) return "$h h ago"
        val d = (h / 24.0).roundToLong()
        return when {
            d == 1L -> "yesterday"
            d < 14 -> "$d days ago"
            else -> Instant.ofEpochMilli(thenMs).atZone(ZoneOffset.UTC).toLocalDate().toString()
        }
    }

    fun formatDuration(sec: Int): String {
        val s = max(0, sec)
        val h = s / 3600
        val m = (s % 3600) / 60
        val r = s % 60
        return if (h > 0) "%d:%02d:%02d".format(h, m, r) else "%d:%02d".format(m, r)
    }

    fun dayKey(isoString: String?): String {
        val instant = runCatching { Instant.parse(isoString) }.getOrNull() ?: return ""
        return instant.atZone(ZoneId.systemDefault()).toLocalDate().toString()
    }

    fun formatDayHeader(dayKey: String): String {
        val date = runCatching { LocalDate.parse(dayKey) }.getOrNull() ?: return dayKey
        return date.format(DateTimeFormatter.ofPattern("EEE, MMM d", Locale.getDefault()))
    }

    fun formatTime(isoString: String?): String {
        val instant = runCatching { Instant.parse(isoString) }.getOrNull() ?: return ""
        return instant.atZone(ZoneId.systemDefault()).toLocalTime().format(DateTimeFormatter.ofPattern("h:mm a", Locale.getDefault()))
    }
}
