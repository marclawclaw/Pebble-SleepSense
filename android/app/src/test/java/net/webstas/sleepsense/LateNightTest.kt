package net.webstas.sleepsense

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Nights of which the phone gets (part of) the minutes later. */
class LateNightTest {
    @After fun off() { ManualListening.since = 0 }

    @Test fun `a note is written again when the rest of the night arrives`() {
        val written = NightExport.Written(4, "1000/48")
        assertTrue(written.covers(4, "1000/48"))
        assertFalse(written.covers(4, "2000/96"))
        assertFalse(written.covers(5, "1000/48"))
    }

    @Test fun `notes of the version before are not all written again`() {
        val done = NightExport.parseDone(setOf("123:4", "456:0:2000/96", "broken"))
        assertEquals(setOf(123L, 456L), done.keys)
        assertTrue(done.getValue(123).covers(4, "2000/96"))
        assertEquals(setOf("123:4", "456:0:2000/96"), NightExport.formatDone(done))
    }

    @Test fun `listening ends with the night it was started for`() {
        assertFalse(ManualListening.nightIsOver(500))
        ManualListening.since = 1000
        assertFalse(ManualListening.nightIsOver(500))
        assertTrue(ManualListening.nightIsOver(1500))
        assertFalse(ManualListening.expired(1000 + 13 * 3600_000L))
        assertTrue(ManualListening.expired(1000 + 14 * 3600_000L))
    }
}
