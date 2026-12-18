"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { nav, site, type NavItem } from "@/lib/constants";
import { cn, isNavItemActive } from "@/lib/utils";

/** The ids the scroll-spy watches — each item's homepage `section`, so the
 *  dots light on exactly the bands they scroll to. Ids not on the page (there
 *  are none on home) are skipped. */
const SPY_IDS = nav.map((item) => item.section.slice(1));

/** Dots always navigate as in-page anchors (`section`), and away from home
 *  they take the route prefix so the hash doesn't die on the current path. */
const anchor = (section: string, isHome: boolean) =>
  isHome ? section : `/${section}`;

/**
 * The fixed left gutter: the brand plate at the top and one dot per menu item
 * running through the vertical centre. Hidden below `md`.
 *
 * The dots mirror `nav` exactly — the active section fills with the accent —
 * so the rail and the header always agree on where the reader is. The dots
 * always *scroll*: where the menu opens a route (Projects → archive, Blog →
 * /blog), the dot still travels to that item's homepage section. Nothing pops
 * out on hover; the dot itself is the whole affordance.
 *
 * Scroll progress lives on the floating Top button instead of here.
 */
export default function Rail() {
  const pathname = usePathname();
  const isHome = pathname === "/";
  const [active, setActive] = useState("top");

  // Scroll-spy — only meaningful on the homepage, where the sections exist.
  useEffect(() => {
    if (!isHome) return;

    const nodes = SPY_IDS.map((id) => document.getElementById(id)).filter(
      (node): node is HTMLElement => Boolean(node),
    );
    if (!nodes.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(entry.target.id);
        }
      },
      { rootMargin: "-60px 0px -65% 0px", threshold: 0 },
    );

    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [isHome]);

  /** Same rule as the menu: lit on the homepage section the dot scrolls to,
   *  and inside the item's own route when away from home. */
  const isActive = (item: NavItem) =>
    isNavItemActive(item, { pathname, active, isHome });

  return (
    <aside
      className="hidden w-20 shrink-0 border-r border-line bg-elevated md:block"
    >
      {/* Brand plate — locks to the top of the viewport like the header.
          Clicking it goes home (or back to the very top of this page). */}
      <a
        href={isHome ? "#top" : "/"}
        aria-label="Home"
        className="sticky top-0 z-10 flex h-24 w-full flex-col items-center justify-center gap-0.5 border-b border-line bg-elevated transition-colors hover:bg-panel"
      >
        <Image
          src={site.logoInvert}
          alt=""
          width={40}
          height={40}
          priority
          className="h-9 w-9 object-contain"
        />
        <span className="-mt-0.5 block whitespace-nowrap text-center font-display text-[0.6875rem] font-bold uppercase leading-[1.25rem] tracking-[0.06em] text-stark">
          {site.monogram}
        </span>
        <span className="-mt-1 block text-center font-display text-[0.5rem] font-medium uppercase leading-[1rem] tracking-[0.3em] text-muted">
          Portfolio
        </span>
      </a>

      {/* One dot per menu item, centred in the viewport below the brand plate. */}
      <div className="sticky top-24 flex h-[calc(100vh-6rem)] w-full flex-col items-center justify-center">
        <nav aria-label="Section menu" className="flex flex-col items-center gap-5">
          {nav.map((item) => {
            const selected = isActive(item);
            return (
              <a
                key={item.href}
                href={anchor(item.section, isHome)}
                aria-current={selected ? "true" : undefined}
                className="group relative flex h-4 w-4 items-center justify-center"
              >
                <span
                  className={cn(
                    "block rounded-full border transition-all duration-200",
                    selected
                      ? "h-3 w-3 border-ice bg-ice"
                      : "h-2 w-2 border-line-strong bg-transparent group-hover:border-stark",
                  )}
                />
                {/* Accessible name only — nothing shows on hover. */}
                <span className="sr-only">{item.label}</span>
              </a>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}
