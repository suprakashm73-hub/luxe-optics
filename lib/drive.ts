/** Google Drive links are web pages, not images. These helpers spot them and suggest a direct image link. */

const DRIVE_HOST = /^https?:\/\/(?:drive|docs)\.google\.com\//i;

export const isDriveLink = (url: string) => DRIVE_HOST.test(url.trim());

/** The file id from the common Drive link shapes, or null (e.g. folder links). */
export function driveFileId(url: string): string | null {
  const u = url.trim();
  if (!isDriveLink(u)) return null;
  const m =
    u.match(/\/file\/d\/([\w-]{10,})/) ||
    u.match(/[?&]id=([\w-]{10,})/);
  return m ? m[1] : null;
}

export const driveDirectUrl = (id: string) => `https://lh3.googleusercontent.com/d/${id}`;

export type DriveWarning = { original: string; suggestion: string | null };

/** One entry per Drive link found in the (whitespace-separated) image URL text. */
export function findDriveLinks(text: string): DriveWarning[] {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .filter(isDriveLink)
    .map((original) => {
      const id = driveFileId(original);
      return { original, suggestion: id ? driveDirectUrl(id) : null };
    });
}
