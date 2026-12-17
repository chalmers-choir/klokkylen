type Release = {
  version: string;
  date: string;
  summary: string;
  adminSummary?: string;
  members: [string, string][];
  admins: [string, string][];
};

export const releases: [Release, ...Release[]] = [
  {
    version: "0.1.0",
    date: "17 december 2026",
    summary: "Välj mörkt läge och bekräfta innan du rapporterar en dryck som slut.",
    adminSummary: "Se vad som behöver köpas, följ lagervärdet och skanna streckkoder.",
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
