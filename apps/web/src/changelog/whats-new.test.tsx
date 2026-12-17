import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { releases } from "./releases";
import { ReleaseNotes } from "./whats-new";

test("members see general notes and administrators also see stock changes", () => {
  const release = releases.find((entry) => entry.version === "0.1.0")!;
  for (const admin of [false, true]) {
    const html = renderToStaticMarkup(<ReleaseNotes admin={admin} release={release} />);
    expect(html).toContain("Ljust eller mörkt");
    expect(html.includes("Att köpa")).toBe(admin);
  }
});
