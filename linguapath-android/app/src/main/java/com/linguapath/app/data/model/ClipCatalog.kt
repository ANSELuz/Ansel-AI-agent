package com.linguapath.app.data.model

import android.content.Context
import kotlinx.serialization.Serializable

/**
 * Built-in, ready-made list of cartoons and movies for one language. Each title
 * is split into short episodes; every episode has a few practice lines. The
 * app ships only text: the learner imports their own video to watch the scene.
 */
@Serializable
data class ClipCatalog(
    val language: String = "",
    val titles: List<CatalogTitle> = emptyList(),
)

@Serializable
data class CatalogTitle(
    val id: String,
    /** "cartoon" or "movie". */
    val kind: String,
    val title: String,
    val year: Int,
    val summary: String,
    val episodes: List<CatalogEpisode> = emptyList(),
)

@Serializable
data class CatalogEpisode(
    val id: String,
    val name: String,
    val lines: List<CatalogLine> = emptyList(),
)

@Serializable
data class CatalogLine(
    val text: String,
    /** Translation into the learner's own language (Uzbek in the base file). */
    val tr: String,
)

fun parseClipCatalog(json: String): ClipCatalog = LinguaJson.decodeFromString(ClipCatalog.serializer(), json)

/**
 * Reads the bundled catalog for [language] from assets/clips/<language>.json and,
 * when a translation exists for [native], replaces the line translations with it
 * (assets/clips/<language>-<native>.json). Returns null when there is no list for
 * that language or the file is damaged, so the screen can show a message instead of crashing.
 */
fun loadClipCatalog(context: Context, language: String, native: String): ClipCatalog? = runCatching {
    val files = context.assets.list("clips").orEmpty().toList()
    if ("$language.json" !in files) return@runCatching null
    val catalog = parseClipCatalog(readAsset(context, "clips/$language.json"))
    val overlayFile = "$language-$native.json"
    if (overlayFile !in files) return@runCatching catalog
    val overlay = LinguaJson.decodeFromString(ClipOverlay.serializer(), readAsset(context, "clips/$overlayFile"))
    NativeLocalizer.localizeCatalog(catalog, overlay)
}.getOrNull()

private fun readAsset(context: Context, path: String): String =
    context.assets.open(path).bufferedReader().use { it.readText() }
