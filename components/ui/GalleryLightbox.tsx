"use client";

import MediaViewer, { type MediaItem } from "./MediaViewer";

/** Backwards-compatible types for call sites that still use the lightbox name. */
export type LightboxMedia = MediaItem;
export type LightboxImage = LightboxMedia;

type Props = {
  /** Mixed gallery, in browsing order: images, videos and audio. */
  images: LightboxMedia[];
  /** Shown as the clickable breadcrumb — e.g. the project or gallery name. */
  category: string;
  projectTitle: string;
  open: boolean;
  index: number;
  onClose: () => void;
  onIndexChange: (index: number) => void;
  /** Fired when the reader clicks the category crumb (usually: close + scroll). */
  onCategoryClick?: () => void;
};

/**
 * Compatibility wrapper around `<MediaViewer>`.
 *
 * New code should import `MediaViewer` directly from `./MediaViewer`; this
 * wrapper remains so existing lightbox call sites keep working unchanged.
 */
export default function GalleryLightbox({
  images,
  projectTitle,
  category,
  open,
  index,
  onClose,
  onIndexChange,
  onCategoryClick,
}: Props) {
  return (
    <MediaViewer
      open={open}
      items={images}
      index={index}
      projectTitle={projectTitle}
      category={category}
      onClose={onClose}
      onIndexChange={onIndexChange}
      onCategoryClick={onCategoryClick}
    />
  );
}
