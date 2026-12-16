import { historyRangeLabels, historyRanges, readHistoryRange, type HistoryRange } from "@klokkylen/contracts/history";
import { inventoryViewLabels, inventoryViews, type InventoryView } from "@klokkylen/contracts/valuation";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { buttonVariants } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { NativeSelect, NativeSelectOption } from "~/shared/ui/native-select";
import { valuationQuery } from "~/valuation/api";

export function InventoryExportDialog({ range, view, onClose }: { range: HistoryRange; view: InventoryView; onClose: () => void }) {
  const [dataset, setDataset] = useState<"valuation" | "history">("valuation");
  const [exportView, setExportView] = useState(view);
  const [exportRange, setExportRange] = useState(range);
  const { data: at } = useQuery({ ...valuationQuery, enabled: false, select: (value) => value.at });
  const params = new URLSearchParams({ view: exportView });
  if (dataset === "history") params.set("range", exportRange);
  else if (at) params.set("at", at);

  return (
    <AppDialog open centered title="Exportera statistik" onClose={onClose}>
      <div className="grid gap-4 pb-4 sm:pb-5">
        <label className="grid gap-1.5 text-sm font-medium">
          Innehåll
          <NativeSelect
            className="w-full"
            value={dataset}
            onChange={(event) => setDataset(event.target.value === "history" ? "history" : "valuation")}
          >
            <NativeSelectOption value="valuation">Aktuellt lagervärde</NativeSelectOption>
            <NativeSelectOption value="history">Lagerhistorik</NativeSelectOption>
          </NativeSelect>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Lagertyp
          <NativeSelect
            className="w-full"
            value={exportView}
            onChange={(event) => setExportView(event.target.value === "liquor" ? "liquor" : "drinks")}
          >
            {inventoryViews.map((option) => (
              <NativeSelectOption key={option} value={option}>
                {inventoryViewLabels[option]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        {dataset === "history" && (
          <label className="grid gap-1.5 text-sm font-medium">
            Period
            <NativeSelect
              className="w-full"
              value={exportRange}
              onChange={(event) => setExportRange(readHistoryRange(event.target.value) ?? range)}
            >
              {historyRanges.map((option) => (
                <NativeSelectOption key={option} value={option}>
                  {historyRangeLabels[option]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        )}
        <div className="dialog-actions">
          <a href={`/api/${dataset}/export.csv?${params}`} className={buttonVariants()}>
            Ladda ned CSV
          </a>
        </div>
      </div>
    </AppDialog>
  );
}
