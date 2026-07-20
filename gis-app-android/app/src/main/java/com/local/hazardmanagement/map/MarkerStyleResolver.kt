package com.local.hazardmanagement.map

import com.local.hazardmanagement.model.MarkerColor
import com.local.hazardmanagement.model.MarkerRule
import com.local.hazardmanagement.model.PointDTO
import com.local.hazardmanagement.model.ViewMode

data class MarkerStyle(val outerHex: String, val innerHex: String)

object MarkerStyleResolver {
    private val defaultColors = mapOf(
        "green" to MarkerStyle("#4CAF50", "#7BC67E"),
        "yellow" to MarkerStyle("#F0C830", "#F5DC60"),
        "blue" to MarkerStyle("#3B82F6", "#93C5FD"),
        "orange" to MarkerStyle("#F07830", "#F5A060"),
        "magenta" to MarkerStyle("#F40BDC", "#FA8FEF"),
        "gray" to MarkerStyle("#8E98A3", "#B6BEC6")
    )

    fun resolve(key: String, colors: Map<String, MarkerColor>): MarkerStyle {
        val color = colors[key] ?: return defaultColors[key] ?: defaultColors.getValue("orange")
        return MarkerStyle(color.outer, color.inner)
    }

    fun markerKey(point: PointDTO, mode: ViewMode, rules: List<MarkerRule>): String {
        rules.firstOrNull { matches(it, point) }?.let { return it.markerKey }
        if (mode == ViewMode.Acceptance) {
            return when (normalizeAcceptanceStatus(point.acceptanceStatus)) {
                "pending_acceptance" -> "yellow"
                "rectification_required" -> "orange"
                "accepted" -> "green"
                else -> "yellow"
            }
        }
        return when (point.color) {
            "green" -> "green"
            "temporary" -> "blue"
            "red" -> "gray"
            "yellow", "blue" -> mapOf("urgent" to "magenta", "important" to "orange", "minor" to "yellow")[normalizeUrgency(point.urgency)] ?: "yellow"
            else -> "orange"
        }
    }

    private fun matches(rule: MarkerRule, point: PointDTO): Boolean {
        if (!rule.enabled || rule.conditions.isEmpty()) return false
        val results = rule.conditions.map { condition ->
            val actual = when (condition.field) {
                "color" -> point.color
                "urgency" -> normalizeUrgency(point.urgency)
                "acceptance_status" -> normalizeAcceptanceStatus(point.acceptanceStatus)
                else -> return@map false
            }
            actual.equals(condition.value, ignoreCase = true)
        }
        return if (rule.logic == "or") results.any { it } else results.all { it }
    }

    private fun normalizeUrgency(value: String): String =
        value.lowercase().takeIf { it in setOf("urgent", "important", "minor") } ?: "minor"

    private fun normalizeAcceptanceStatus(value: String): String = when (value.trim().lowercase()) {
        "rectification_required", "验收需整改" -> "rectification_required"
        "accepted", "验收通过" -> "accepted"
        else -> "pending_acceptance"
    }
}
