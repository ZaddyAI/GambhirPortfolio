"use client";

import { useMemo } from "react";
import MediaViewer from "./MediaViewer";
import Reveal from "./Reveal";
import { normalizeGallery, type MediaEntry } from "@/lib/media";

type Props = {
  /** Mixed gallery entries, in the order they should be browsed. */
  shots: MediaEntry[];
  /** Used to build each entry's alt text and viewer title. */
  projectTitle: string;
  /** Shown as the clickable breadcrumb inside the toolbar. */
  category?: string;
  sizes?: string;
  className?: string;
  categoryTargetId?: string;
};

/**
 * Inline media gallery powered by `<MediaViewer>`.
 *
 * Accepts images, videos, and audio with integrated playback, volume,
 * SRT captions, and an expand-to-full-screen `VIEW` button.
 */
export default function ProjectGallery({
  shots,
  projectTitle,
  className = "",
}: Props) {
  const items = useMemo(
    () => normalizeGallery(shots, projectTitle),
    [shots, projectTitle],
  );

  if (items.length === 0) return null;

  return (
    <Reveal className={className}>
      <MediaViewer items={items} collectionName={projectTitle} />
    </Reveal>
  );
}
