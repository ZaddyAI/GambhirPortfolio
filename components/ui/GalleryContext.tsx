"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import MediaViewer from "./MediaViewer";
import {
  normalizeGallery,
  titleFromPath,
  type MediaEntry,
} from "@/lib/media";

/** `"/images/projects/streamly/tv.png"` → `"Tv"` — the label shown in the toolbar. */
export function shotTitle(path: string, fallback: string) {
  return titleFromPath(path, fallback);
}

type GalleryValue = {
  /** Ordered, de-duplicated entries — every trigger resolves its index here. */
  images: MediaEntry[];
  /** Opens the viewer on the given index. */
  show: (index: number) => void;
};

const GalleryContext = createContext<GalleryValue | null>(null);

/**
 * Opens the shared full-screen viewer for a project's media.
 *
 * Every picture, clip or track on the page (cover, gallery grid, media
 * embedded in the documentation) resolves its position through this one
 * list, so clicking any of them lands on the same browsing session rather
 * than a separate stack.
 */
export function useGallery() {
  const value = useContext(GalleryContext);
  if (!value) {
    throw new Error("useGallery() must be used inside <GalleryProvider>.");
  }
  return value;
}

type ProviderProps = {
  /** Ordered, de-duplicated entries, cover first. */
  images: MediaEntry[];
  /** Used to build alt text and fallback toolbar titles. */
  projectTitle: string;
  /** Shown as the clickable breadcrumb inside the toolbar. */
  category: string;
  /** Element id the category crumb scrolls to when clicked. Kept as a plain
   *  string rather than a callback so a Server Component can supply it. */
  categoryTargetId?: string;
  children: ReactNode;
};

export default function GalleryProvider({
  images,
  projectTitle,
  category,
  categoryTargetId,
  children,
}: ProviderProps) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);

  const lightboxImages = useMemo(
    () => normalizeGallery(images, projectTitle),
    [images, projectTitle],
  );

  const show = useCallback((next: number) => {
    setIndex(next);
    setOpen(true);
  }, []);

  const close = useCallback(() => setOpen(false), []);

  const handleCategory = useCallback(() => {
    setOpen(false);
    if (!categoryTargetId) return;
    document
      .getElementById(categoryTargetId)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [categoryTargetId]);

  const value = useMemo<GalleryValue>(
    () => ({ images, show }),
    [images, show],
  );

  return (
    <GalleryContext.Provider value={value}>
      {children}
      <MediaViewer
        items={lightboxImages}
        open={open}
        index={index}
        projectTitle={projectTitle}
        category={category}
        onClose={close}
        onIndexChange={setIndex}
        onCategoryClick={handleCategory}
      />
    </GalleryContext.Provider>
  );
}
