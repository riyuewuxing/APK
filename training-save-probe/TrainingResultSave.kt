package com.neuroboost.ui

import kotlinx.coroutines.CancellationException

/** A failed write must not fabricate a database identity or crash a result screen. */
internal suspend fun attemptTrainingResultSave(save: suspend () -> Long): Long? =
    try {
        save().takeIf { it > 0L }
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: Exception) {
        null
    }
