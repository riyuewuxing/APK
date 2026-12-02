package com.neuroboost.ui.components

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.outlined.HelpOutline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import fixture.androidprobe.R

internal enum class TrainingModalState {
    NONE,
    PAUSED,
    EXIT_CONFIRMATION
}

/**
 * A training screen owns exactly one top-level modal at a time.
 *
 * Exit confirmation deliberately has precedence over the paused overlay so a
 * paused session can follow the normal back/exit contract without composing two
 * competing dialogs. Inactive sessions never retain a stale modal.
 */
internal fun resolveTrainingModalState(
    isSessionActive: Boolean,
    isPaused: Boolean,
    canPause: Boolean,
    isExitConfirmationRequested: Boolean,
    isExternalHelpVisible: Boolean = false
): TrainingModalState = when {
    !isSessionActive || isExternalHelpVisible -> TrainingModalState.NONE
    isExitConfirmationRequested -> TrainingModalState.EXIT_CONFIRMATION
    isPaused && canPause -> TrainingModalState.PAUSED
    else -> TrainingModalState.NONE
}

/**
 * Shared navigation chrome for every training task.
 *
 * Active sessions require an explicit abandon confirmation for both the toolbar
 * and system back action. A pause action is rendered only when the task supplies
 * a real engine callback that freezes its clock and stimuli.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TrainingTopAppBar(
    title: String,
    onNavigateBack: () -> Unit,
    isSessionActive: Boolean,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    onShowHelp: (() -> Unit)? = null,
    isPaused: Boolean = false,
    onPauseToggle: (() -> Unit)? = null,
    containerColor: androidx.compose.ui.graphics.Color = MaterialTheme.colorScheme.background,
    contentColor: androidx.compose.ui.graphics.Color = MaterialTheme.colorScheme.onBackground,
    onSessionObscured: (() -> Unit)? = null,
    isExternalHelpVisible: Boolean = false,
    pauseControlEnabled: Boolean = true,
    helpEnabled: Boolean = true
) {
    var showExitConfirmation by remember { mutableStateOf(false) }

    val requestBack = {
        if (isSessionActive) {
            onSessionObscured?.invoke()
            showExitConfirmation = true
        } else {
            onNavigateBack()
        }
    }

    BackHandler(enabled = !isExternalHelpVisible, onBack = requestBack)

    LaunchedEffect(isSessionActive) {
        if (!isSessionActive) {
            showExitConfirmation = false
        }
    }

    when (
        resolveTrainingModalState(
            isSessionActive = isSessionActive,
            isPaused = isPaused,
            canPause = onPauseToggle != null,
            isExitConfirmationRequested = showExitConfirmation,
            isExternalHelpVisible = isExternalHelpVisible
        )
    ) {
        TrainingModalState.EXIT_CONFIRMATION -> {
            AlertDialog(
                onDismissRequest = { showExitConfirmation = false },
                title = { Text(stringResource(R.string.exit_training_title)) },
                text = {
                    Text(stringResource(R.string.exit_training_message))
                },
                confirmButton = {
                    TextButton(onClick = {
                        showExitConfirmation = false
                        onNavigateBack()
                    }) {
                        Text(
                            stringResource(R.string.exit_training_confirm),
                            color = MaterialTheme.colorScheme.error
                        )
                    }
                },
                dismissButton = {
                    TextButton(onClick = { showExitConfirmation = false }) {
                        Text(stringResource(R.string.exit_training_dismiss))
                    }
                }
            )
        }

        TrainingModalState.PAUSED -> {
            AlertDialog(
                onDismissRequest = requestBack,
                title = { Text(stringResource(R.string.training_paused)) },
                text = { Text(stringResource(R.string.training_paused_hint)) },
                confirmButton = {
                    TextButton(onClick = onPauseToggle!!) {
                        Text(stringResource(R.string.action_resume))
                    }
                },
                dismissButton = {
                    TextButton(onClick = requestBack) {
                        Text(
                            stringResource(R.string.exit_training_confirm),
                            color = MaterialTheme.colorScheme.error
                        )
                    }
                }
            )
        }

        TrainingModalState.NONE -> Unit
    }

    TopAppBar(
        modifier = modifier,
        title = {
            Column(modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold
                )
                if (!subtitle.isNullOrBlank()) {
                    Text(
                        text = subtitle,
                        style = MaterialTheme.typography.labelSmall,
                        color = contentColor.copy(alpha = 0.72f)
                    )
                }
            }
        },
        navigationIcon = {
            IconButton(onClick = requestBack) {
                Icon(
                    imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                    contentDescription = stringResource(R.string.action_back)
                )
            }
        },
        actions = {
            if (isSessionActive && onPauseToggle != null && pauseControlEnabled) {
                IconButton(onClick = onPauseToggle) {
                    Icon(
                        imageVector = if (isPaused) Icons.Filled.PlayArrow else Icons.Filled.Pause,
                        contentDescription = stringResource(
                            if (isPaused) R.string.action_resume else R.string.action_pause
                        )
                    )
                }
            }
            if (onShowHelp != null) {
                IconButton(enabled = helpEnabled, onClick = {
                    if (isSessionActive) onSessionObscured?.invoke()
                    onShowHelp()
                }) {
                    Icon(
                        imageVector = Icons.Outlined.HelpOutline,
                        contentDescription = stringResource(R.string.action_help)
                    )
                }
            }
        },
        colors = TopAppBarDefaults.topAppBarColors(
            containerColor = containerColor,
            titleContentColor = contentColor,
            navigationIconContentColor = contentColor,
            actionIconContentColor = contentColor
        )
    )
}
