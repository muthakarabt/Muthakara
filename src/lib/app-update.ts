/**
 * After a new version of the web app goes live, a page that was already open
 * still points at the old script files, which no longer exist. The next screen
 * it opens fails to load. That is not a broken app: a reload picks up the new
 * version. These messages are what browsers and Metro say in that case.
 *
 * No path aliases here: the tests load this file straight into Node.
 */
const UPDATE_ERRORS = [
  /Loading module .* failed/i, // Metro async routes
  /Failed to fetch dynamically imported module/i, // Chrome
  /error loading dynamically imported module/i, // Firefox
  /Importing a module script failed/i, // Safari
  /Loading chunk .* failed/i, // webpack-style chunks
  /ChunkLoadError/i,
  /Unexpected token '<'/i, // the old file now answers with the HTML page
];

/** True when the error means a newer version is live and the page only needs a reload. */
export function isUpdateError(error: unknown): boolean {
  const text =
    error instanceof Error ? `${error.name} ${error.message}` : typeof error === 'string' ? error : '';
  return UPDATE_ERRORS.some((re) => re.test(text));
}

/** The build's own script name in a page, e.g. "entry-ae94eef1….js"; each new version gets a new one. */
export function buildIdFrom(html: string): string | null {
  const m = html.match(/\/_expo\/static\/js\/web\/(entry-[A-Za-z0-9]+\.js)/);
  return m ? m[1] : null;
}
