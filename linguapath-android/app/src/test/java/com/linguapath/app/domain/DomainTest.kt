package com.linguapath.app.domain

import com.linguapath.app.data.model.FillBlank
import com.linguapath.app.data.model.Listen
import com.linguapath.app.data.model.MatchPair
import com.linguapath.app.data.model.Match
import com.linguapath.app.data.model.MultipleChoice
import com.linguapath.app.data.model.Reorder
import com.linguapath.app.data.model.Speak
import com.linguapath.app.data.model.Translate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SrtParserTest {

    @Test
    fun parsesTimingsAndStripsMarkup() {
        val srt = """
            1
            00:00:01,000 --> 00:00:03,500
            <i>Hello</i>, my friend.

            2
            00:01:02,250 --> 00:01:04,000
            {\an8}Where are you going?
            It's late.
        """.trimIndent()

        val cues = SrtParser.parse(srt)

        assertEquals(2, cues.size)
        assertEquals(1000L, cues[0].startMs)
        assertEquals(3500L, cues[0].endMs)
        assertEquals("Hello, my friend.", cues[0].text)
        assertEquals(62_250L, cues[1].startMs)
        assertEquals("Where are you going? It's late.", cues[1].text)
    }

    @Test
    fun handlesBomCrLfAndShortFractions() {
        val srt = "\uFEFF1\r\n00:00:05,5 --> 00:00:06,25\r\nSee you soon.\r\n"
        val cues = SrtParser.parse(srt)
        assertEquals(1, cues.size)
        assertEquals(5_500L, cues[0].startMs)
        assertEquals(6_250L, cues[0].endMs)
    }

    @Test
    fun skipsEmptyAndInvalidBlocks() {
        val srt = """
            1
            00:00:04,000 --> 00:00:02,000
            Backwards timing.

            2
            00:00:05,000 --> 00:00:06,000
            Fine line.
        """.trimIndent()
        val cues = SrtParser.parse(srt)
        assertEquals(listOf("Fine line."), cues.map { it.text })
    }
}

class TextMatchingTest {

    @Test
    fun normalizesCaseAndPunctuation() {
        assertEquals("hello how are you", TextMatching.normalize("Hello, how are you?!"))
    }

    @Test
    fun apostrophesAreDroppedNotSpaced() {
        assertEquals(TextMatching.normalize("don't"), TextMatching.normalize("dont"))
        assertEquals("id like a sandwich", TextMatching.normalize("I'd like a sandwich"))
    }

    @Test
    fun acceptsGermanUmlautsInAsciiForm() {
        assertEquals(TextMatching.normalize("müde"), TextMatching.normalize("muede"))
        assertTrue(TextMatching.matchesAny("Schoen", listOf("schön")))
    }

    @Test
    fun toleratesSmallTypos() {
        assertTrue(TextMatching.matchesAny("I am a studnet", listOf("I am a student"), threshold = 0.85))
        assertFalse(TextMatching.matchesAny("banana", listOf("student")))
    }

    @Test
    fun wordOverlapCountsMatchedWords() {
        // "i" and "coffee" are found; "would"/"like" are not, so 2 of 4 target words.
        assertEquals(0.5, TextMatching.wordOverlap("I want coffee", "I would like coffee"), 0.001)
        assertEquals(1.0, TextMatching.wordOverlap("Hello there", "hello there!"), 0.001)
    }
}

class Sm2Test {

    private val today = 20_000L

    @Test
    fun firstGoodReviewSchedulesOneDay() {
        val next = Sm2.review(SrsState(), ReviewGrade.GOOD, today)
        assertEquals(1, next.repetitions)
        assertEquals(1, next.intervalDays)
        assertEquals(today + 1, next.dueDay)
    }

    @Test
    fun successiveReviewsGrowInterval() {
        var state = SrsState()
        state = Sm2.review(state, ReviewGrade.GOOD, today)
        state = Sm2.review(state, ReviewGrade.GOOD, today + 1)
        assertEquals(6, state.intervalDays)
        state = Sm2.review(state, ReviewGrade.EASY, today + 7)
        assertTrue(state.intervalDays > 6)
    }

    @Test
    fun failureResetsRepetitionsAndKeepsEaseAboveMinimum() {
        var state = SrsState(ease = 1.35, intervalDays = 30, repetitions = 5)
        state = Sm2.review(state, ReviewGrade.AGAIN, today)
        assertEquals(0, state.repetitions)
        assertEquals(1, state.intervalDays)
        assertTrue(state.ease >= 1.3)
    }
}

class GradingTest {

    @Test
    fun choiceUsesIndex() {
        val ex = MultipleChoice("Pick", "She ___ home.", listOf("go", "goes"), answer = 1)
        assertTrue(Grading.isCorrect(ex, Answer.Choice(1)))
        assertFalse(Grading.isCorrect(ex, Answer.Choice(0)))
    }

    @Test
    fun reorderIgnoresPunctuationAndCase() {
        val ex = Reorder("Order", listOf("home", "I", "go"), answer = "I go home.")
        assertTrue(Grading.isCorrect(ex, Answer.Words(listOf("I", "go", "home"))))
        assertFalse(Grading.isCorrect(ex, Answer.Words(listOf("go", "I", "home"))))
    }

    @Test
    fun speakingPassesForCloseSentences() {
        val ex = Speak("Speak", target = "Could you repeat that, please?", translation = "x")
        assertTrue(Grading.isCorrect(ex, Answer.Speech("could you repeat that please")))
        assertFalse(Grading.isCorrect(ex, Answer.Speech("")))
        assertFalse(Grading.isCorrect(ex, Answer.Speech("I like football")))
    }

    @Test
    fun listeningAndTranslationUseAcceptedList() {
        val listen = Listen("Type", audio = "Good evening", accepted = listOf("Good evening"))
        val translate = Translate("Translate", prompt = "Salom", accepted = listOf("Hello", "Hi"))
        assertTrue(Grading.isCorrect(listen, Answer.Text("good evening")))
        assertTrue(Grading.isCorrect(translate, Answer.Text("hi")))
        assertFalse(Grading.isCorrect(translate, Answer.Text("goodbye")))
    }

    @Test
    fun matchRequiresEveryPair() {
        val ex = Match("Match", listOf(MatchPair("a", "1"), MatchPair("b", "2")))
        assertTrue(Grading.isCorrect(ex, Answer.Pairs(mapOf("a" to "1", "b" to "2"))))
        assertFalse(Grading.isCorrect(ex, Answer.Pairs(mapOf("a" to "1"))))
    }

    @Test
    fun fillBlankUsesIndex() {
        val ex = FillBlank("Fill", sentence = "My ___ is Sara.", options = listOf("name", "age"), answer = 0)
        assertTrue(Grading.isCorrect(ex, Answer.Choice(0)))
    }

    @Test
    fun starsAndXpFollowAccuracy() {
        assertEquals(3, Rewards.stars(10, 10))
        assertEquals(2, Rewards.stars(8, 10))
        assertEquals(1, Rewards.stars(5, 10))
        assertEquals(10 + 2 * 10 + 5, Rewards.xp(10, 10))
        assertEquals(5, Rewards.gems(3))
    }
}
