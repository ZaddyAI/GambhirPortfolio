"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  IconCaptions,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconDownload,
  IconExpand,
  IconMusic,
  IconPause,
  IconPlay,
  IconVolume,
  IconVolumeMuted,
} from "./icons";

export type MediaType = "image" | "video" | "audio";

export interface MediaItem {
  id: string;
  title: string;
  src: string;
  type?: MediaType;
  poster?: string;
  srtSrc?: string;
  caption?: string;
  meta?: string;
}

interface SrtCue {
  start: number;
  end: number;
  text: string;
}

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

function parseSrt(raw: string): SrtCue[] {
  const blocks = raw.replace(/\r\n/g, "\n").trim().split(/\n\s*\n/);
  const cues: SrtCue[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    const timeLineIdx = lines.findIndex((l) => l.includes("-->"));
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

interface MediaViewerProps {
  items: MediaItem[];
  collectionName?: string;
  activeIndex?: number;
  onIndexChange?: (index: number) => void;
  /** Optional modal-compatibility props for existing lightbox callers. */
  open?: boolean;
  index?: number;
  projectTitle?: string;
  category?: string;
  onClose?: () => void;
  onCategoryClick?: () => void;
}

function inferMediaType(item: MediaItem): MediaType {
  if (item.type) return item.type;
  const lower = item.src.toLowerCase();
  if (/\.(mp4|webm|ogg|mov)(\?|$)/.test(lower)) return "video";
  if (/\.(mp3|wav|ogg|m4a|aac|flac)(\?|$)/.test(lower)) return "audio";
  return "image";
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** Drives the themed fill of a range slider (see `.media-range` in globals.css). */
function sliderStyle(percent: number): CSSProperties {
  const clamped = Math.max(0, Math.min(100, percent));
  return { "--media-progress": `${clamped}%` } as CSSProperties;
}

/** Circular progress indicator shown while media is buffering or loading. */
function LoadingSpinner({ className = "" }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading media"
      className={`inline-block rounded-full border-2 border-line-strong border-t-ice animate-spin ${className}`}
    />
  );
}

export function MediaViewer({
  items,
  collectionName = "PORTFOLIO",
  activeIndex: controlledActiveIndex,
  index: controlledLegacyIndex,
  onIndexChange,
  open,
  projectTitle,
  onClose,
}: MediaViewerProps) {
  const [internalIndex, setInternalIndex] = useState(0);
  const [expanded, setExpanded] = useState(false);

  // Both the inline and the expanded viewer mount their own <video>/<audio>.
  // They share the state below so playback stays in sync when switching views.
  const inlineMediaRef = useRef<HTMLMediaElement | null>(null);
  const expandedMediaRef = useRef<HTMLMediaElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [showCaptions, setShowCaptions] = useState(true);
  const [downloadToast, setDownloadToast] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [srtCues, setSrtCues] = useState<SrtCue[]>([]);
  const [centerVisible, setCenterVisible] = useState(true);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const volumeControlRef = useRef<HTMLDivElement | null>(null);
  const pointerTypeRef = useRef<string>("mouse");
  const lastVolumeRef = useRef(1);
  const centerTimerRef = useRef<number | null>(null);
  const touchStartX = useRef<number | null>(null);

  const controlledIndex =
    controlledActiveIndex !== undefined ? controlledActiveIndex : controlledLegacyIndex;
  const currentIndex = controlledIndex !== undefined ? controlledIndex : internalIndex;
  const safeIndex = items.length > 0 ? Math.max(0, Math.min(currentIndex, items.length - 1)) : 0;
  const activeItem = items[safeIndex];
  const mediaType = activeItem ? inferMediaType(activeItem) : "image";
  const resolvedCollectionName = projectTitle || collectionName;

  const getActiveMedia = useCallback(
    () => (expanded ? expandedMediaRef.current : inlineMediaRef.current),
    [expanded]
  );

  const getAllMedia = useCallback(
    () =>
      [inlineMediaRef.current, expandedMediaRef.current].filter(
        (el): el is HTMLMediaElement => el !== null
      ),
    []
  );

  const setIndex = useCallback(
    (next: number) => {
      if (items.length === 0) return;
      const bounded = Math.max(0, Math.min(next, items.length - 1));
      if (onIndexChange) {
        onIndexChange(bounded);
      } else {
        setInternalIndex(bounded);
      }
    },
    [items.length, onIndexChange]
  );

  const handlePrev = useCallback(() => {
    if (safeIndex > 0) setIndex(safeIndex - 1);
  }, [safeIndex, setIndex]);

  const handleNext = useCallback(() => {
    if (safeIndex < items.length - 1) setIndex(safeIndex + 1);
  }, [safeIndex, items.length, setIndex]);

  // Track item changes so a new clip always starts from a clean, paused state
  // and never inherits the previous item's play intent.
  const lastItemIdRef = useRef(activeItem?.id);

  // Reset playback when the active item changes, then apply play / volume /
  // mute intent to the active element and silence the inactive one.
  useEffect(() => {
    const all = getAllMedia();

    if (lastItemIdRef.current !== activeItem?.id) {
      lastItemIdRef.current = activeItem?.id;
      setIsPlaying(false);
      setIsLoading(true);
      setCurrentTime(0);
      setDuration(0);
      all.forEach((el) => {
        el.pause();
        el.volume = volume;
        el.muted = isMuted;
        try {
          el.currentTime = 0;
        } catch {
          /* ignore */
        }
      });
      return;
    }

    const active = getActiveMedia();
    all.forEach((el) => {
      if (el !== active) el.pause();
    });
    if (!active) return;

    active.volume = volume;
    active.muted = isMuted;

    if (isPlaying) {
      const playback = active.play();
      if (playback && typeof playback.catch === "function") {
        playback.catch(() => setIsPlaying(false));
      }
    } else {
      active.pause();
    }
    // View switches are handled by the sync effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeItem?.id, isPlaying, volume, isMuted]);

  // Images that are already complete (e.g. from cache) should never leave the
  // loading spinner visible after an item switch.
  useEffect(() => {
    if (mediaType !== "image") return;
    const img = imageRef.current;
    if (img?.complete && img.naturalWidth > 0) setIsLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeItem?.id, mediaType]);

  // When switching between the inline and expanded viewer, move the position
  // and playback state over to the newly active element.
  useEffect(() => {
    const active = getActiveMedia();
    getAllMedia().forEach((el) => {
      if (el !== active) el.pause();
    });
    if (!active) return;

    active.volume = volume;
    active.muted = isMuted;
    if (Number.isFinite(currentTime) && Math.abs(active.currentTime - currentTime) > 0.2) {
      try {
        active.currentTime = currentTime;
      } catch {
        /* ignore */
      }
    }
    if (isPlaying) {
      active.play().catch(() => {});
    } else {
      active.pause();
    }
    // Only react to view changes; playback values are handled by the effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

  // Fetch & parse SRT subtitles when srtSrc is provided
  useEffect(() => {
    setSrtCues([]);
    if (!activeItem?.srtSrc) return;
    let cancelled = false;
    fetch(activeItem.srtSrc)
      .then((res) => (res.ok ? res.text() : ""))
      .then((text) => {
        if (!cancelled && text) setSrtCues(parseSrt(text));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeItem?.srtSrc]);

  const activeCue = srtCues.find((c) => currentTime >= c.start && currentTime <= c.end);

  const clearCenterTimer = useCallback(() => {
    if (centerTimerRef.current !== null) {
      window.clearTimeout(centerTimerRef.current);
      centerTimerRef.current = null;
    }
  }, []);

  // Show the big center button briefly while playing, like a real player.
  useEffect(() => {
    clearCenterTimer();
    setCenterVisible(true);
    if (isPlaying) {
      centerTimerRef.current = window.setTimeout(() => setCenterVisible(false), 2000);
    }
    return clearCenterTimer;
  }, [isPlaying, clearCenterTimer]);

  const revealCenter = useCallback(() => {
    clearCenterTimer();
    setCenterVisible(true);
    if (isPlaying) {
      centerTimerRef.current = window.setTimeout(() => setCenterVisible(false), 2200);
    }
  }, [isPlaying, clearCenterTimer]);

  // Keyboard navigation & Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (volumeOpen) setVolumeOpen(false);
        else if (expanded) setExpanded(false);
        else if (onClose) onClose();
      } else if (e.key === "ArrowLeft") {
        handlePrev();
      } else if (e.key === "ArrowRight") {
        handleNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expanded, volumeOpen, handlePrev, handleNext, onClose]);

  // Close the touch-opened volume popover when tapping elsewhere.
  useEffect(() => {
    if (!volumeOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!volumeControlRef.current?.contains(e.target as Node)) {
        setVolumeOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [volumeOpen]);

  // Lock body scroll in expanded mode
  useEffect(() => {
    if (!expanded) return;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [expanded]);

  const togglePlay = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setIsPlaying((prev) => !prev);
  };

  const handleMediaPlay = (el: HTMLMediaElement) => {
    if (el === getActiveMedia()) setIsPlaying(true);
  };

  const handleMediaPause = (el: HTMLMediaElement) => {
    if (el === getActiveMedia()) {
      setIsPlaying(false);
      setIsLoading(false);
    }
  };

  const handleMediaLoadStart = (el: HTMLMediaElement) => {
    if (el === getActiveMedia()) setIsLoading(true);
  };

  const handleMediaLoaded = (el: HTMLMediaElement) => {
    if (el === getActiveMedia()) setIsLoading(false);
  };

  const handleMediaWaiting = (el: HTMLMediaElement) => {
    if (el === getActiveMedia()) setIsLoading(true);
  };

  const handleMediaPlaying = (el: HTMLMediaElement) => {
    if (el === getActiveMedia()) setIsLoading(false);
  };

  const handleMediaSeeking = (el: HTMLMediaElement) => {
    if (el === getActiveMedia() && el.readyState < 3) setIsLoading(true);
  };

  const handleTimeUpdate = (el: HTMLMediaElement) => {
    if (el === getActiveMedia()) setCurrentTime(el.currentTime);
  };

  const handleEnded = (el: HTMLMediaElement) => {
    if (el !== getActiveMedia()) return;
    setIsPlaying(false);
    setIsLoading(false);
    setCurrentTime(el.duration || 0);
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextMuted = !isMuted;
    const nextVolume = !nextMuted && volume === 0 ? lastVolumeRef.current || 0.8 : volume;
    setIsMuted(nextMuted);
    setVolume(nextVolume);
    getAllMedia().forEach((el) => {
      el.muted = nextMuted;
      el.volume = nextVolume;
    });
  };

  // Mouse users mute with a click (hover already reveals the slider).
  // Touch/pen users tap the icon to reveal/hide the vertical volume slider.
  const handleVolumeClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const isKeyboard = e.detail === 0;
    if (isKeyboard || pointerTypeRef.current === "mouse") {
      toggleMute(e);
    } else {
      setVolumeOpen((prev) => !prev);
    }
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVolume = Number(e.target.value);
    const nextMuted = nextVolume === 0;
    if (nextVolume > 0) lastVolumeRef.current = nextVolume;
    setVolume(nextVolume);
    setIsMuted(nextMuted);
    getAllMedia().forEach((el) => {
      el.volume = nextVolume;
      el.muted = nextMuted;
    });
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    const nextTime = Number(e.target.value);
    setCurrentTime(nextTime);
    getAllMedia().forEach((el) => {
      try {
        el.currentTime = nextTime;
      } catch {
        /* ignore */
      }
    });
  };

  if (open === false || !activeItem) return null;

  const isFirst = safeIndex === 0;
  const isLast = safeIndex === items.length - 1;
  const effectiveVolume = isMuted ? 0 : volume;
  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;

  const renderViewer = (isExpandedMode: boolean) => (
    <div
      className={
        isExpandedMode
          ? "w-full h-full flex flex-col gap-3"
          : "w-full flex flex-col gap-3"
      }
      data-component-id="media-viewer"
      onClick={(e) => e.stopPropagation()}
    >
      {/* 1. Media Display Area */}
      <div
        ref={frameRef}
        onPointerMove={mediaType === "video" ? revealCenter : undefined}
        onPointerLeave={
          mediaType === "video"
            ? () => {
                if (isPlaying) {
                  clearCenterTimer();
                  centerTimerRef.current = window.setTimeout(() => setCenterVisible(false), 600);
                }
              }
            : undefined
        }
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null) return;
          const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
          const diff = touchStartX.current - endX;
          if (Math.abs(diff) > 45) {
            if (diff > 0) handleNext();
            else handlePrev();
          }
          touchStartX.current = null;
        }}
        className={`relative w-full bg-obsidian border border-line-strong rounded-md overflow-hidden flex flex-col justify-between ${
          isExpandedMode ? "flex-1 min-h-0" : "h-[240px] sm:h-[360px] md:h-[460px]"
        }`}
      >
        {/* Top-right close button (expanded mode) */}
        {isExpandedMode && (
          <button
            type="button"
            onClick={() => setExpanded(false)}
            aria-label="Close expanded viewer"
            className="absolute top-3 right-3 z-20 w-9 h-9 rounded-full bg-obsidian/85 border border-line-strong text-stark flex items-center justify-center hover:border-ice hover:text-ice transition-colors"
          >
            <IconClose className="w-4 h-4" />
          </button>
        )}

        {/* Media Renderer */}
        <div className="relative flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4">
          {mediaType === "image" && (
            <>
              <img
                ref={imageRef}
                src={activeItem.src}
                alt={activeItem.title}
                onLoad={() => setIsLoading(false)}
                onError={() => setIsLoading(false)}
                className="max-w-full max-h-full object-contain transition-opacity"
              />
              {isLoading && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <LoadingSpinner className="w-10 h-10 sm:w-12 sm:h-12" />
                </div>
              )}
            </>
          )}

          {mediaType === "video" && (
            <>
              <video
                key={activeItem.id}
                ref={(el) => {
                  if (isExpandedMode) expandedMediaRef.current = el;
                  else inlineMediaRef.current = el;
                }}
                src={activeItem.src}
                poster={activeItem.poster}
                playsInline
                preload="metadata"
                onClick={togglePlay}
                onLoadStart={(e) => handleMediaLoadStart(e.currentTarget)}
                onLoadedMetadata={(e) => {
                  setDuration(e.currentTarget.duration);
                  handleMediaLoaded(e.currentTarget);
                }}
                onCanPlay={(e) => handleMediaLoaded(e.currentTarget)}
                onPlaying={(e) => handleMediaPlaying(e.currentTarget)}
                onWaiting={(e) => handleMediaWaiting(e.currentTarget)}
                onSeeking={(e) => handleMediaSeeking(e.currentTarget)}
                onSeeked={(e) => handleMediaLoaded(e.currentTarget)}
                onStalled={(e) => handleMediaWaiting(e.currentTarget)}
                onError={(e) => handleMediaLoaded(e.currentTarget)}
                onPlay={(e) => handleMediaPlay(e.currentTarget)}
                onPause={(e) => handleMediaPause(e.currentTarget)}
                onTimeUpdate={(e) => handleTimeUpdate(e.currentTarget)}
                onDurationChange={(e) => setDuration(e.currentTarget.duration)}
                onEnded={(e) => handleEnded(e.currentTarget)}
                className="max-w-full max-h-full object-contain cursor-pointer"
              />
              {isLoading && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <LoadingSpinner className="w-10 h-10 sm:w-12 sm:h-12" />
                </div>
              )}
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? "Pause video" : "Play video"}
                className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-obsidian/85 backdrop-blur-sm text-stark border border-line-strong flex items-center justify-center hover:border-ice hover:text-ice transition-all duration-300 ${
                  centerVisible && !isLoading
                    ? "opacity-100 scale-100"
                    : "opacity-0 scale-90 pointer-events-none"
                }`}
              >
                {isPlaying ? (
                  <IconPause className="w-6 h-6" />
                ) : (
                  <IconPlay className="w-6 h-6 ml-0.5" />
                )}
              </button>
              {showCaptions && activeCue && (
                <div className="pointer-events-none absolute bottom-4 inset-x-4 flex justify-center">
                  <span className="px-3 py-1 rounded bg-obsidian/90 border border-line-strong font-sans text-sm text-ice-bright text-center">
                    {activeCue.text}
                  </span>
                </div>
              )}
            </>
          )}

          {mediaType === "audio" && (
            <>
              <audio
                key={activeItem.id}
                ref={(el) => {
                  if (isExpandedMode) expandedMediaRef.current = el;
                  else inlineMediaRef.current = el;
                }}
                src={activeItem.src}
                preload="metadata"
                onLoadStart={(e) => handleMediaLoadStart(e.currentTarget)}
                onLoadedMetadata={(e) => {
                  setDuration(e.currentTarget.duration);
                  handleMediaLoaded(e.currentTarget);
                }}
                onCanPlay={(e) => handleMediaLoaded(e.currentTarget)}
                onPlaying={(e) => handleMediaPlaying(e.currentTarget)}
                onWaiting={(e) => handleMediaWaiting(e.currentTarget)}
                onSeeking={(e) => handleMediaSeeking(e.currentTarget)}
                onSeeked={(e) => handleMediaLoaded(e.currentTarget)}
                onStalled={(e) => handleMediaWaiting(e.currentTarget)}
                onError={(e) => handleMediaLoaded(e.currentTarget)}
                onPlay={(e) => handleMediaPlay(e.currentTarget)}
                onPause={(e) => handleMediaPause(e.currentTarget)}
                onTimeUpdate={(e) => handleTimeUpdate(e.currentTarget)}
                onDurationChange={(e) => setDuration(e.currentTarget.duration)}
                onEnded={(e) => handleEnded(e.currentTarget)}
              />
              <div className="flex flex-col items-center justify-center gap-4 text-center px-6">
                <div className="w-20 h-20 rounded-full bg-elevated border border-line-strong flex items-center justify-center text-ice">
                  {isLoading ? (
                    <LoadingSpinner className="w-9 h-9" />
                  ) : (
                    <IconMusic className="w-9 h-9" />
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <span className="font-display text-xl tracking-wide text-stark">
                    {activeItem.title}
                  </span>
                  {activeItem.meta && (
                    <span className="font-mono text-xs text-ice uppercase">
                      {activeItem.meta}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? "Pause audio" : "Play audio"}
                  className="w-14 h-14 rounded-full bg-obsidian/85 text-stark border border-line-strong flex items-center justify-center hover:border-ice hover:text-ice transition-colors"
                >
                  {isPlaying ? (
                    <IconPause className="w-6 h-6" />
                  ) : (
                    <IconPlay className="w-6 h-6 ml-0.5" />
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 2. Bottom Control Bar */}
      <div className="bg-elevated/95 border border-line-strong rounded-2xl sm:rounded-3xl px-3 sm:px-5 py-3.5 sm:py-4 min-h-[60px] sm:min-h-[72px] backdrop-blur-md flex items-center gap-1.5 sm:gap-2.5">
        {/* A. Previous Button */}
        <button
          type="button"
          onClick={handlePrev}
          disabled={isFirst}
          aria-label="Previous media"
          className="w-8 h-8 sm:w-10 sm:h-10 rounded-full border border-line-strong flex items-center justify-center text-stark hover:bg-panel hover:border-ice disabled:opacity-40 disabled:pointer-events-none transition-colors shrink-0"
        >
          <IconChevronLeft className="w-4 h-4" />
        </button>

        {/* B. Next Button */}
        <button
          type="button"
          onClick={handleNext}
          disabled={isLast}
          aria-label="Next media"
          className="w-8 h-8 sm:w-10 sm:h-10 rounded-full border border-line-strong bg-panel flex items-center justify-center text-stark hover:border-ice hover:text-ice disabled:opacity-40 disabled:pointer-events-none transition-colors shrink-0"
        >
          <IconChevronRight className="w-4 h-4" />
        </button>

        {/* C. Media Information + Integrated Playback Controls (for video/audio) */}
        <div className="min-w-0 flex-1 flex items-center gap-1.5 sm:gap-2.5 px-1.5 sm:px-2.5">
          {mediaType === "video" || mediaType === "audio" ? (
            <div
              className="flex items-center gap-1.5 sm:gap-2.5 w-full min-w-0"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? "Pause" : "Play"}
                className="w-8 h-8 rounded-full bg-panel border border-line-strong flex items-center justify-center text-stark hover:border-ice hover:text-ice transition-colors shrink-0"
              >
                {isPlaying ? (
                  <IconPause className="w-3.5 h-3.5" />
                ) : (
                  <IconPlay className="w-3.5 h-3.5 ml-0.5" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={duration || 100}
                step={0.1}
                value={currentTime}
                onChange={handleSeek}
                aria-label="Playback progress"
                className="media-range flex-1 min-w-[40px] sm:min-w-[60px] cursor-pointer"
                style={sliderStyle(progressPercent)}
              />
              <span className="font-mono text-xs text-soft tabular-nums shrink-0 hidden sm:inline">
                {formatTime(currentTime)} / {formatTime(duration)}
              </span>
              <div
                ref={volumeControlRef}
                onPointerDown={(e) => {
                  pointerTypeRef.current = e.pointerType || "mouse";
                }}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") setVolumeOpen(true);
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType === "mouse") setVolumeOpen(false);
                }}
                className="relative flex items-center shrink-0"
              >
                <button
                  type="button"
                  onClick={handleVolumeClick}
                  onFocus={(e) => {
                    if (e.currentTarget.matches(":focus-visible")) setVolumeOpen(true);
                  }}
                  onBlur={(e) => {
                    if (!volumeControlRef.current?.contains(e.relatedTarget as Node | null)) {
                      setVolumeOpen(false);
                    }
                  }}
                  aria-label={isMuted || volume === 0 ? "Unmute" : "Mute"}
                  aria-haspopup="true"
                  aria-expanded={volumeOpen}
                  className="text-stark hover:text-ice transition-colors shrink-0 inline-flex items-center justify-center"
                >
                  {effectiveVolume === 0 ? (
                    <IconVolumeMuted className="w-4 h-4" />
                  ) : (
                    <IconVolume className="w-4 h-4" />
                  )}
                </button>

                {/* Vertical volume level popover: hover on desktop, tap on touch */}
                <div
                  className={`volume-popover absolute bottom-full left-1/2 -translate-x-1/2 z-30 pb-1.5 transition-all duration-150 ${
                    volumeOpen
                      ? "opacity-100 visible translate-y-0 pointer-events-auto"
                      : "opacity-0 invisible translate-y-1 pointer-events-none"
                  }`}
                >
                  <div className="flex flex-col items-center gap-1.5 px-1.5 py-2.5 rounded-md bg-panel border border-line-strong shadow-lg">
                    <div className="relative w-5 h-20 flex items-center justify-center">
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
                    <span className="font-mono text-[11px] text-soft tabular-nums text-center w-8">
                      {Math.round(effectiveVolume * 100)}%
                    </span>
                  </div>
                </div>
              </div>
              {(activeItem.srtSrc || activeItem.caption) && (
                <button
                  type="button"
                  onClick={() => setShowCaptions((prev) => !prev)}
                  aria-label={showCaptions ? "Turn captions off" : "Turn captions on"}
                  aria-pressed={showCaptions}
                  title={showCaptions ? "Captions on" : "Captions off"}
                  className={`inline-flex items-center justify-center transition-colors shrink-0 ${
                    showCaptions ? "text-ice" : "text-soft hover:text-stark"
                  }`}
                >
                  <IconCaptions className="w-5 h-5" />
                </button>
              )}
            </div>
          ) : (
            <div className="min-w-0 flex-1 flex items-center gap-1.5">
              <span className="font-mono text-xs text-soft uppercase shrink-0 hidden sm:inline">
                {resolvedCollectionName}
              </span>
              <span className="font-mono text-xs text-muted shrink-0 hidden sm:inline">/</span>
              <span className="font-mono text-xs text-stark uppercase truncate">
                {activeItem.title}
              </span>
            </div>
          )}
        </div>

        {/* D. Media Counter */}
        <span className="font-mono text-xs text-soft tabular-nums shrink-0 px-1.5 sm:px-2.5 hidden sm:inline">
          {safeIndex + 1} / {items.length}
        </span>

        {/* E. View / Download Button */}
        {isExpandedMode ? (
          <a
            href={activeItem.src}
            download
            onClick={() => {
              setDownloadToast(`Downloading ${activeItem.title}...`);
              setTimeout(() => setDownloadToast(null), 2500);
            }}
            aria-label={`Download ${activeItem.title}`}
            className="h-8 sm:h-10 px-2.5 sm:px-4 rounded-full bg-ivory text-ivory-ink inline-flex items-center gap-1.5 font-mono text-xs uppercase hover:bg-ice hover:text-obsidian transition-colors shrink-0"
          >
            <span className="hidden sm:inline">DOWNLOAD</span>
            <IconDownload className="w-4 h-4" />
          </a>
        ) : (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label="Expand viewer"
            className="h-8 sm:h-10 px-2.5 sm:px-4 rounded-full border border-line-strong inline-flex items-center gap-1.5 font-mono text-xs text-stark uppercase hover:bg-panel hover:border-ice transition-colors shrink-0"
          >
            <span className="hidden sm:inline">VIEW</span>
            <IconExpand className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {renderViewer(false)}

      {expanded &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-obsidian/95 backdrop-blur-sm flex items-center justify-center p-2.5"
            role="dialog"
            aria-modal="true"
            aria-label={activeItem.title}
            onClick={() => setExpanded(false)}
          >
            {renderViewer(true)}
          </div>,
          document.body
        )}

      {downloadToast &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[110] px-4 py-2 rounded-full bg-elevated border border-ice text-stark font-mono text-xs shadow-lg flex items-center gap-1.5"
          >
            <IconDownload className="w-3.5 h-3.5 text-ice" />
            <span>{downloadToast}</span>
          </div>,
          document.body
        )}
    </>
  );
}

export default MediaViewer;
