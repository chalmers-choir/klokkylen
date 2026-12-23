import { Link } from "@tanstack/react-router";
import { Newspaper, X } from "lucide-react";
import { useState } from "react";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { useReleases } from "./catalog";
import type { Release } from "./releases";

function HistoryLink() {
  return (
    <Link to="/changelog" className="text-sm font-medium underline underline-offset-4">
      Alla nyheter
    </Link>
  );
}

export function Changelog({ admin }: { admin: boolean }) {
  const { history } = useReleases();
  return (
    <section className="mx-auto max-w-2xl">
      <Link to="/" className="text-sm underline underline-offset-4">
        Tillbaka till kylen
      </Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">Nytt i Klokkylen</h1>
      <div className="divide-y">
        {history.map((release) => (
          <ReleaseNotes key={release.version} release={release} admin={admin} />
        ))}
      </div>
    </section>
  );
}

export function ReleaseNotes({ release, admin }: { release: Release; admin: boolean }) {
  return (
    <article className="grid gap-4 py-5 text-sm leading-relaxed">
      <h2 className="text-lg font-semibold">
        v{release.version} · {release.date}
      </h2>
      <p>{release.summary}</p>
      {release.members.map(([title, text]) => (
        <div key={title}>
          <h3 className="font-semibold">{title}</h3>
          <p>{text}</p>
        </div>
      ))}
      {admin && release.admins.length > 0 && (
        <>
          <h3 className="border-t pt-4 text-lg font-semibold">För dig som administrerar Klokkylen</h3>
          {release.admins.map(([title, text]) => (
            <div key={title}>
              <h4 className="font-semibold">{title}</h4>
              <p>{text}</p>
            </div>
          ))}
        </>
      )}
    </article>
  );
}

export function WhatsNew({ accountId, admin }: { accountId: string; admin: boolean }) {
  const { current } = useReleases();
  if (!current)
    return (
      <div className="mb-4 text-right">
        <HistoryLink />
      </div>
    );
  return <Announcement release={current} storageKey={`klokkylen:news:${accountId}:${admin ? "admin" : "member"}:${current.version}`} />;
}

function Announcement({ release, storageKey }: { release: Release; storageKey: string }) {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === "seen";
    } catch {
      return false;
    }
  });
  function dismiss() {
    setSeen(true);
    try {
      localStorage.setItem(storageKey, "seen");
    } catch {
      /* Storage may be disabled. Keep the summary dismissed while mounted. */
    }
  }
  return (
    <>
      <section aria-label="Nyheter" className={seen ? "mb-2 flex justify-end" : "mb-5 rounded-2xl border bg-card p-4"}>
        <div className="flex items-center gap-2">
          {!seen && (
            <span className="size-2 rounded-full bg-primary">
              <span className="sr-only">Oläst</span>
            </span>
          )}
          <Button
            variant="link"
            className="min-w-0 h-auto min-h-10 shrink px-0 text-left whitespace-normal wrap-anywhere"
            aria-haspopup="dialog"
            onClick={() => {
              dismiss();
              setOpen(true);
            }}
          >
            <Newspaper aria-hidden="true" /> Nytt i Klokkylen · v{release.version}
          </Button>
          {!seen && (
            <Button variant="ghost" size="icon" className="ml-auto shrink-0" aria-label="Dölj nyheter" onClick={dismiss}>
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
        {!seen && <p className="text-sm leading-relaxed">{release.summary}</p>}
      </section>
      <AppDialog open={open} onClose={() => setOpen(false)} title="Nytt i Klokkylen">
        <ReleaseNotes release={release} admin={false} />
        <HistoryLink />
      </AppDialog>
    </>
  );
}
