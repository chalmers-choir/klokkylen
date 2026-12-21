import type { Release } from "./releases";

declare const KLOKKYLEN_RELEASES: Release[];
declare const KLOKKYLEN_VERSION: string;

export const history = typeof KLOKKYLEN_RELEASES === "undefined" ? [] : KLOKKYLEN_RELEASES;
export const latest = history.find((release) => release.version === KLOKKYLEN_VERSION);
