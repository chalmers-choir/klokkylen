import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { selectReleases } from "./releases";
import { ReleaseNotes } from "./whats-new";

test("members see general notes and administrators also see stock changes", () => {
  const release = selectReleases([], { version: "0.1.0", environment: "production" }).current!;
  for (const admin of [false, true]) {
    const html = renderToStaticMarkup(<ReleaseNotes admin={admin} release={release} />);
    expect(html).toContain("Ljust eller mörkt");
    expect(html.includes("Att köpa")).toBe(admin);
  }
});

const file = (version: string) => ({
  version,
  date: "2026-12-21",
  locales: { sv: { summary: "Nyheter", changes: [{ title: "Kvitton", description: "Lägg till bilder." }] } },
});
const files = ["0.2.0", "0.3.0-beta.1", "0.3.0", "0.3.0-beta.2", "0.2.1"].map(file);
const versions = (history: { version: string }[]) => history.map((entry) => entry.version);

test("staging announces the running beta above earlier stable releases", () => {
  const { current, history } = selectReleases(files, { version: "0.3.0-beta.2", environment: "staging" });
  expect(current?.version).toBe("0.3.0-beta.2");
  expect(current?.members).toEqual([["Kvitton", "Lägg till bilder."]]);
  expect(versions(history)).toEqual(["0.3.0-beta.2", "0.2.1", "0.2.0", "0.1.0", "0.0.1"]);
});

test("production never shows a beta, even while running one", () => {
  const beta = selectReleases(files, { version: "0.3.0-beta.2", environment: "production" });
  expect(beta.current).toBeUndefined();
  expect(versions(beta.history)).toEqual(["0.2.1", "0.2.0", "0.1.0", "0.0.1"]);
  const stable = selectReleases(files, { version: "0.3.0", environment: "production" });
  expect(versions(stable.history)).toEqual(["0.3.0", "0.2.1", "0.2.0", "0.1.0", "0.0.1"]);
});

test("a version without an announcement never shows an older one as new", () => {
  expect(selectReleases(files, { version: "0.3.1", environment: "production" }).current).toBeUndefined();
});
