/**
 * Runs when Android opens the app with a link. "Open with printitHP" on a PDF
 * arrives as a content:// (or file://) address, which is not a screen in this
 * app, so it is rewritten to the print screen with the document attached.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (path.startsWith('content://') || path.startsWith('file://')) {
      return `/print?uri=${encodeURIComponent(path)}`;
    }
    return path;
  } catch {
    return '/';
  }
}
