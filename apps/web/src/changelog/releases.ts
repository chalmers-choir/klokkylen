import { getReleaseHistory, type Options, validate } from "@chalmers-choir/release-notes";

export type Release = {
  version: string;
  date: string;
  summary: string;
  members: [string, string][];
  admins: [string, string][];
};

// Written before the shared format, with separate notes for administrators.
const legacy: Release[] = [
  {
    version: "0.1.0",
    date: "17 december 2026",
    summary: "Välj mörkt läge och bekräfta innan du rapporterar en dryck som slut.",
    members: [
      ["Ljust eller mörkt", "Välj själv hur Klokkylen ska se ut eller låt appen följa din enhet."],
      ["När en dryck tar slut", "Du får nu bekräfta din rapport innan den skickas. Det syns också tydligare när en hylla är tom."],
      ["Alkoholfritt", "På den alkoholfria hyllan kan du nu hitta drycker med upp till 0,5 % alkohol."],
    ],
    admins: [
      ["Hitta i appen", "Använd flikarna längst ned på mobilen eller sidomenyn på datorn. Sprit finns nu under Lager."],
      [
        "Att köpa",
        "Ange när en dryck behöver fyllas på och hur många du vill ha i lager. Bocka av varorna på inköpslistan medan du handlar.",
      ],
      ["Flaskor och inköp", "Ange leverantör vid inköp, inventera varje flaska och registrera svinn och representation i centiliter."],
      [
        "Statistik",
        "Se vilka drycker som säljer mest, följ lagervärdet över tid och se beräknad vinst. Du kan ladda ned statistik och händelser som CSV.",
      ],
      [
        "Händelser",
        "Filtrera historiken och se hur lagret har ändrats. Om något blev fel kan du makulera registreringen och göra om den. Lagret räknas om automatiskt.",
      ],
      ["Produktkatalog", "Skanna streckkoder med kameran, förhandsgranska produktbilder och se vilka uppgifter som har ändrats."],
    ],
  },
  { version: "0.0.1", date: "10 december 2026", summary: "Första betaversionen av Klokkylen.", members: [], admins: [] },
];

export type Running = Pick<Options, "version" | "environment">;

/** What to announce for the running version, and every release up to it. Betas never show in production. */
export function selectReleases(files: unknown[], running: Running) {
  const history = releaseHistory(files, running);
  return { current: history.find((release) => release.version === running.version), history };
}

function releaseHistory(files: unknown[], running: Running): Release[] {
  const history = getReleaseHistory(
    files.map((file) => validate(file, ["sv"])),
    { ...running, locale: "sv", defaultLocale: "sv" },
  );
  return [
    ...history.map(({ version, date, summary, changes }): Release => ({
      version,
      date: new Date(date + "T12:00:00Z").toLocaleDateString("sv-SE", { dateStyle: "long", timeZone: "UTC" }),
      summary,
      members: changes.map(({ title, description }) => [title, description]),
      admins: [],
    })),
    ...legacy,
  ];
}
