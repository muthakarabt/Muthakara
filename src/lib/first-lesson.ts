/**
 * The home page card "add your first lesson": one step with three ways to add content
 * (camera, photos, PDF). Behind a flag while it is new: EXPO_PUBLIC_FIRST_LESSON=1 at build time
 * (on in Netlify deploy previews, see netlify.toml).
 */
export function firstLessonEnabled(): boolean {
  return process.env.EXPO_PUBLIC_FIRST_LESSON === '1';
}

/** True while the student has no lesson content yet: then the card also says "get your book ready". */
export function isBrandNew(totalParts: number): boolean {
  return totalParts <= 0;
}
