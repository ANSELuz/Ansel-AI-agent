# Course builder

Generates the lesson files in `app/src/main/assets/courses/<language>/` from the sentence banks
in `banks/`. Each bank unit has two lessons, a checkpoint quiz after them, and each level ends
with an exam, so a learner can prove a level is known and move on.

```bash
python3 build.py              # all languages
python3 build.py de           # one language
python3 build.py --check      # only validate the banks
```

Level structure (per CEFR level, five units):

- Lesson 1 and lesson 2 of each unit (6 exercises each)
- A unit checkpoint (`-cp`, 6 exercises, 70% to pass)
- After the five units: a level exam (15 exercises, 70% to pass). Passing it completes the
  level and opens the next one.

Bank rules (checked by `--check`):

- Each sentence has one blank: a word that is in the sentence.
- The two wrong words must not occur in the sentence.
- Sentences are unique within a level.
- Every sentence has an Uzbek translation; Russian is required when the course's native
  language is Russian.

Output: `<cefr>.json` (lessons, checkpoints, exam), `native-<code>.json` (instructions and
per-language patches), `titles-<code>.json` (level, unit and lesson titles). `stories.json` is
not generated and is left as it is.

After changing a course, run `node ../../../linguapath-backend/scripts/gen-course-lessons.mjs`
so the server knows the new exercise counts.
