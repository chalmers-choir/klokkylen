import { inventoryViewLabels, inventoryViews } from "@klokkylen/contracts/valuation";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { useState } from "react";
import { InventoryHistorySection } from "~/history/inventory-history-section";
import { Button, buttonVariants } from "~/shared/ui/button";
import { PageHeader } from "~/shared/ui/page-header";
import { InventoryValuationSection } from "~/valuation/inventory-valuation-section";
import { InventoryExportDialog } from "./inventory-export-dialog";

const inventoryRoute = getRouteApi("/admin/inventory");

export function InventoryPage() {
  const { range, view } = inventoryRoute.useSearch();
  const [exporting, setExporting] = useState(false);

  return (
    <>
      <PageHeader
        title="Statistik"
        actions={
          <Button type="button" variant="outline" size="page" aria-haspopup="dialog" onClick={() => setExporting(true)}>
            <Download aria-hidden="true" /> Ladda ned CSV
          </Button>
        }
      />
      <nav aria-label="Lagertyp" className="mb-4 flex w-fit flex-wrap gap-1 rounded-full bg-muted p-1">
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
      <div className="grid gap-7">
        <InventoryValuationSection range={range} view={view} />
        <InventoryHistorySection key={view} range={range} view={view} />
      </div>
      {exporting && <InventoryExportDialog range={range} view={view} onClose={() => setExporting(false)} />}
    </>
  );
}
