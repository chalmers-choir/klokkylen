import { historyRangeLabels, historyRanges, type HistoryRange } from "@klokkylen/contracts/history";
import { inventoryViewLabels, inventoryViews, type InventoryView } from "@klokkylen/contracts/valuation";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { buttonVariants } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { Select } from "~/shared/ui/select";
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
          <Select
            value={dataset}
            onValueChange={setDataset}
            options={[
              { value: "valuation", label: "Aktuellt lagervärde" },
              { value: "history", label: "Lagerhistorik" },
            ]}
          />
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Lagertyp
          <Select
            value={exportView}
            onValueChange={setExportView}
            options={inventoryViews.map((value) => ({ value, label: inventoryViewLabels[value] }))}
          />
        </label>
        {dataset === "history" && (
          <label className="grid gap-1.5 text-sm font-medium">
            Period
            <Select
              value={exportRange}
              onValueChange={setExportRange}
              options={historyRanges.map((value) => ({ value, label: historyRangeLabels[value] }))}
            />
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
