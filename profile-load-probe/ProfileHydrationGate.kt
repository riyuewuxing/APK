package com.neuroboost.ui

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first

enum class ProfileLoadState { PENDING, LOADING, READY, FAILED }

/** A failed or cancelled read never authorizes a default profile or its dependent work. */
internal class ProfileHydrationGate {
    private val mutableState = MutableStateFlow(ProfileLoadState.PENDING)
    val state: StateFlow<ProfileLoadState> = mutableState.asStateFlow()

    suspend fun awaitReady() {
        state.first { it == ProfileLoadState.READY }
    }

    /** Only one pending/failed attempt can acquire the load; a ready profile is not reloaded. */
    suspend fun load(action: suspend () -> Unit): Exception? {
        val previous = mutableState.value
        if (previous != ProfileLoadState.PENDING && previous != ProfileLoadState.FAILED) return null
        if (!mutableState.compareAndSet(previous, ProfileLoadState.LOADING)) return null

        return try {
            action()
            mutableState.value = ProfileLoadState.READY
            null
        } catch (cancelled: CancellationException) {
            mutableState.value = ProfileLoadState.PENDING
            throw cancelled
        } catch (failure: Exception) {
            mutableState.value = ProfileLoadState.FAILED
            failure
        }
    }
}
