package com.linguapath.app.domain

import com.linguapath.app.domain.Nickname.Problem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NicknameTest {

    @Test
    fun acceptsLettersDigitsUnderscoresAndSpaces() {
        assertNull(Nickname.problem("Ali_99"))
        assertNull(Nickname.problem("Ali Valiyev"))
        assertNull(Nickname.problem("Иван"))
    }

    @Test
    fun surroundingSpacesDoNotCount() {
        assertEquals("Ali", Nickname.clean("  Ali  "))
        assertNull(Nickname.problem("  Ali  "))
        assertEquals(Problem.TOO_SHORT, Nickname.problem("  ab  "))
    }

    @Test
    fun lengthIsLimitedToTwentyCharacters() {
        assertEquals(Problem.TOO_SHORT, Nickname.problem("ab"))
        assertNull(Nickname.problem("a".repeat(20)))
        assertEquals(Problem.TOO_LONG, Nickname.problem("a".repeat(21)))
    }

    @Test
    fun rejectsMarkupSymbolsAndAddresses() {
        assertEquals(Problem.BAD_CHARACTERS, Nickname.problem("<b>bold</b>"))
        assertEquals(Problem.BAD_CHARACTERS, Nickname.problem("a@b.com"))
        assertEquals(Problem.BAD_CHARACTERS, Nickname.problem("name!"))
    }

    @Test
    fun reservedNamesAreRejectedWhateverTheCase() {
        assertEquals(Problem.RESERVED, Nickname.problem("Admin"))
        assertEquals(Problem.RESERVED, Nickname.problem("CLAUDE"))
    }
}
