import type { CatalogueChange, CatalogueField, CatalogueFieldValue, Product } from "@klokkylen/contracts/catalogue";
import { productStatusResultSchema } from "@klokkylen/contracts/catalogue-wire";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { ChevronRight, Plus, Search, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { ProductArt } from "~/fridge/drink-art";
import { pageQueryRefresh } from "~/shared/page-query";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Badge } from "~/shared/ui/badge";
import { Button, buttonVariants } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { EmptyState } from "~/shared/ui/empty-state";
import { Input } from "~/shared/ui/input";
import { PageHeader } from "~/shared/ui/page-header";
import { cn } from "~/shared/utils";
import { catalogueChangesQuery, catalogueRequest, saveCatalogueProduct, jsonRequest, productsQuery, productSearchQuery } from "./api";
import { refreshCatalogue } from "./cache";
import { drinkMeasurements, formatPrice, shelfLabels } from "./format";
import { PriceHistory } from "./price-history";
import { ProductForm } from "./product-form";

const route = getRouteApi("/admin/products");

export function CataloguePage() {
  const queryClient = useQueryClient();
  const { create: creating, q: search = "", product: productId, unpriced, action } = route.useSearch();
  const navigate = route.useNavigate();
  const editing = action === "edit";
  const term = search.trim();
  const catalogue = useQuery({ ...productsQuery, refetchInterval: term ? false : pageQueryRefresh.refetchInterval });
  const results = useQuery(productSearchQuery(term));
  const listing = term ? results : catalogue;
  const browse = { q: search || undefined, unpriced };
  const product = catalogue.data?.products.find((item) => item.id === productId);
  const visibleProducts = listing.data?.products.filter(
    (item) => !unpriced || !item.hasCurrentSellingPrice || item.purchasePriceMinor === null,
  );
  const refresh = (id: string) => refreshCatalogue(queryClient, id);
  const priceHistory = product && catalogue.data && (
    <PriceHistory product={product} today={catalogue.data.today} startEditing={action === "price"} onSave={() => refresh(product.id)} />
  );

  function closeProduct() {
    void navigate({ search: browse, replace: true, resetScroll: false });
  }

  function showProduct(id: string, action?: "edit" | "price") {
    void navigate({ search: { ...browse, product: id, action }, replace: true, resetScroll: false });
  }

  return (
    <>
      <PageHeader
        title="Produktkatalog"
        actions={
          <Link
            to="/admin/products"
            search={{ ...browse, create: true }}
            aria-haspopup="dialog"
            disabled={!catalogue.data}
            className={buttonVariants({ size: "page" })}
            resetScroll={false}
          >
            <Plus aria-hidden="true" />
            Ny produkt
          </Link>
        }
      />
      {catalogue.data && (
        <AppDialog
          open={creating || Boolean(productId)}
          onClose={closeProduct}
          title={creating ? "Ny produkt" : editing ? "Redigera produkt" : (product?.name ?? "Produkt")}
        >
          {creating || (editing && product) ? (
            <ProductForm
              key={creating ? "new" : product?.id}
              product={creating ? undefined : product}
              today={catalogue.data.today}
              refresh={refresh}
              onSave={showProduct}
              onCancel={() => (creating || !product ? closeProduct() : showProduct(product.id))}
            />
          ) : product ? (
            <div key={product.id}>
              {action === "price" && priceHistory}
              <ProductSummary
                product={product}
                onEdit={() => showProduct(product.id, "edit")}
                onRemoved={closeProduct}
                onSave={() => refresh(product.id)}
              />
              {action !== "price" && priceHistory}
              <CatalogueChanges id={product.id} />
            </div>
          ) : (
            <p role="status">Produkten finns inte i produktkatalogen.</p>
          )}
        </AppDialog>
      )}
      <section aria-label="Produkter">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-48 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              className="bg-card pl-9"
              type="search"
              aria-label="Sök efter namn eller streckkod"
              placeholder="Sök efter namn eller streckkod"
              maxLength={160}
              value={search}
              onChange={(event) => void navigate({ search: { ...browse, q: event.target.value }, replace: true, resetScroll: false })}
            />
          </div>
          <Button
            variant={unpriced ? "secondary" : "outline"}
            aria-pressed={Boolean(unpriced)}
            onClick={() =>
              void navigate({ search: { ...browse, unpriced: unpriced ? undefined : true }, replace: true, resetScroll: false })
            }
          >
            Saknar pris
          </Button>
        </div>
        {listing.isPending && (
          <p role="status" className="mt-4 text-sm text-muted-foreground">
            Läser in produkter…
          </p>
        )}
        {listing.isError && (
          <Alert variant="destructive" className="mt-4">
            <AlertTitle>{listing.error.message}</AlertTitle>
            <Button variant="link" className="w-fit px-0" onClick={() => void listing.refetch()}>
              Försök igen
            </Button>
          </Alert>
        )}
        {visibleProducts?.length === 0 && (
          <EmptyState className="mt-4">
            {unpriced
              ? "Inga produkter utan pris matchar filtret."
              : term
                ? "Inga produkter matchar sökningen."
                : "Inga produkter har registrerats ännu."}
          </EmptyState>
        )}
        {!!visibleProducts?.length && (
          <div className="mt-4 grid grid-cols-1 gap-5">
            <ProductGroup name="Drycker" products={visibleProducts.filter(({ kind }) => kind === "unit")} search={browse} />
            <ProductGroup name="Sprit" products={visibleProducts.filter(({ kind }) => kind === "liquor")} search={browse} />
          </div>
        )}
      </section>
    </>
  );
}

function ProductGroup({ name, products, search }: { name: string; products: Product[]; search: { q?: string; unpriced?: true } }) {
  if (!products.length) return null;

  return (
    <section>
      <h2 className="mb-2 text-base font-semibold">{name}</h2>
      <ul className="divide-y rounded-xl border bg-card">
        {products.map((item) => {
          const priceWarning = !item.hasCurrentSellingPrice || item.purchasePriceMinor === null;
          return (
            <li key={item.id}>
              <Link
                to="/admin/products"
                search={{ ...search, product: item.id }}
                resetScroll={false}
                aria-haspopup="dialog"
                className={cn(
                  buttonVariants({ variant: "ghost" }),
                  "h-auto w-full justify-start gap-3 rounded-md px-3 py-2.5 text-left whitespace-normal",
                )}
              >
                <span className="relative flex h-10 w-8 shrink-0 items-end justify-center rounded bg-muted/70 p-1 text-primary/75">
                  <ProductArt container={item.container} imageUrl={item.imageUrl} className="size-full" warnOnError />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold wrap-anywhere">{item.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {[item.shelf && shelfLabels[item.shelf], drinkMeasurements(item)].filter(Boolean).join(" / ")}
                  </span>
                  {priceWarning && (
                    <span className="sr-only">
                      {!item.hasCurrentSellingPrice && (item.kind === "liquor" ? "Standardpris per shot" : "Försäljningspris saknas")}
                      {!item.hasCurrentSellingPrice && item.purchasePriceMinor === null && " · "}
                      {item.purchasePriceMinor === null && "Inköpspris saknas"}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-right text-xs tabular-nums sm:text-sm">
                  {item.currentPriceMinor !== null && <span className="block">{formatPrice(item.currentPriceMinor)}</span>}
                  {!item.active && <Badge variant="outline">Inaktiv</Badge>}
                </span>
                {priceWarning ? (
                  <TriangleAlert aria-hidden="true" className="text-destructive" />
                ) : (
                  <ChevronRight aria-hidden="true" className="text-muted-foreground" />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ProductSummary({
  product,
  onEdit,
  onRemoved,
  onSave,
}: {
  product: Product;
  onEdit: () => void;
  onRemoved: () => void;
  onSave: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const status = useMutation({
    mutationFn: () =>
      catalogueRequest(productStatusResultSchema, "/" + product.id + "/status", jsonRequest("PATCH", { active: !product.active })),
    onSuccess: onSave,
  });
  const remove = useMutation({
    mutationFn: () => saveCatalogueProduct("/" + product.id, { method: "DELETE" }),
    onSuccess: async () => {
      onRemoved();
      await onSave();
    },
  });
  return (
    <>
      {product.description && <p className="mb-4 whitespace-pre-wrap wrap-anywhere text-sm">{product.description}</p>}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div>
          <dt className="text-muted-foreground">Typ</dt>
          <dd>{product.kind === "unit" ? "Säljs per burk eller flaska" : "Sprit"}</dd>
        </div>
        {product.container && (
          <div>
            <dt className="text-muted-foreground">Förpackning</dt>
            <dd>{product.container === "can" ? "Burk" : "Flaska"}</dd>
          </div>
        )}
        {product.shelf && (
          <div>
            <dt className="text-muted-foreground">Hyllplan</dt>
            <dd>{shelfLabels[product.shelf]}</dd>
          </div>
        )}
        <div>
          <dt className="text-muted-foreground">Status</dt>
          <dd>
            <Badge variant={product.active ? "secondary" : "outline"}>{product.active ? "Aktiv" : "Inaktiv"}</Badge>
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Volym</dt>
          <dd>{product.volumeMl == null ? "—" : `${product.volumeMl / 10} cl`}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Alkohol</dt>
          <dd>{product.alcoholByVolume == null ? "—" : `${product.alcoholByVolume}% ABV`}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Förvalt inköpspris exkl. pant</dt>
          <dd>{product.purchasePriceMinor == null ? "Pris saknas" : formatPrice(product.purchasePriceMinor)}</dd>
        </div>
        {product.expectedStock !== null && (
          <div>
            <dt className="text-muted-foreground">Förväntat lager</dt>
            <dd>
              {product.expectedStock}
              {product.expectedStock < 0 && <span className="font-medium text-destructive"> · Negativt saldo</span>}
            </dd>
          </div>
        )}
        {product.tags.length > 0 && (
          <div className="col-span-2">
            <dt className="text-muted-foreground">Taggar</dt>
            <dd>
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {product.tags.map((tag) => (
                  <li key={tag} className="min-w-0 max-w-full">
                    <Badge variant="secondary" className="h-auto max-w-full whitespace-normal wrap-anywhere">
                      {tag}
                    </Badge>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
        <div className="col-span-2">
          <dt className="text-muted-foreground">Streckkoder</dt>
          <dd>
            {product.barcodes.length ? (
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {product.barcodes.map((barcode) => (
                  <li key={barcode} className="min-w-0 max-w-full">
                    <Badge variant="outline" className="h-auto max-w-full break-all whitespace-normal tabular-nums">
                      {barcode}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              "Inga"
            )}
          </dd>
        </div>
      </dl>
      {product.productUrl && (
        <p className="mt-4 text-sm">
          <a href={product.productUrl} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-4">
            Visa produktsida
          </a>
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onEdit} disabled={confirming}>
          Redigera
        </Button>
        <Button size="sm" variant="outline" onClick={() => status.mutate()} disabled={status.isPending || confirming}>
          {product.active ? "Inaktivera" : "Återaktivera"}
        </Button>
        {product.canRemove && !confirming && (
          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setConfirming(true)} disabled={status.isPending}>
            Ta bort
          </Button>
        )}
      </div>
      {confirming && (
        <div className="mt-3 grid gap-3 rounded-md border p-3 text-sm">
          <p>Ta bort {product.name} från produktkatalogen?</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
              Ta bort produkt
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={remove.isPending}
              onClick={() => {
                setConfirming(false);
                remove.reset();
              }}
            >
              Avbryt
            </Button>
          </div>
          {remove.error && (
            <Alert variant="destructive">
              <AlertTitle>{remove.error.message}</AlertTitle>
            </Alert>
          )}
        </div>
      )}
      {status.error && (
        <Alert variant="destructive" className="mt-3">
          <AlertTitle>{status.error.message}</AlertTitle>
        </Alert>
      )}
    </>
  );
}

const changeLabels: Record<CatalogueChange["action"], string> = {
  register: "Registrerad",
  edit: "Redigerad",
  activate: "Återaktiverad",
  deactivate: "Inaktiverad",
  "purchase-price": "Inköpspris uppdaterat",
  remove: "Borttagen från produktkatalogen",
};
const changeTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Oslo" });

function CatalogueChanges({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const changes = useQuery({ ...catalogueChangesQuery(id), enabled: open });
  return (
    <details className="mt-4 text-sm" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="w-fit cursor-pointer font-medium">Katalogändringar</summary>
      {changes.isPending && open && (
        <p role="status" className="mt-2">
          Läser in katalogändringar…
        </p>
      )}
      {changes.isError && (
        <Alert variant="destructive" className="mt-2">
          <AlertTitle>{changes.error.message}</AlertTitle>
          <Button variant="link" onClick={() => void changes.refetch()}>
            Försök igen
          </Button>
        </Alert>
      )}
      {changes.data?.length === 0 && <p className="mt-2 text-muted-foreground">Inga katalogändringar.</p>}
      {!!changes.data?.length && (
        <ul className="mt-2 divide-y">
          {changes.data.map(({ id: changeId, action, recordedAt, recordedBy, fields }) => (
            <li key={changeId} className="py-2">
              {changeLabels[action]}
              {recordedBy && ` av ${recordedBy}`}
              <time className="ml-2 text-muted-foreground" dateTime={recordedAt}>
                {changeTime.format(new Date(recordedAt))}
              </time>
              {fields && (
                <dl className="mt-1 grid gap-1">
                  {(Object.keys(fields) as CatalogueField[]).map((field) => {
                    const { before, after } = fields[field]!;
                    return (
                      <div key={field} className="wrap-anywhere">
                        <dt className="inline font-medium">{fieldLabels[field]} </dt>
                        <dd className="inline">
                          {changeValue(field, before)} → {changeValue(field, after)}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              )}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

const fieldLabels: Record<CatalogueField, string> = {
  name: "Namn",
  description: "Beskrivning",
  kind: "Produkttyp",
  shelf: "Hyllplan",
  container: "Förpackning",
  volumeMl: "Volym",
  alcoholByVolume: "Alkoholhalt",
  imageUrl: "Bildlänk",
  productUrl: "Produktlänk",
  purchasePriceMinor: "Förvalt inköpspris",
  minLevel: "Miniminivå",
  parLevel: "Fyllnadsnivå",
  pourMl: "Shotstorlek",
  barcodes: "Streckkoder",
  tags: "Taggar",
  active: "Status",
  removedAt: "Borttagningstid",
};

function changeValue(field: CatalogueField, value: CatalogueFieldValue) {
  if (value === null) return "—";
  if (Array.isArray(value)) return value.join(", ") || "—";
  switch (field) {
    case "purchasePriceMinor":
      return formatPrice(Number(value));
    case "volumeMl":
    case "pourMl":
      return `${value} ml`;
    case "alcoholByVolume":
      return `${value} %`;
    case "kind":
      return value === "liquor" ? "Sprit" : "Säljs per burk eller flaska";
    case "container":
      return value === "can" ? "Burk" : "Flaska";
    case "shelf":
      return shelfLabels[value as keyof typeof shelfLabels];
    case "active":
      return value ? "Aktiv" : "Inaktiv";
    case "removedAt":
      return changeTime.format(new Date(String(value)));
    default:
      return String(value);
  }
}
