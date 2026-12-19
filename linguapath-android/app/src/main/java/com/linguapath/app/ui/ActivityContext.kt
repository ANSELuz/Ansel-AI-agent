package com.linguapath.app.ui

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper

/** The activity behind a Compose context, so a screen can recreate it after the interface language changes. */
internal fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}
