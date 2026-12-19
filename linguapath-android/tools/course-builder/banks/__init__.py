"""Sentence banks for the course generator. See ../build.py.

A unit holds two lesson titles, eight vocabulary items and ten sentences:
  title      (English, Uzbek, Russian)
  lessons    two (English, Uzbek, Russian) titles, one per lesson
  vocab      (target word, Uzbek, Russian)
  sentences  (target sentence, Uzbek, Russian, blank word, wrong word, wrong word)
The blank word is a word of the target sentence; the two wrong words must not fit it.
For a course taught to Russian speakers only, the Russian slots are None.
"""


def unit(title, theme, lessons, vocab, sentences):
    return {"title": title, "theme": theme, "lessons": lessons, "vocab": vocab, "sentences": sentences}
