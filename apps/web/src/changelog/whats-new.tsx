import { Newspaper, X } from "lucide-react";
import { useState } from "react";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { releases } from "./releases";

const [latest, ...previous] = releases;

export function ReleaseNotes({ release, admin }: { release: typeof latest; admin: boolean }) {
  return (
    <article className="grid gap-4 text-sm leading-relaxed">
      <p className="font-medium">
        v{release.version} · {release.date}
      </p>
      {!release.members.length && <p>{release.summary}</p>}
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
  const storageKey = `klokkylen:news:${accountId}:${admin ? "admin" : "member"}`;
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === latest.version;
    } catch {
      return false;
    }
  });
  function dismiss() {
    setSeen(true);
    try {
      localStorage.setItem(storageKey, latest.version);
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
            className="h-10 px-0"
            aria-haspopup="dialog"
            onClick={() => {
              dismiss();
              setOpen(true);
            }}
          >
            <Newspaper aria-hidden="true" /> Nytt i Klokkylen · v{latest.version}
          </Button>
          {!seen && (
            <Button variant="ghost" size="icon" className="ml-auto shrink-0" aria-label="Dölj nyheter" onClick={dismiss}>
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
        {!seen && <p className="text-sm leading-relaxed">{(admin && latest.adminSummary) || latest.summary}</p>}
      </section>
      <AppDialog open={open} onClose={() => setOpen(false)} title="Nytt i Klokkylen" description="Beta">
        <ReleaseNotes release={latest} admin={admin} />
        {previous.map((release) => (
          <details className="mt-5 border-t" key={release.version}>
            <summary className="cursor-pointer py-4 text-sm font-medium">
              v{release.version} · {release.date}
            </summary>
            <ReleaseNotes release={release} admin={admin} />
          </details>
        ))}
      </AppDialog>
    </>
  );
}
