import { useEffect, useState } from "react";

/** Display density is a per-device preference (stored in this browser only). */
export type Density = "comfortable" | "compact";
const KEY = "dsos.density";

export function readDensity(): Density {
  try { return localStorage.getItem(KEY) === "compact" ? "compact" : "comfortable"; } catch { return "comfortable"; }
}
export function applyDensity(d: Density) {
  document.documentElement.dataset.density = d;
}
export function useDensity() {
  const [density, setDensity] = useState<Density>(readDensity);
  useEffect(() => {
    applyDensity(density);
    try { localStorage.setItem(KEY, density); } catch { /* storage unavailable */ }
    window.dispatchEvent(new CustomEvent("dsos-density", { detail: density }));
  }, [density]);
  useEffect(() => {
    const h = (e: Event) => setDensity((e as CustomEvent).detail);
    window.addEventListener("dsos-density", h);
    return () => window.removeEventListener("dsos-density", h);
  }, []);
  return [density, setDensity] as const;
}
