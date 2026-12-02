package com.neuroboost.data

/**
 * Hit rectangles from the last completed draw, not an inferred nominal grid.
 * UI-thread confined: drawing and input share the same instance.
 * Arrays are allocated once; a frame can update every cell without per-cell allocation.
 */
class RenderedHitMap(private val count: Int) {
    init { require(count >= 0) }
    private val left = FloatArray(count)
    private val top = FloatArray(count)
    private val right = FloatArray(count)
    private val bottom = FloatArray(count)
    private val active = BooleanArray(count)

    fun set(index: Int, x: Float, y: Float, width: Float, height: Float, interactive: Boolean = true) {
        require(index in 0 until count)
        left[index] = x
        top[index] = y
        right[index] = x + width
        bottom[index] = y + height
        active[index] = interactive && x.isFinite() && y.isFinite() &&
            right[index].isFinite() && bottom[index].isFinite() && width > 0f && height > 0f
    }

    fun clear() { active.fill(false) }

    /** Last drawn rectangle wins if rectangles overlap; gaps and empty slots are not targets. */
    fun hitTest(x: Float, y: Float): Int? {
        if (!x.isFinite() || !y.isFinite()) return null
        for (index in count - 1 downTo 0) {
            if (active[index] && x >= left[index] && x < right[index] &&
                y >= top[index] && y < bottom[index]
            ) return index
        }
        return null
    }
}
