// Course structure and the strictly sequential learning path.
// Pure functions only, so the same code runs in the browser and in Node tests.

export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/** @returns {{language, displayName, locale, levels, stories}} */
export function buildCourse({ meta, levels, stories = [] }) {
  return {
    language: meta.language,
    displayName: meta.displayName,
    locale: meta.locale,
    levels,
    stories,
  };
}

/** Every lesson of the course in learning order, A1 unit 1 lesson 1 ... C2. */
export function learningPath(course) {
  const path = [];
  course.levels.forEach((level, levelIndex) => {
    for (const unit of level.units) {
      unit.lessons.forEach((lesson, indexInUnit) => {
        path.push({
          key: `${course.language}/${lesson.id}`,
          lesson,
          cefr: level.cefr,
          levelIndex,
          unitId: unit.id,
          unitTitle: unit.title,
          unitTheme: unit.theme,
          indexInUnit,
          globalIndex: path.length,
        });
      });
    }
  });
  return path;
}

/** A lesson is open only when every lesson before it is completed. The first lesson is always open. */
export function unlockedKeys(path, completed) {
  const unlocked = new Set();
  for (let index = 0; index < path.length; index++) {
    if (index === 0 || completed.has(path[index - 1].key)) {
      unlocked.add(path[index].key);
    } else {
      break;
    }
  }
  return unlocked;
}

/** The lesson to do next, or null when the path is finished. */
export function nextLesson(path, completed) {
  return path.find((ref) => !completed.has(ref.key)) ?? null;
}
