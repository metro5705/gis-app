package com.local.hazardmanagement.map

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.util.TypedValue
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.roundToInt

data class MarkerBitmap(val bitmap: Bitmap, val anchorV: Float)

class WebMarkerBitmapFactory(context: Context) {
    private val density = context.resources.displayMetrics.density
    private val displayMetrics = context.resources.displayMetrics
    private val densityDpi = context.resources.displayMetrics.densityDpi

    fun create(name: String, style: MarkerStyle, showsLabel: Boolean): MarkerBitmap {
        val markerWidth = dp(34f)
        val markerHeight = dp(41f)
        val labelGap = dp(4f)
        val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 13f, displayMetrics)
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            textAlign = Paint.Align.CENTER
            letterSpacing = 0.02f
        }
        val metrics = labelPaint.fontMetrics
        val labelHeight = if (showsLabel) {
            max(dp(15f), ceil(metrics.descent - metrics.ascent).toInt())
        } else {
            0
        }
        val strokePadding = dp(2f)
        val labelWidth = if (showsLabel) ceil(labelPaint.measureText(name)).toInt() + strokePadding * 2 else 0
        val width = max(markerWidth, labelWidth).coerceAtLeast(1)
        val height = markerHeight + if (showsLabel) labelGap + labelHeight else 0
        val bitmap = Bitmap.createBitmap(width, height.coerceAtLeast(1), Bitmap.Config.ARGB_8888).apply {
            density = densityDpi
        }
        val canvas = Canvas(bitmap)
        val markerLeft = (width - markerWidth) / 2f
        drawWebMarker(canvas, markerLeft, markerWidth.toFloat(), markerHeight.toFloat(), style)

        if (showsLabel) {
            val labelTop = markerHeight + labelGap
            val baseline = labelTop + (labelHeight - metrics.descent - metrics.ascent) / 2f
            val strokePaint = Paint(labelPaint).apply {
                this.style = Paint.Style.STROKE
                strokeWidth = dp(2f).toFloat()
                color = Color.argb(204, 0, 0, 0)
                clearShadowLayer()
            }
            canvas.drawText(name, width / 2f, baseline, strokePaint)
            labelPaint.setShadowLayer(dp(1f).toFloat(), 0f, dp(1f).toFloat(), Color.argb(77, 0, 0, 0))
            canvas.drawText(name, width / 2f, baseline, labelPaint)
        }

        val groundY = markerHeight * (218f / 240f)
        return MarkerBitmap(bitmap, groundY / height)
    }

    private fun drawWebMarker(
        canvas: Canvas,
        left: Float,
        width: Float,
        height: Float,
        style: MarkerStyle
    ) {
        val scaleX = width / 200f
        val scaleY = height / 240f
        val scale = minOf(scaleX, scaleY)
        val stemPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#3D6B78") }
        val stem = RectF(
            left + 93f * scaleX,
            118f * scaleY,
            left + 107f * scaleX,
            218f * scaleY
        )
        canvas.drawRoundRect(stem, 7f * scale, 7f * scale, stemPaint)

        val outerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = parseColor(style.outerHex, "#F07830") }
        canvas.drawCircle(left + 100f * scaleX, 80f * scaleY, 49f * scale, outerPaint)

        val innerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = parseColor(style.innerHex, "#F5A060")
            alpha = (255f * 0.55f).roundToInt()
        }
        canvas.drawCircle(left + 83f * scaleX, 62f * scaleY, 14f * scale, innerPaint)
    }

    private fun parseColor(value: String, fallback: String): Int =
        runCatching { Color.parseColor(value) }.getOrElse { Color.parseColor(fallback) }

    private fun dp(value: Float): Int = (value * density).roundToInt()
}
