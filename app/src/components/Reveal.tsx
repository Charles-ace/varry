"use client";

import React, { useEffect, useRef, useState } from "react";

export function Reveal({
  children,
  delay = 0,
  className = "",
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  // Visible by default so SSR / no-JS renders 100% visible content.
  // Only hide after JS confirms IntersectionObserver is running, with a 3s timeout fallback.
  const [state, setState] = useState<"default" | "pending" | "visible">("default");

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setState("visible");
      return;
    }

    let settled = false;
    const reveal = () => {
      if (settled) return;
      settled = true;
      setState("visible");
    };

    const fallbackTimer = setTimeout(reveal, 3000);

    try {
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              reveal();
              observer.disconnect();
              break;
            }
          }
        },
        { threshold: 0.12, rootMargin: "0px 0px -36px 0px" }
      );
      setState("pending");
      observer.observe(el);
      return () => {
        clearTimeout(fallbackTimer);
        observer.disconnect();
      };
    } catch {
      clearTimeout(fallbackTimer);
      setState("visible");
    }
  }, []);

  const cls =
    state === "pending"
      ? "reveal-item reveal-pending"
      : state === "visible"
        ? "reveal-item reveal-visible"
        : "reveal-item";

  return (
    <div
      ref={ref}
      className={`${cls} ${className}`}
      style={{ transitionDelay: `${delay}ms`, ...style }}
    >
      {children}
    </div>
  );
}
