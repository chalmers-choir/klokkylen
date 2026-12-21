import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { releaseHistory } from "./releases";
import { ReleaseNotes } from "./whats-new";

test("members see general notes and administrators also see stock changes", () => {
  const release = releaseHistory("0.1.0", []).find((entry) => entry.version === "0.1.0")!;
  for (const admin of [false, true]) {
    const html = renderToStaticMarkup(<ReleaseNotes admin={admin} release={release} />);
    expect(html).toContain("Ljust eller mörkt");
    expect(html.includes("Att köpa")).toBe(admin);
  }
});

test("builds show Swedish notes for the current beta and earlier stable releases only", () => {
  const file = (version: string) => ({
    version,
    date: "2026-12-21",
    locales: { sv: { summary: "Nyheter", changes: [{ title: "Kvitton", description: "Lägg till bilder." }] } },
  });
  const files = ["0.2.0", "0.3.0-beta.1", "0.3.0", "0.3.0-beta.2", "0.2.1"].map(file);
  const history = releaseHistory("0.3.0-beta.2", files);
  expect(history.map((entry) => entry.version)).toEqual(["0.3.0-beta.2", "0.2.1", "0.2.0", "0.1.0", "0.0.1"]);
  expect(history[0]?.members).toEqual([["Kvitton", "Lägg till bilder."]]);
  expect(releaseHistory("0.3.0", files).map((entry) => entry.version)).toEqual(["0.3.0", "0.2.1", "0.2.0", "0.1.0", "0.0.1"]);
});
