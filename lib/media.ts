import type { MediaKind, ProjectMediaItem } from "./types";

export type { MediaKind, ProjectMediaItem };

/** What a gallery array may hold: a bare image path or a rich media entry. */
export type MediaEntry = string | ProjectMediaItem;

/** A gallery entry after normalisation — every field the viewer needs is
 *  filled in, and `id` is unique even when two entries share a source. */
export interface NormalizedMedia {
  id: string;
  src: string;
  title: string;
  alt: string;
  type: MediaKind;
  poster?: string;
  srtSrc?: string;
  caption?: string;
  meta?: string;
}

const VIDEO_EXTENSIONS = /\.(mp4|m4v|webm|mov|ogv|mkv)(?:[?#]|$)/i;
const AUDIO_EXTENSIONS = /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus|weba)(?:[?#]|$)/i;

/** Decide what player to mount from the explicit hint or the file extension. */
export function inferMediaType(src: string, explicit?: MediaKind): MediaKind {
  if (explicit) return explicit;
  const clean = src.split(/[?#]/)[0].toLowerCase();
  if (VIDEO_EXTENSIONS.test(clean)) return "video";
  if (AUDIO_EXTENSIONS.test(clean)) return "audio";
  return "image";
}

/** The raw source path for an entry, whether it is a string or an object. */
export function mediaEntrySrc(entry: MediaEntry): string {
  return typeof entry === "string" ? entry : entry.src;
}

/** Turn any entry into the object shape, preserving explicit metadata. */
function asMediaItem(entry: MediaEntry): ProjectMediaItem {
  return typeof entry === "string" ? { src: entry } : entry;
}

/** `"/images/projects/streamly/tv.png"` → `"Tv"` — a readable fallback label. */
export function titleFromPath(path: string, fallback: string): string {
  const clean = path.split(/[?#]/)[0];
  const file = clean.split("/").pop() ?? "";
  const stem = file.replace(/\.[a-z0-9]+$/i, "");
  if (!stem) return fallback;
  return stem
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/** Normalise a whole gallery, building ids/titles/alt text where missing. */
export function normalizeGallery(
  entries: MediaEntry[],
  projectTitle: string,
): NormalizedMedia[] {
  return entries.map((entry, index) => {
    const item = asMediaItem(entry);
    const type = inferMediaType(item.src, item.type);
    const fallbackTitle = `${projectTitle} ${index + 1}`;
    const title = item.title?.trim() || titleFromPath(item.src, fallbackTitle);
    const isAudio = type === "audio";
    return {
      id: `${item.src}#${index}`,
      src: item.src,
      title,
      alt:
        item.alt ??
        (isAudio
          ? `${projectTitle} — ${title} audio`
          : `${projectTitle} — ${title}`),
      type,
      poster: item.poster,
      srtSrc: item.srtSrc,
      caption: item.caption,
      meta: item.meta,
    };
  });
}

/** A still image URL suitable for `<Image>` / next/image covers.
 *  Videos resolve to their poster (never the video file), audio to nothing. */
export function mediaImageSrc(entry?: MediaEntry | null): string | undefined {
  if (!entry) return undefined;
  const item = asMediaItem(entry);
  const type = inferMediaType(item.src, item.type);
  if (type === "image") return item.src;
  if (type === "video") return item.poster;
  return undefined;
}

/** First usable still in a gallery array, for covers, cards and OG images. */
export function firstMediaImage(entries?: MediaEntry[]): string | undefined {
  if (!entries) return undefined;
  for (const entry of entries) {
    const src = mediaImageSrc(entry);
    if (src) return src;
  }
  return undefined;
}

/** The still (or undefined) at a specific index — used by curated sections. */
export function mediaImageAt(
  entries: MediaEntry[] | undefined,
  index: number,
): string | undefined {
  if (!entries) return undefined;
  return mediaImageSrc(entries[index]);
}

/** True when an entry should render through a native media element rather than
 *  next/image — used by consumers that only know how to show pictures. */
export function isPlayableEntry(entry: MediaEntry): boolean {
  const item = asMediaItem(entry);
  return inferMediaType(item.src, item.type) !== "image";
}
