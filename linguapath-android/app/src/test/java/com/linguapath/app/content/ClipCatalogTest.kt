package com.linguapath.app.content

import com.linguapath.app.data.model.parseClipCatalog
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Validates the built-in cartoon and movie list that ships in assets/clips/en.json. */
class ClipCatalogTest {

    private val catalog by lazy { parseClipCatalog(File("src/main/assets/clips/en.json").readText()) }

    @Test
    fun shipsTenCartoonsAndFiveMovies() {
        assertEquals(10, catalog.titles.count { it.kind == "cartoon" })
        assertEquals(5, catalog.titles.count { it.kind == "movie" })
    }

    @Test
    fun includesGravityFalls() {
        assertTrue(catalog.titles.any { it.title == "Gravity Falls" && it.kind == "cartoon" })
    }

    @Test
    fun everyTitleIsSplitIntoShortEpisodesWithLines() {
        for (title in catalog.titles) {
            assertTrue("${title.title} needs 2-4 episodes", title.episodes.size in 2..4)
            for (episode in title.episodes) {
                assertTrue("${episode.id} needs 2-5 lines", episode.lines.size in 2..5)
                for (line in episode.lines) {
                    assertTrue("blank text in ${episode.id}", line.text.isNotBlank())
                    assertTrue("blank translation in ${episode.id}", line.tr.isNotBlank())
                    assertTrue("line too long in ${episode.id}: ${line.text}", line.text.length <= 90)
                }
            }
        }
    }

    @Test
    fun idsAreUniqueAndYearsArePlausible() {
        assertEquals(catalog.titles.size, catalog.titles.map { it.id }.toSet().size)
        val episodeIds = catalog.titles.flatMap { title -> title.episodes.map { it.id } }
        assertEquals(episodeIds.size, episodeIds.toSet().size)
        assertTrue(catalog.titles.all { it.year in 1990..2030 })
    }

    @Test
    fun unknownKeysAreIgnored() {
        val parsed = parseClipCatalog("""{"language":"en","titles":[],"extra":1}""")
        assertTrue(parsed.titles.isEmpty())
    }
}
