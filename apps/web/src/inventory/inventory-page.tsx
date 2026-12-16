import { inventoryViewLabels, inventoryViews } from "@klokkylen/contracts/valuation";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useState } from "react";
import { InventoryHistorySection } from "~/history/inventory-history-section";
import { Button, buttonVariants } from "~/shared/ui/button";
import { InventoryValuationSection } from "~/valuation/inventory-valuation-section";
import { InventoryExportDialog } from "./inventory-export-dialog";

const inventoryRoute = getRouteApi("/admin/inventory");

export function InventoryPage() {
  const { range, view } = inventoryRoute.useSearch();
  const [exporting, setExporting] = useState(false);

  return (
    <>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <h1>Statistik</h1>
          <Button type="button" variant="outline" aria-haspopup="dialog" onClick={() => setExporting(true)}>
            Ladda ned CSV
          </Button>
        </div>
        <nav aria-label="Lagertyp" className="flex gap-1 rounded-full bg-muted p-1">
          {inventoryViews.map((option) => (
            <Link
              key={option}
              to="/admin/inventory"
              search={{ range, view: option }}
              aria-current={view === option ? "true" : undefined}
              className={buttonVariants({ size: "sm", variant: view === option ? "default" : "ghost" })}
            >
              {inventoryViewLabels[option]}
            </Link>
          ))}
        </nav>
      </header>
      <div className="grid gap-7">
        <InventoryValuationSection range={range} view={view} />
        <InventoryHistorySection key={view} range={range} view={view} />
      </div>
      {exporting && <InventoryExportDialog range={range} view={view} onClose={() => setExporting(false)} />}
    </>
  );
}
