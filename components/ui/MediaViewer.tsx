"use client";

import Image from "next/image";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  IconCaptions,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconDownload,
  IconFullscreen,
  IconMusic,
  IconPause,
  IconPlay,
  IconVolume,
  IconVolumeMuted,
} from "./icons";
import {
  inferMediaType,
  normalizeGallery,
  type MediaEntry,
  type MediaKind,
  type NormalizedMedia,
} from "@/lib/media";
import { cn } from "@/lib/utils";

export type MediaType = MediaKind;

/** A single entry accepted by `<MediaViewer>` — a bare path works too. */
export interface MediaItem {
  /** Stable key; falls back to index + src. */
  id?: string;
  src: string;
  alt?: string;
  /** Toolbar label. Falls back to a title built from the filename. */
  title?: string;
  type?: MediaType;
  poster?: string;
  srtSrc?: string;
  caption?: string;
  meta?: string;
}

type Props = {
  open: boolean;
  /** Mixed gallery entries, in browsing order: image paths or media objects. */
  items: MediaEntry[];
  /** Controlled active index into `items`. */
  index: number;
  /** Shown as the clickable breadcrumb — e.g. the project or gallery name. */
  projectTitle?: string;
  /** Used alongside the title for the dialog's accessible name. */
  category?: string;
  onClose: () => void;
  onIndexChange: (index: number) => void;
  /** Fired when the reader clicks the category crumb (usually: close + scroll). */
  onCategoryClick?: () => void;
};

interface SrtCue {
  start: number;
  end: number;
  text: string;
}

/** `00:01:12,500` → seconds. */
function parseSrtTime(timeStr: string): number {
  const match = timeStr.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!match) return 0;
  return (
    Number(match[1]) * 3600 +
    Number(match[2]) * 60 +
    Number(match[3]) +
    Number(match[4]) / 1000
  );
}

/** Minimal SRT parser — enough for hand-authored subtitle files. */
function parseSrt(raw: string): SrtCue[] {
  const blocks = raw.replace(/\r\n/g, "\n").trim().split(/\n\s*\n/);
  const cues: SrtCue[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    const timeLineIdx = lines.findIndex((line) => line.includes("-->"));
    if (timeLineIdx === -1) continue;
    const [startStr, endStr] = lines[timeLineIdx].split("-->");
    const text = lines
      .slice(timeLineIdx + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .trim();
    if (text) {
      cues.push({
        start: parseSrtTime(startStr),
        end: parseSrtTime(endStr),
        text,
      });
    }
  }
  return cues;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0
    ? `${hours}:${pad(mins)}:${pad(secs)}`
    : `${pad(mins)}:${pad(secs)}`;
}

/** Drives the themed fill of a range slider (see `.media-range` in globals.css). */
function sliderStyle(percent: number): CSSProperties {
  const clamped = Math.max(0, Math.min(100, percent));
  return { "--media-progress": `${clamped}%` } as CSSProperties;
}

function downloadName(title: string, src: string): string {
  const ext = src.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i)?.[1];
  const base =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "media";
  return ext ? `${base}.${ext.toLowerCase()}` : base;
}

/** Circular progress indicator shown while media is loading or buffering. */
function LoadingSpinner({ className = "" }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading media"
      className={`inline-block rounded-full border-2 border-line-strong border-t-ice animate-spin ${className}`}
    />
  );
}

/**
 * Reusable full-screen media viewer for images, video and audio.
 *
 * Feed it `items` (bare image paths or rich media objects) plus a controlled
 * `index`; it owns the complete viewing experience: the 16:9 stage, loading /
 * error states, subtitles, transport controls, keyboard shortcuts, scroll
 * lock, focus return and prev/next navigation.
 *
 * Layout follows the editorial lightbox: a floating close control, a centred
 * preview, and a bottom toolbar. Playable entries grow a second toolbar row
 * with play/pause, scrub, time, volume, captions and fullscreen.
 *
 * Each entry mounts a fresh session keyed by index + source, so navigating
 * always starts paused at 00:00 with clean loading/error state.
 */
export function MediaViewer({
  open,
  items,
  index,
  projectTitle = "Media",
  category = "",
  onClose,
  onIndexChange,
  onCategoryClick,
}: Props) {
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const media = useMemo(
    () => normalizeGallery(items, projectTitle),
    [items, projectTitle],
  );
  const total = media.length;
  const current = media[index];

  // Dialog open/close lifecycle: lock scroll, remember the opener, restore it.
  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
      restoreFocusRef.current?.focus?.();
    };
  }, [open]);

  if (!open || !current) return null;

  return (
    <MediaViewerSession
      key={`${index}:${current.src}`}
      current={current}
      mediaType={inferMediaType(current.src, current.type)}
      index={index}
      total={total}
      projectTitle={projectTitle}
      category={category}
      onClose={onClose}
      onIndexChange={onIndexChange}
      onCategoryClick={onCategoryClick}
    />
  );
}

type SessionProps = {
  current: NormalizedMedia;
  mediaType: MediaKind;
  index: number;
  total: number;
  projectTitle: string;
  category: string;
  onClose: () => void;
  onIndexChange: (index: number) => void;
  onCategoryClick?: () => void;
};

/** One mounted viewer session for a single entry — playback state lives here. */
function MediaViewerSession({
  current,
  mediaType,
  index,
  total,
  projectTitle,
  category,
  onClose,
  onIndexChange,
  onCategoryClick,
}: SessionProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const mobileCloseRef = useRef<HTMLButtonElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const volumeControlRef = useRef<HTMLDivElement>(null);

  const playable = mediaType === "video" || mediaType === "audio";
  const hasCaptions = Boolean(current.srtSrc || current.caption);

  const [loaded, setLoaded] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isLoading, setIsLoading] = useState(playable);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [cues, setCues] = useState<SrtCue[]>([]);
  const [showCaptions, setShowCaptions] = useState(true);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [centerVisible, setCenterVisible] = useState(true);

  const pointerTypeRef = useRef<string>("mouse");
  const lastVolumeRef = useRef(1);
  const centerTimerRef = useRef<number | null>(null);
  const touchStartX = useRef<number | null>(null);

  const loading = mediaType === "image" ? !loaded : isLoading;

  const clearCenterTimer = useCallback(() => {
    if (centerTimerRef.current !== null) {
      window.clearTimeout(centerTimerRef.current);
      centerTimerRef.current = null;
    }
  }, []);

  const scheduleCenterHide = useCallback(
    (delay: number) => {
      clearCenterTimer();
      setCenterVisible(true);
      centerTimerRef.current = window.setTimeout(
        () => setCenterVisible(false),
        delay,
      );
    },
    [clearCenterTimer],
  );

  const revealCenter = useCallback(() => {
    if (isPlaying) scheduleCenterHide(2200);
    else setCenterVisible(true);
  }, [isPlaying, scheduleCenterHide]);

  const togglePlay = useCallback(() => {
    if (!playable) return;
    const next = !isPlaying;
    setIsPlaying(next);
    if (next) scheduleCenterHide(2000);
    else {
      clearCenterTimer();
      setCenterVisible(true);
    }
  }, [playable, isPlaying, scheduleCenterHide, clearCenterTimer]);

  const goPrev = useCallback(() => {
    if (index > 0) onIndexChange(index - 1);
  }, [index, onIndexChange]);

  const goNext = useCallback(() => {
    if (index < total - 1) onIndexChange(index + 1);
  }, [index, total, onIndexChange]);

  const toggleMute = useCallback(() => {
    const nextMuted = !isMuted;
    const nextVolume =
      !nextMuted && volume === 0 ? lastVolumeRef.current || 0.8 : volume;
    setIsMuted(nextMuted);
    setVolume(nextVolume);
  }, [isMuted, volume]);

  const handleVolumeChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextVolume = Number(event.target.value);
    if (nextVolume > 0) lastVolumeRef.current = nextVolume;
    setVolume(nextVolume);
    setIsMuted(nextVolume === 0);
  };

  const handleSeek = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextTime = Number(event.target.value);
    setCurrentTime(nextTime);
    const el = mediaRef.current;
    if (el) {
      try {
        el.currentTime = nextTime;
      } catch {
        /* seeking before metadata is ready — ignore */
      }
    }
  };

  const toggleFullscreen = useCallback(() => {
    const target = mediaRef.current ?? stageRef.current;
    if (!target) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => { });
    } else if (target.requestFullscreen) {
      target.requestFullscreen().catch(() => { });
    }
  }, []);

  // Apply play / mute / volume intent to the mounted media element.
  useEffect(() => {
    const el = mediaRef.current;
    if (!el) return;
    el.volume = volume;
    el.muted = isMuted;
    if (isPlaying) {
      const playback = el.play();
      if (playback && typeof playback.catch === "function") {
        playback.catch(() => {
          setIsPlaying(false);
          setCenterVisible(true);
        });
      }
    } else {
      el.pause();
    }
  }, [isPlaying, volume, isMuted]);

  // Focus the close control when the session mounts.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (window.innerWidth < 640) mobileCloseRef.current?.focus();
      else closeRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // Fetch and parse subtitles for this entry.
  useEffect(() => {
    if (!current.srtSrc) return;
    let cancelled = false;
    fetch(current.srtSrc)
      .then((response) => (response.ok ? response.text() : ""))
      .then((text) => {
        if (!cancelled && text) setCues(parseSrt(text));
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [current.srtSrc]);

  // Clear the centre-button timer on unmount.
  useEffect(() => clearCenterTimer, [clearCenterTimer]);

  // Keyboard: Escape closes, arrows navigate, Space/M/F drive the player.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      const inField =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable);
      const onButton =
        target instanceof HTMLButtonElement ||
        target instanceof HTMLAnchorElement;

      if (event.key === "Escape") {
        if (volumeOpen) setVolumeOpen(false);
        else onClose();
        return;
      }
      if (inField) return;

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goPrev();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goNext();
      } else if (event.code === "Space" && playable && !onButton) {
        event.preventDefault();
        togglePlay();
      } else if ((event.key === "m" || event.key === "M") && playable) {
        toggleMute();
      } else if (event.key === "f" || event.key === "F") {
        toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    volumeOpen,
    onClose,
    goPrev,
    goNext,
    playable,
    togglePlay,
    toggleMute,
    toggleFullscreen,
  ]);

  // Close the volume popover when tapping elsewhere.
  useEffect(() => {
    if (!volumeOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!volumeControlRef.current?.contains(event.target as Node)) {
        setVolumeOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () =>
      window.removeEventListener("pointerdown", onPointerDown, true);
  }, [volumeOpen]);

  const isLast = index >= total - 1;
  const activeCue = cues.find(
    (cue) => currentTime >= cue.start && currentTime <= cue.end,
  );
  const captionText = showCaptions
    ? activeCue?.text ?? current.caption ?? null
    : null;
  const effectiveVolume = isMuted ? 0 : volume;
  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
  const showCenterButton =
    mediaType === "video" && !loading && !mediaError && (!isPlaying || centerVisible);
  const download = downloadName(current.title, current.src);

  const mediaHandlers = {
    onLoadedMetadata: (event: React.SyntheticEvent<HTMLMediaElement>) => {
      const total = event.currentTarget.duration;
      setDuration(Number.isFinite(total) ? total : 0);
      setIsLoading(false);
    },
    onCanPlay: () => setIsLoading(false),
    onPlaying: () => {
      setIsPlaying(true);
      setIsLoading(false);
    },
    onPlay: () => setIsPlaying(true),
    onPause: () => setIsPlaying(false),
    onWaiting: () => setIsLoading(true),
    onStalled: () => setIsLoading(true),
    onSeeking: (event: React.SyntheticEvent<HTMLMediaElement>) => {
      if (event.currentTarget.readyState < 3) setIsLoading(true);
    },
    onSeeked: () => setIsLoading(false),
    onTimeUpdate: (event: React.SyntheticEvent<HTMLMediaElement>) =>
      setCurrentTime(event.currentTarget.currentTime),
    onDurationChange: (event: React.SyntheticEvent<HTMLMediaElement>) => {
      const total = event.currentTarget.duration;
      setDuration(Number.isFinite(total) ? total : 0);
    },
    onEnded: (event: React.SyntheticEvent<HTMLMediaElement>) => {
      const total = event.currentTarget.duration;
      setIsPlaying(false);
      setIsLoading(false);
      setCenterVisible(true);
      setCurrentTime(Number.isFinite(total) ? total : 0);
    },
    onError: () => {
      setIsLoading(false);
      setIsPlaying(false);
      setCenterVisible(true);
      setMediaError("This file could not be played. Try downloading it instead.");
    },
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        category
          ? `${projectTitle} / ${current.title} — ${category} media viewer`
          : `${projectTitle} / ${current.title} — media viewer`
      }
      className="fixed inset-0 z-[100] flex flex-col justify-between bg-obsidian/97 backdrop-blur-sm sm:justify-start"
    >
      {/* ── Mobile top header: info + close button placed safely above the media ── */}
      <div className="flex items-center justify-between border-b border-line bg-elevated/90 px-4 py-2.5 sm:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onCategoryClick}
            className="truncate font-display text-[0.75rem] font-semibold uppercase tracking-[0.1em] text-ice"
          >
            {projectTitle}
          </button>
          <span aria-hidden="true" className="text-line-strong">/</span>
          <span className="font-display text-[0.6875rem] font-medium tracking-[0.08em] text-muted tabular-nums">
            {index + 1} of {total}
          </span>
        </div>
        <button
          ref={mobileCloseRef}
          type="button"
          onClick={onClose}
          aria-label="Close media viewer"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line-strong bg-panel text-stark transition-colors hover:border-stark"
        >
          <IconClose className="h-4 w-4" />
        </button>
      </div>

      {/* ── Desktop Close: floats free top-right ── */}
      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        aria-label="Close media viewer"
        className="hidden sm:flex absolute right-5 top-5 z-20 h-12 w-12 items-center justify-center rounded-full border border-line-strong bg-elevated/90 text-stark backdrop-blur-sm transition-colors hover:border-stark hover:bg-panel lg:right-7 lg:top-7"
      >
        <IconClose className="h-5 w-5" />
      </button>

      {/* ── Main preview: shown at the top on mobile, centred on desktop ── */}
      <div className="flex min-h-0 flex-col items-center justify-start px-2 pt-2 sm:flex-1 sm:justify-center sm:px-6 sm:pt-8">
        <div className="relative flex w-full max-w-[96vw] items-center justify-center sm:max-w-[88vw] lg:max-w-[74vw]">
          <div
            ref={stageRef}
            onPointerMove={playable ? revealCenter : undefined}
            onPointerLeave={
              playable
                ? () => {
                  if (isPlaying) scheduleCenterHide(600);
                }
                : undefined
            }
            onTouchStart={(event) => {
              touchStartX.current = event.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(event) => {
              if (touchStartX.current === null) return;
              const endX = event.changedTouches[0]?.clientX ?? touchStartX.current;
              const diff = touchStartX.current - endX;
              if (Math.abs(diff) > 45) {
                if (diff > 0) goNext();
                else goPrev();
              }
              touchStartX.current = null;
            }}
            className={cn(
              "group relative aspect-video w-full overflow-hidden bg-elevated border border-line sm:border-0",
              mediaType === "image" && loading && "animate-pulse",
            )}
          >
            {mediaType === "image" && (
              <Image
                src={current.src}
                alt={current.alt ?? current.title}
                fill
                priority
                sizes="(max-width: 640px) 96vw, (max-width: 1024px) 88vw, 74vw"
                className="object-contain"
                onLoad={() => setLoaded(true)}
                onError={() => setLoaded(true)}
              />
            )}

            {mediaType === "video" && (
              <video
                key={current.src}
                ref={(el) => {
                  mediaRef.current = el;
                }}
                src={current.src}
                poster={current.poster}
                playsInline
                preload="metadata"
                onClick={togglePlay}
                onDoubleClick={toggleFullscreen}
                className="absolute inset-0 h-full w-full cursor-pointer object-contain"
                {...mediaHandlers}
              />
            )}

            {mediaType === "audio" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center">
                <audio
                  key={current.src}
                  ref={(el) => {
                    mediaRef.current = el;
                  }}
                  src={current.src}
                  preload="metadata"
                  {...mediaHandlers}
                />
                <span className="flex h-20 w-20 items-center justify-center rounded-full border border-line-strong bg-panel text-ice sm:h-24 sm:w-24">
                  <IconMusic className="h-9 w-9 sm:h-10 sm:w-10" />
                </span>
                <div className="flex flex-col gap-1">
                  <p className="font-display text-[1.125rem] font-extrabold uppercase tracking-[0.02em] text-stark sm:text-[1.5rem]">
                    {current.title}
                  </p>
                  {current.meta && (
                    <p className="font-display text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-ice">
                      {current.meta}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? "Pause audio" : "Play audio"}
                  className="flex h-14 w-14 items-center justify-center rounded-full border border-line-strong bg-stark text-obsidian transition-colors hover:bg-ice sm:h-16 sm:w-16"
                >
                  {isPlaying ? (
                    <IconPause className="h-6 w-6" />
                  ) : (
                    <IconPlay className="ml-0.5 h-6 w-6" />
                  )}
                </button>
              </div>
            )}

            {/* Buffering / loading spinner (video and audio). */}
            {playable && loading && !mediaError && (
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <LoadingSpinner className="h-10 w-10 sm:h-12 sm:w-12" />
              </span>
            )}

            {/* Big centre play/pause affordance for video. */}
            {showCenterButton && (
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? "Pause video" : "Play video"}
                className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-line-strong bg-obsidian/80 text-stark backdrop-blur-sm transition-all duration-200 hover:border-stark hover:bg-panel sm:h-16 sm:w-16"
              >
                {isPlaying ? (
                  <IconPause className="h-6 w-6" />
                ) : (
                  <IconPlay className="ml-0.5 h-6 w-6" />
                )}
              </button>
            )}

            {/* Subtitles / static caption. */}
            {captionText && !mediaError && (
              <div className="pointer-events-none absolute inset-x-4 bottom-4 flex justify-center">
                <span className="max-w-full rounded-sm border border-line-strong bg-obsidian/90 px-3 py-1.5 text-center font-display text-[0.8125rem] font-semibold leading-[1.4] tracking-[0.02em] text-ice sm:text-[0.9375rem]">
                  {captionText}
                </span>
              </div>
            )}

            {/* Unsupported / failed media. */}
            {mediaError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-obsidian/90 px-6 text-center">
                <p className="max-w-[42ch] font-display text-[0.875rem] font-semibold uppercase tracking-[0.06em] text-soft">
                  {mediaError}
                </p>
                <a
                  href={current.src}
                  download={download}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-stark px-5 font-display text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-obsidian transition-colors hover:bg-ice"
                >
                  <span>Download file</span>
                  <IconDownload className="h-4 w-4" />
                </a>
              </div>
            )}
          </div>
        </div>

        {/* Current title on mobile directly under the preview. */}
        <div className="mt-2.5 w-full px-2 sm:hidden">
          <p className="truncate text-center font-display text-[0.9375rem] font-bold uppercase tracking-[0.02em] text-stark">
            {current.title}
          </p>
          {current.meta && (
            <p className="mt-1 truncate text-center font-display text-[0.6875rem] font-semibold uppercase tracking-[0.1em] text-muted">
              {current.meta}
            </p>
          )}
        </div>
      </div>

      {/* ── Bottom toolbar ── */}
      <div className="mx-3 mb-3 rounded-2xl border border-line bg-elevated/95 px-3 py-2.5 backdrop-blur-md sm:mx-5 sm:mb-5 sm:rounded-3xl sm:px-6 sm:py-0 lg:mx-5 lg:mb-5 lg:px-[26px]">
        <div className="flex flex-wrap items-center justify-between gap-3 sm:h-[76px] sm:flex-nowrap sm:gap-x-6 sm:py-0">
          {/* Navigation */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={goPrev}
              disabled={index === 0}
              aria-label="Previous media"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-line-strong text-stark transition-colors hover:border-stark hover:bg-panel disabled:cursor-not-allowed disabled:border-line disabled:text-muted disabled:opacity-45 disabled:hover:bg-transparent sm:h-11 sm:w-11 lg:h-12 lg:w-12"
            >
              <IconChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              disabled={isLast}
              aria-label="Next media"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-line-strong text-stark transition-colors hover:border-stark hover:bg-panel disabled:cursor-not-allowed disabled:border-line disabled:text-muted disabled:opacity-45 disabled:hover:bg-transparent sm:h-11 sm:w-11 lg:h-12 lg:w-12"
            >
              <IconChevronRight className="h-5 w-5" />
            </button>
            <span className="pl-1 font-display text-[0.6875rem] font-semibold uppercase tracking-[0.1em] text-muted tabular-nums sm:hidden">
              {index + 1} / {total}
            </span>
          </div>

          {/* Breadcrumb + title — desktop / tablet full inline row */}
          <div className="hidden min-w-0 flex-1 items-center gap-2.5 overflow-hidden sm:flex sm:gap-3">
            <button
              type="button"
              onClick={onCategoryClick}
              className="shrink-0 font-display text-[0.6875rem] font-semibold uppercase leading-none tracking-[0.12em] text-ice transition-colors hover:text-stark sm:text-[0.8125rem]"
            >
              {projectTitle}
            </button>
            <span aria-hidden="true" className="shrink-0 text-line-strong">
              /
            </span>
            <span className="truncate font-display text-[0.9375rem] font-extrabold uppercase leading-none tracking-[0.02em] text-stark sm:text-[1.25rem]">
              {current.title}
            </span>
            <span className="ml-auto shrink-0 font-display text-[0.6875rem] font-semibold uppercase tracking-[0.1em] text-muted tabular-nums">
              {index + 1} / {total}
            </span>
          </div>

          {/* Download */}
          <a
            href={current.src}
            download={download}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-stark px-4 font-display text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-obsidian transition-colors hover:bg-ice sm:h-11 sm:px-5 sm:text-[0.75rem] lg:h-12 lg:px-7 lg:text-[0.8125rem]"
          >
            <span>Download</span>
            <IconDownload className="h-4 w-4" />
          </a>
        </div>

        {/* Transport row — video and audio only. */}
        {playable && (
          <div className="flex items-center gap-2 border-t border-line py-2.5 sm:gap-3">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? "Pause" : "Play"}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line-strong bg-panel text-stark transition-colors hover:border-stark hover:bg-obsidian sm:h-10 sm:w-10"
            >
              {isPlaying ? (
                <IconPause className="h-4 w-4" />
              ) : (
                <IconPlay className="ml-0.5 h-4 w-4" />
              )}
            </button>

            <span className="hidden shrink-0 font-display text-[0.6875rem] font-semibold tracking-[0.08em] text-muted tabular-nums sm:inline">
              {formatTime(currentTime)}
            </span>

            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.1}
              value={Math.min(currentTime, duration || 100)}
              onChange={handleSeek}
              aria-label="Playback progress"
              className="media-range h-1 flex-1 cursor-pointer"
              style={sliderStyle(progressPercent)}
            />

            <span className="hidden shrink-0 font-display text-[0.6875rem] font-semibold tracking-[0.08em] text-muted tabular-nums sm:inline">
              {formatTime(duration)}
            </span>

            {/* Volume: hover on desktop, tap on touch. */}
            <div
              ref={volumeControlRef}
              onPointerDown={(event) => {
                pointerTypeRef.current = event.pointerType || "mouse";
              }}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") setVolumeOpen(true);
              }}
              onPointerLeave={(event) => {
                if (event.pointerType === "mouse") setVolumeOpen(false);
              }}
              className="relative flex shrink-0 items-center"
            >
              <button
                type="button"
                onClick={(event) => {
                  const isKeyboard = event.detail === 0;
                  if (isKeyboard || pointerTypeRef.current === "mouse") {
                    toggleMute();
                  } else {
                    setVolumeOpen((prev) => !prev);
                  }
                }}
                onFocus={(event) => {
                  if (event.currentTarget.matches(":focus-visible")) {
                    setVolumeOpen(true);
                  }
                }}
                onBlur={(event) => {
                  if (
                    !volumeControlRef.current?.contains(
                      event.relatedTarget as Node | null,
                    )
                  ) {
                    setVolumeOpen(false);
                  }
                }}
                aria-label={effectiveVolume === 0 ? "Unmute" : "Mute"}
                aria-haspopup="true"
                aria-expanded={volumeOpen}
                className="flex h-9 w-9 items-center justify-center rounded-full text-stark transition-colors hover:text-ice"
              >
                {effectiveVolume === 0 ? (
                  <IconVolumeMuted className="h-4 w-4" />
                ) : (
                  <IconVolume className="h-4 w-4" />
                )}
              </button>

              <div
                className={cn(
                  "absolute bottom-full left-1/2 z-30 -translate-x-1/2 pb-2 transition-all duration-150",
                  volumeOpen
                    ? "visible translate-y-0 opacity-100"
                    : "invisible translate-y-1 opacity-0",
                )}
              >
                <div className="flex flex-col items-center gap-2 rounded-md border border-line-strong bg-panel px-2 py-3 shadow-xl">
                  <div className="relative flex h-20 w-5 items-center justify-center">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={effectiveVolume}
                      onChange={handleVolumeChange}
                      aria-label="Volume"
                      aria-orientation="vertical"
                      aria-valuetext={`${Math.round(effectiveVolume * 100)}%`}
                      title={`Volume ${Math.round(effectiveVolume * 100)}%`}
                      className="media-range media-range-vertical cursor-pointer touch-none"
                      style={sliderStyle(effectiveVolume * 100)}
                    />
                  </div>
                  <span className="w-8 text-center font-display text-[0.625rem] font-semibold tracking-[0.08em] text-muted tabular-nums">
                    {Math.round(effectiveVolume * 100)}%
                  </span>
                </div>
              </div>
            </div>

            {hasCaptions && (
              <button
                type="button"
                onClick={() => setShowCaptions((prev) => !prev)}
                aria-label={showCaptions ? "Turn captions off" : "Turn captions on"}
                aria-pressed={showCaptions}
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors",
                  showCaptions
                    ? "bg-panel text-ice"
                    : "text-muted hover:text-stark",
                )}
              >
                <IconCaptions className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label="Toggle fullscreen"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-stark transition-colors hover:text-ice"
            >
              <IconFullscreen className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default MediaViewer;
