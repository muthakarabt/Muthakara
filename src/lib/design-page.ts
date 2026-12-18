/**
 * The design page (/design) shows the app's colours and type from the code itself.
 * Behind a flag while it is new: EXPO_PUBLIC_DESIGN_PAGE=1 at build time (on in
 * Netlify deploy previews, see netlify.toml).
 */
export function designPageEnabled(): boolean {
  return process.env.EXPO_PUBLIC_DESIGN_PAGE === '1';
}
