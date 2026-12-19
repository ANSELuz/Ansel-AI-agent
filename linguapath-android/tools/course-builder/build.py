#!/usr/bin/env python3
"""Builds the course files the app reads from the sentence banks in banks/<language>/<level>.py.

    python3 build.py          write app/src/main/assets/courses/<language>/*.json
    python3 build.py --check  validate the banks and print a summary, write nothing

Output is deterministic: the same banks always produce the same files. Only the level files,
the instruction and title overlays and the lesson overlays are written. stories.json and the
story glossaries inside native-*.json are kept as they are.
"""
from __future__ import annotations

import importlib
import json
import random
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
COURSES = HERE.parent.parent / "app" / "src" / "main" / "assets" / "courses"

LEVELS = ["a1", "a2", "b1", "b2", "c1", "c2"]
LEVEL_NAMES = {  # English base title, Uzbek, Russian
    "a1": ("Beginner", "Boshlang‘ich", "Начальный"),
    "a2": ("Elementary", "Elementar", "Элементарный"),
    "b1": ("Intermediate", "O‘rta", "Средний"),
    "b2": ("Upper intermediate", "O‘rtadan yuqori", "Выше среднего"),
    "c1": ("Advanced", "Ilg‘or", "Продвинутый"),
    "c2": ("Mastery", "Mukammal", "Профессиональный"),
}
# Language being learned -> native languages its overlays are written for.
LANGUAGES = {"en": ["uz", "ru"], "de": ["uz", "ru"], "ru": ["uz"]}
TRANSLATE = {  # (English key, Uzbek, Russian)
    "en": ("Translate into English", "Ingliz tiliga tarjima qiling", "Переведите на английский"),
    "de": ("Translate into German", "Nemis tiliga tarjima qiling", "Переведите на немецкий"),
    "ru": ("Translate into Russian", "Rus tiliga tarjima qiling", "Переведите на русский"),
}
INSTRUCTIONS = {  # English key -> (Uzbek, Russian)
    "Fill in the gap": ("Bo‘sh joyni to‘ldiring", "Заполните пропуск"),
    "Put the words in order": ("So‘zlarni to‘g‘ri tartibga keltiring", "Расставьте слова в правильном порядке"),
    "Match the words": ("So‘zlarni moslang", "Соедините слова"),
    "Type what you hear": ("Eshitganingizni yozing", "Напишите то, что услышите"),
    "Say it out loud": ("Ovoz chiqarib ayting", "Произнесите вслух"),
}
CHECK_PREFIX = ("Check", "Tekshiruv", "Проверка")  # English, Uzbek, Russian
EXAM_TITLE = ("Level exam", "Daraja imtihoni", "Экзамен уровня")
EXAM_PASS = 70
CHECK_PASS = 70

# A lesson has six exercises: five sentences (indexes 0-4 or 5-9) and four vocabulary pairs.
LESSON_PLANS = {
    "l1": [("fill", 0), ("translate", 1), ("reorder", 2), ("listen", 3), ("speak", 4), ("match", [0, 1, 2, 3])],
    "l2": [("fill", 5), ("translate", 6), ("reorder", 7), ("listen", 8), ("speak", 9), ("match", [4, 5, 6, 7])],
    # A unit check reuses the unit's material in a different order and with different types.
    "cp": [("translate", 2), ("fill", 6), ("reorder", 0), ("speak", 7), ("listen", 9), ("match", [0, 2, 4, 5, 6])],
}
EXAM_TYPES = ["fill", "translate", "reorder", "speak", "listen", "match"]
INSTRUCTION_FOR = {"fill": "Fill in the gap", "reorder": "Put the words in order", "match": "Match the words",
                   "listen": "Type what you hear", "speak": "Say it out loud"}


def load_units(lang: str, cefr: str) -> list[dict]:
    module = importlib.import_module(f"banks.{lang}.{cefr}")
    return module.UNITS


def word_pattern(word: str) -> re.Pattern:
    return re.compile(r"(?<!\w)" + re.escape(word) + r"(?!\w)")


def render(lang: str, kind: str, arg, unit: dict, rng: random.Random) -> tuple[dict, dict | None]:
    """One exercise as the app reads it, plus the Russian overlay patch for it (or None)."""
    if kind == "match":
        vocab = [unit["vocab"][i] for i in arg]
        exercise = {"type": "match", "instruction": INSTRUCTION_FOR["match"],
                    "pairs": [{"left": v[0], "right": v[1]} for v in vocab]}
        return exercise, {"rights": [v[2] for v in vocab]}

    target, uz, ru, blank, d1, d2 = unit["sentences"][arg]
    if kind == "fill":
        sentence, hits = word_pattern(blank).subn("___", target, count=1)
        assert hits == 1, f"blank {blank!r} not in {target!r}"
        options = [blank, d1, d2]
        rng.shuffle(options)
        return ({"type": "fill", "instruction": INSTRUCTION_FOR["fill"], "sentence": sentence,
                 "options": options, "answer": options.index(blank)}, None)
    if kind == "translate":
        return ({"type": "translate", "instruction": TRANSLATE[lang][0], "prompt": uz,
                 "accepted": [target]}, {"prompt": ru})
    if kind == "reorder":
        words = target.split()
        shuffled = words[:]
        while shuffled == words:
            rng.shuffle(shuffled)
        return ({"type": "reorder", "instruction": INSTRUCTION_FOR["reorder"], "words": shuffled,
                 "answer": target}, None)
    if kind == "listen":
        return ({"type": "listen", "instruction": INSTRUCTION_FOR["listen"], "audio": target,
                 "accepted": [target]}, None)
    if kind == "speak":
        return ({"type": "speak", "instruction": INSTRUCTION_FOR["speak"], "target": target,
                 "translation": uz}, {"translation": ru})
    raise ValueError(kind)


def build_lesson(lang: str, lesson_id: str, title: str, plan: list, unit: dict, rng: random.Random,
                 kind: str = "lesson", pass_percent: int | None = None) -> tuple[dict, dict]:
    exercises, patches = [], {}
    for index, (ex_kind, arg) in enumerate(plan):
        exercise, patch = render(lang, ex_kind, arg, unit, rng)
        exercises.append(exercise)
        if patch:
            patches[str(index)] = patch
    lesson = {"id": lesson_id, "title": title, "exercises": exercises}
    if kind != "lesson":
        lesson["kind"] = kind
        lesson["passPercent"] = pass_percent
    return lesson, patches


def build_level(lang: str, cefr: str, units: list[dict], natives: list[str]) -> dict:
    """Returns the level file plus its overlays: {"level", "titles", "ru_lessons"}."""
    out_units, title_units, title_lessons, ru_lessons = [], {}, {}, {}
    exam_plan = []
    for n, unit in enumerate(units, 1):
        uid = f"{lang}-{cefr}-u{n}"
        rng_base = f"{lang}-{cefr}-u{n}"
        lessons = []
        for key, name_index in (("l1", 0), ("l2", 1)):
            lid = f"{uid}-{key}"
            title = unit["lessons"][name_index][0]
            lesson, patches = build_lesson(lang, lid, title, LESSON_PLANS[key], unit,
                                           random.Random(f"{rng_base}-{key}"))
            lessons.append(lesson)
            title_lessons[lid] = {"uz": unit["lessons"][name_index][1], "ru": unit["lessons"][name_index][2]}
            if patches:
                ru_lessons[lid] = patches
        cp_id = f"{uid}-cp"
        check_en = f"{CHECK_PREFIX[0]}: {unit['title'][0]}"
        checkpoint, patches = build_lesson(lang, cp_id, check_en, LESSON_PLANS["cp"], unit,
                                           random.Random(f"{rng_base}-cp"), "checkpoint", CHECK_PASS)
        lessons.append(checkpoint)
        title_lessons[cp_id] = {"uz": f"{CHECK_PREFIX[1]}: {unit['title'][1]}",
                                "ru": f"{CHECK_PREFIX[2]}: {unit['title'][2]}"}
        if patches:
            ru_lessons[cp_id] = patches
        out_units.append({"id": uid, "title": unit["title"][0], "theme": unit["theme"], "lessons": lessons})
        title_units[uid] = {"uz": unit["title"][1], "ru": unit["title"][2]}
        for k in range(3):
            exam_plan.append((n - 1, k))

    # The level exam: three exercises per unit, drawn from every unit of the level.
    exam_id = f"{lang}-{cefr}-exam"
    exam_exercises, exam_patches = [], {}
    for index, (u, k) in enumerate(exam_plan):
        unit = units[u]
        kind = EXAM_TYPES[(u + 2 * k) % len(EXAM_TYPES)]
        arg = [(u + j) % 8 for j in range(4)] if kind == "match" else (2 * u + 3 * k) % 10
        exercise, patch = render(lang, kind, arg, unit, random.Random(f"{exam_id}-{index}"))
        exam_exercises.append(exercise)
        if patch:
            exam_patches[str(index)] = patch
    exam = {"id": exam_id, "title": EXAM_TITLE[0], "exercises": exam_exercises,
            "kind": "exam", "passPercent": EXAM_PASS}
    title_lessons[exam_id] = {"uz": EXAM_TITLE[1], "ru": EXAM_TITLE[2]}
    if exam_patches:
        ru_lessons[exam_id] = exam_patches

    level = {"cefr": cefr.upper(), "title": LEVEL_NAMES[cefr][0], "units": out_units, "exam": exam}
    titles = {"level": {"uz": LEVEL_NAMES[cefr][1], "ru": LEVEL_NAMES[cefr][2]},
              "units": title_units, "lessons": title_lessons}
    return {"level": level, "titles": titles, "ru_lessons": ru_lessons}


def dump(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def check_bank(lang: str, cefr: str, units: list[dict], natives: list[str]) -> list[str]:
    problems = []
    if len(units) != 5:
        problems.append(f"{lang} {cefr}: expected 5 units, found {len(units)}")
    seen_targets = set()
    for n, unit in enumerate(units, 1):
        where = f"{lang} {cefr} unit {n}"
        if len(unit["lessons"]) != 2 or len(unit["vocab"]) != 8 or len(unit["sentences"]) != 10:
            problems.append(f"{where}: needs 2 lessons, 8 vocab and 10 sentences")
            continue
        for s in unit["sentences"]:
            target, uz, ru, blank, d1, d2 = s
            if target in seen_targets:
                problems.append(f"{where}: duplicate sentence {target!r}")
            seen_targets.add(target)
            if not word_pattern(blank).search(target):
                problems.append(f"{where}: blank {blank!r} not in {target!r}")
            for d in (d1, d2):
                if d == blank or word_pattern(d).search(target):
                    problems.append(f"{where}: distractor {d!r} is not wrong for {target!r}")
            if d1 == d2:
                problems.append(f"{where}: distractors repeat in {target!r}")
            if "uz" in natives and not uz:
                problems.append(f"{where}: missing Uzbek for {target!r}")
            if "ru" in natives and not ru:
                problems.append(f"{where}: missing Russian for {target!r}")
        for v in unit["vocab"]:
            if "ru" in natives and not v[2]:
                problems.append(f"{where}: missing Russian for vocab {v[0]!r}")
    return problems


def selected_languages() -> dict:
    """All languages, or only those named on the command line, e.g. `python3 build.py en de`."""
    names = [arg for arg in sys.argv[1:] if not arg.startswith("--")]
    return {lang: natives for lang, natives in LANGUAGES.items() if not names or lang in names}


def main() -> int:
    check_only = "--check" in sys.argv
    problems: list[str] = []
    for lang, natives in selected_languages().items():
        for cefr in LEVELS:
            problems += check_bank(lang, cefr, load_units(lang, cefr), natives)
    if problems:
        print("\n".join(problems))
        print(f"{len(problems)} problem(s): fix the banks first.")
        return 1
    if check_only:
        print("Banks are valid.")
        return 0

    for lang, natives in selected_languages().items():
        course_dir = COURSES / lang
        built_levels = []
        for cefr in LEVELS:
            built = build_level(lang, cefr, load_units(lang, cefr), natives)
            dump(course_dir / f"{cefr}.json", built["level"])
            built_levels.append(built)
            lessons = sum(len(unit["lessons"]) for unit in built["level"]["units"])
            print(f"{lang} {cefr}: {len(built['level']['units'])} units, {lessons} lessons, "
                  f"exam {len(built['level']['exam']['exercises'])} exercises")
        write_overlays(lang, natives, course_dir, built_levels)
    print("Course files written.")
    return 0


def write_overlays(lang: str, natives: list[str], course_dir: Path, built_levels: list[dict]) -> None:
    """Instruction, title and Russian lesson overlays for every native language of one course."""
    instructions = {TRANSLATE[lang][0]: {"uz": TRANSLATE[lang][1], "ru": TRANSLATE[lang][2]}}
    for key, (uz, ru) in INSTRUCTIONS.items():
        instructions[key] = {"uz": uz, "ru": ru}
    levels, units, lessons, ru_lessons = {}, {}, {}, {}
    for built in built_levels:
        levels[built["level"]["cefr"]] = built["titles"]["level"]
        units.update(built["titles"]["units"])
        lessons.update(built["titles"]["lessons"])
        ru_lessons.update(built["ru_lessons"])
    for native in natives:
        overlay_path = course_dir / f"native-{native}.json"
        overlay = {"native": native,
                   "instructions": {key: value[native] for key, value in sorted(instructions.items())}}
        if native == "ru":
            overlay["lessons"] = ru_lessons
        if overlay_path.exists():  # keep the story glossaries, which are written by hand
            overlay.update({k: v for k, v in json.loads(overlay_path.read_text(encoding="utf-8")).items()
                            if k == "stories"})
        dump(overlay_path, overlay)
        dump(course_dir / f"titles-{native}.json", {
            "levels": {cefr: value[native] for cefr, value in levels.items()},
            "units": {uid: value[native] for uid, value in units.items()},
            "lessons": {lid: value[native] for lid, value in lessons.items()},
        })


if __name__ == "__main__":
    sys.exit(main())
