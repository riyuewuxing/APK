package com.neuroboost.ui.navigation

import androidx.navigation.NavHostController

internal const val ROOT_GRAPH = "root"
internal const val ROOT_ENTRY = "entry"

/**
 * Reconcile only the onboarding boundary. A completed profile must not reset an
 * already restored training/settings destination. An incomplete profile must
 * never restore a main/training destination. Keep the graph itself constant.
 */
internal fun NavHostController.reconcileRootEntry(onboardingCompleted: Boolean): Boolean {
    val current = currentDestination?.route ?: return false
    val target = when {
        current == ROOT_ENTRY -> if (onboardingCompleted) "main" else "onboarding"
        current == "onboarding" && onboardingCompleted -> "main"
        current != "onboarding" && !onboardingCompleted -> "onboarding"
        else -> return false
    }
    navigate(target) {
        popUpTo(ROOT_GRAPH) { inclusive = false }
        launchSingleTop = true
    }
    return true
}
