import {
  containers,
  defaultLiquorSellingPriceMinor,
  defaultPourMl,
  maxAlcoholFreeAbv,
  maxPourMl,
  maxProductDescriptionLength,
  maxProductImageUrlLength,
  maxProductUrlLength,
  shelves,
} from "@klokkylen/contracts/catalogue";
import type { Product, ProductDetails } from "@klokkylen/contracts/catalogue";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import { useForm, useStore } from "@tanstack/react-form";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "~/shared/api";
import { decimal, requiredText, wholeNumber } from "~/shared/form-validation";
import { submitInventoryOperation } from "~/shared/inventory-operation";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { FieldDescription } from "~/shared/ui/field";
import { Form } from "~/shared/ui/form";
import { FormField, FormInput, FormTextarea } from "~/shared/ui/form-field";
import { NativeSelect, NativeSelectOption } from "~/shared/ui/native-select";
import { Separator } from "~/shared/ui/separator";
import { saveCatalogueProduct, jsonRequest } from "./api";
import { BarcodeField, barcodeProblem } from "./barcode-field";
import { readOptionalDecimal, readPriceFields, shelfLabels } from "./format";
import { SellingPriceInput, sellingPriceError } from "./price-fields";
import { TagField } from "./tag-field";

function urlError(value: string, image = false) {
  if (!value.trim()) return;
  const url = URL.parse(value.trim());
  if (!url || url.username || url.password || (url.protocol !== "https:" && (image || url.protocol !== "http:"))) {
    return image ? "Ange en direkt bildlänk med HTTPS." : "Ange en giltig produktlänk med HTTPS eller HTTP.";
  }
}

export function ProductForm({
  product,
  draft,
  today,
  refresh,
  onSave,
  onCancel,
}: {
  product?: Product;
  /** Starting values for a new product, such as a scanned barcode and its Open Food Facts details. */
  draft?: Partial<ProductDetails>;
  today: string;
  refresh: (id: string) => Promise<void>;
  onSave: (id: string) => void;
  onCancel: () => void;
}) {
  const [duplicateName, setDuplicateName] = useState<string | null>(null);
  const initial = product ?? draft;
  const initialShelf: NonNullable<ProductDetails["shelf"]> | "" = initial?.shelf ?? "";
  const defaultValues = {
    name: initial?.name ?? "",
    description: initial?.description ?? "",
    kind: initial?.kind ?? "unit",
    shelf: initialShelf,
    container: initial?.container ?? "can",
    volume: initial?.volumeMl == null ? "" : String(initial.volumeMl / 10),
    abv: initial?.alcoholByVolume?.toString() ?? "",
    purchasePrice: initial?.purchasePriceMinor == null ? "" : (initial.purchasePriceMinor / 100).toFixed(2),
    minLevel: initial?.minLevel?.toString() ?? "",
    parLevel: initial?.parLevel?.toString() ?? "",
    imageUrl: initial?.imageUrl ?? "",
    productUrl: initial?.productUrl ?? "",
    barcodes: initial?.barcodes ?? [],
    barcodeDraft: "",
    tags: initial?.tags ?? [],
    pourCl: String((initial?.pourMl ?? defaultPourMl) / 10),
    amount: product?.kind === "liquor" ? ((product.currentPriceMinor ?? defaultLiquorSellingPriceMinor) / 100).toFixed(2) : "",
  };
  const save = useMutation({
    mutationFn: async (data: typeof defaultValues) => {
      const isUnit = data.kind === "unit";
      const volumeCl = readOptionalDecimal(data.volume, "dryckens volym", 1);
      const defaultPurchasePrice = readOptionalDecimal(data.purchasePrice, "ett inköpspris", 2);
      const defaultPurchasePriceMinor = defaultPurchasePrice === null ? null : Math.round(defaultPurchasePrice * 100);
      const barcode = data.barcodeDraft.trim();
      const details: Omit<ProductDetails, "purchasePriceMinor"> & { purchasePriceMinor?: number | null } = {
        name: data.name,
        description: data.description.trim() || null,
        kind: data.kind,
        shelf: isUnit ? data.shelf || null : null,
        container: isUnit ? data.container : null,
        volumeMl: volumeCl === null ? null : Math.round(volumeCl * 10),
        alcoholByVolume: readOptionalDecimal(data.abv, "en alkoholhalt", 2),
        minLevel: data.minLevel.trim() ? Number(data.minLevel) : null,
        parLevel: data.parLevel.trim() ? Number(data.parLevel) : null,
        imageUrl: data.imageUrl.trim() || null,
        productUrl: data.productUrl.trim() || null,
        barcodes: barcode ? [...data.barcodes, barcode] : data.barcodes,
        tags: data.tags,
        pourMl: isUnit ? null : Math.round((readOptionalDecimal(data.pourCl, "shotstorleken", 1) ?? defaultPourMl / 10) * 10),
        purchasePriceMinor: defaultPurchasePriceMinor === product?.purchasePriceMinor ? undefined : defaultPurchasePriceMinor,
      };
      if (!product) {
        const registration = {
          ...details,
          initialPrice: readPriceFields({ amount: data.amount, effectiveDate: today }),
          confirmDuplicateName: duplicateName === data.name,
        };
        return submitInventoryOperation("product-registration", registration, (request) => saveCatalogueProduct("", request));
      }
      const saved = await saveCatalogueProduct("/" + product.id, jsonRequest("PUT", details));
      // A changed price per shot is a new price record, effective today.
      if (!isUnit && data.amount !== defaultValues.amount) {
        const price = readPriceFields({ amount: data.amount, effectiveDate: today });
        await submitInventoryOperation("price/" + product.id, price, (request) =>
          saveCatalogueProduct("/" + product.id + "/prices", request),
        );
      }
      return saved;
    },
    onSuccess: ({ id }) => refresh(id),
    onError: (error, data) => {
      if (error instanceof ApiError && error.code === "DUPLICATE_PRODUCT_NAME") setDuplicateName(data.name);
    },
  });
  const form = useForm({
    defaultValues,
    onSubmit: ({ value }) => save.mutate(value, { onSuccess: ({ id }) => onSave(id) }),
  });
  const kind = useStore(form.store, (state) => state.values.kind);
  const shelf = useStore(form.store, (state) => state.values.shelf);
  const abv = useStore(form.store, (state) => state.values.abv);
  const isUnit = kind === "unit";
  const exceedsAlcoholFreeLimit = Number(abv.trim().replace(",", ".")) > maxAlcoholFreeAbv;

  return (
    <Form submit={() => form.handleSubmit()}>
      <fieldset disabled={save.isPending} className="grid min-w-0 gap-5">
        <div className="grid gap-4">
          <form.Field
            name="name"
            listeners={{
              onChange: () => {
                if (duplicateName !== null) {
                  setDuplicateName(null);
                  save.reset();
                }
              },
            }}
            validators={{ onSubmit: ({ value }) => requiredText(value, "Ange ett produktnamn.") }}
          >
            {(field) => <FormInput field={field} label="Namn" control={{ maxLength: 160, "aria-required": true }} />}
          </form.Field>
          <form.Field name="description">
            {(field) => (
              <FormTextarea field={field} label="Beskrivning (valfri)" control={{ rows: 2, maxLength: maxProductDescriptionLength }} />
            )}
          </form.Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <form.Field name="kind">
              {(field) => (
                <FormField field={field} label="Typ">
                  {(control) => (
                    <NativeSelect
                      {...control}
                      className="w-full"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(event) => field.handleChange(event.target.value as ProductDetails["kind"])}
                    >
                      <NativeSelectOption value="unit">Säljs per burk eller flaska</NativeSelectOption>
                      <NativeSelectOption value="liquor">Sprit</NativeSelectOption>
                    </NativeSelect>
                  )}
                </FormField>
              )}
            </form.Field>
            {isUnit && (
              <form.Field name="container">
                {(field) => (
                  <FormField field={field} label="Förpackning">
                    {(control) => (
                      <NativeSelect
                        {...control}
                        className="w-full"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(event) => field.handleChange(event.target.value as NonNullable<ProductDetails["container"]>)}
                      >
                        {containers.map((item) => (
                          <NativeSelectOption key={item} value={item}>
                            {item === "can" ? "Burk" : "Flaska"}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    )}
                  </FormField>
                )}
              </form.Field>
            )}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <form.Field
              name="volume"
              validators={{
                onSubmit: ({ value }) =>
                  decimal(value, { label: "en volym i cl", places: 1, min: 0.1, max: 214748364.7, required: !isUnit }),
              }}
            >
              {(field) => <FormInput field={field} label="Volym (cl)" control={{ inputMode: "decimal", placeholder: "33" }} />}
            </form.Field>
            <form.Field
              name="abv"
              validators={{
                onSubmit: ({ value }) =>
                  decimal(value, { label: "en alkoholhalt mellan 0 och 100 %", max: 100, required: isUnit && shelf === "alcohol-free" }),
              }}
              listeners={{
                onChange: ({ value }) => {
                  if (shelf === "alcohol-free" && Number(value.trim().replace(",", ".")) > maxAlcoholFreeAbv)
                    form.setFieldValue("shelf", "");
                },
              }}
            >
              {(field) => (
                <FormInput
                  field={field}
                  label="Alkoholhalt (%)"
                  descriptionId={isUnit && shelf === "alcohol-free" ? "shelf-hint" : undefined}
                  control={{ inputMode: "decimal", placeholder: "4.5", "aria-required": isUnit && shelf === "alcohol-free" }}
                />
              )}
            </form.Field>
          </div>
          {!isUnit && (
            <div className="grid grid-cols-2 gap-4">
              <form.Field
                name="pourCl"
                validators={{
                  onSubmit: ({ value }) =>
                    decimal(value, { label: "en shotstorlek i cl", places: 1, min: 0.1, max: maxPourMl / 10, required: true }),
                }}
              >
                {(field) => (
                  <FormInput
                    field={field}
                    label="Shot (cl)"
                    descriptionId="pour-hint"
                    control={{ inputMode: "decimal", "aria-required": true }}
                    description={<FieldDescription id="pour-hint">Mängden i ett glas som säljs.</FieldDescription>}
                  />
                )}
              </form.Field>
              <form.Field name="amount" validators={{ onSubmit: ({ value }) => sellingPriceError(value) }}>
                {(field) => <SellingPriceInput field={field} label="Pris per shot (SEK)" />}
              </form.Field>
            </div>
          )}
          {isUnit && (
            <form.Field name="shelf" validators={{ onSubmit: ({ value }) => requiredText(value, "Välj ett hyllplan.") }}>
              {(field) => (
                <FormField
                  field={field}
                  label="Hyllplan"
                  descriptionId={exceedsAlcoholFreeLimit || shelf === "alcohol-free" ? "shelf-hint" : undefined}
                >
                  {(control) => (
                    <>
                      <NativeSelect
                        {...control}
                        className="w-full"
                        value={field.state.value}
                        aria-required
                        onBlur={field.handleBlur}
                        onChange={(event) => field.handleChange(event.target.value as typeof shelf)}
                      >
                        <NativeSelectOption value="" disabled>
                          Välj hyllplan
                        </NativeSelectOption>
                        {shelves.map((item) => (
                          <NativeSelectOption key={item} value={item} disabled={item === "alcohol-free" && exceedsAlcoholFreeLimit}>
                            {shelfLabels[item]}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                      {(exceedsAlcoholFreeLimit || shelf === "alcohol-free") && (
                        <FieldDescription id="shelf-hint">Hyllplanet Alkoholfritt kräver högst 0,5 % alkohol.</FieldDescription>
                      )}
                    </>
                  )}
                </FormField>
              )}
            </form.Field>
          )}
          <form.Field
            name="purchasePrice"
            validators={{
              onSubmit: ({ value }) => decimal(value, { label: "ett inköpspris", max: maxStockQuantity / 100, required: true }),
            }}
          >
            {(field) => <FormInput field={field} label="Förvalt inköpspris (SEK)" control={{ inputMode: "decimal" }} />}
          </form.Field>
          <div className="grid grid-cols-2 gap-4">
            <form.Field name="minLevel" validators={{ onSubmit: ({ value }) => wholeNumber(value, 0, maxStockQuantity, false) }}>
              {(field) => (
                <FormInput
                  field={field}
                  label="Miniminivå (valfri)"
                  descriptionId="min-level-hint"
                  control={{ inputMode: "numeric" }}
                  description={
                    <FieldDescription id="min-level-hint">
                      Visas i Att köpa vid eller under nivån.{!isUnit && " Anges i ml."}
                    </FieldDescription>
                  }
                />
              )}
            </form.Field>
            <form.Field
              name="parLevel"
              validators={{
                onSubmit: ({ value, fieldApi }) => {
                  const invalid = wholeNumber(value, 0, maxStockQuantity, false);
                  const minLevel = fieldApi.form.getFieldValue("minLevel").trim();
                  if (invalid || !value.trim() || !minLevel) return invalid;
                  return Number(value) < Number(minLevel) ? "Påfyllningsnivån får inte vara lägre än miniminivån." : undefined;
                },
              }}
            >
              {(field) => (
                <FormInput
                  field={field}
                  label="Påfyllningsnivå (valfri)"
                  descriptionId="par-level-hint"
                  control={{ inputMode: "numeric" }}
                  description={
                    <FieldDescription id="par-level-hint">
                      Föreslagen mängd att köpa är nivån minus saldot.{!isUnit && " Anges i ml."}
                    </FieldDescription>
                  }
                />
              )}
            </form.Field>
          </div>
          <form.Field
            name="imageUrl"
            validators={{ onSubmit: ({ value }) => (value === product?.imageUrl ? undefined : urlError(value, true)) }}
          >
            {(field) => (
              <div
                className={
                  field.state.value.trim() && !urlError(field.state.value, true) ? "grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]" : "grid"
                }
              >
                <FormInput field={field} label="Bildlänk (valfri)" control={{ type: "url", maxLength: maxProductImageUrlLength }} />
                {field.state.value.trim() && !urlError(field.state.value, true) && (
                  <ImagePreview key={field.state.value.trim()} url={field.state.value.trim()} />
                )}
              </div>
            )}
          </form.Field>
          <form.Field name="productUrl" validators={{ onSubmit: ({ value }) => urlError(value) }}>
            {(field) => <FormInput field={field} label="Produktlänk (valfri)" control={{ type: "url", maxLength: maxProductUrlLength }} />}
          </form.Field>
          <form.Field name="tags">
            {(field) => <TagField tags={field.state.value} onChange={field.handleChange} disabled={save.isPending} />}
          </form.Field>
        </div>
        <Separator />
        <form.Field name="barcodes">
          {(barcodes) => (
            <form.Field
              name="barcodeDraft"
              validators={{
                onSubmit: ({ value }): string | undefined =>
                  value.trim() ? barcodeProblem(value.trim(), barcodes.state.value) || undefined : undefined,
              }}
            >
              {(field) => (
                <BarcodeField
                  barcodes={barcodes.state.value}
                  draft={field.state.value}
                  error={field.state.meta.errors[0] ?? ""}
                  onChange={barcodes.handleChange}
                  onDraft={field.handleChange}
                  onError={(error) => field.setErrorMap({ onSubmit: error || undefined })}
                />
              )}
            </form.Field>
          )}
        </form.Field>
        {!product && isUnit && (
          <>
            <Separator />
            <form.Field name="amount" validators={{ onSubmit: ({ value }) => sellingPriceError(value) }}>
              {(field) => <SellingPriceInput field={field} />}
            </form.Field>
          </>
        )}
        {duplicateName !== null && (
          <Alert>
            <AlertTitle>En produkt med samma namn finns redan.</AlertTitle>
            <p>Kontrollera namnet eller välj Skapa ändå.</p>
          </Alert>
        )}
        {save.error && !(save.error instanceof ApiError && save.error.code === "DUPLICATE_PRODUCT_NAME") && (
          <Alert variant="destructive">
            <AlertTitle>{save.error.message}</AlertTitle>
          </Alert>
        )}
        <div className="dialog-actions">
          <Button type="button" variant="outline" onClick={onCancel}>
            Avbryt
          </Button>
          <Button type="submit">{product ? "Spara uppgifter" : duplicateName !== null ? "Skapa ändå" : "Skapa produkt"}</Button>
        </div>
      </fieldset>
    </Form>
  );
}

function ImagePreview({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div aria-live="polite" className="grid gap-2 text-sm">
      {failed ? (
        <p className="text-destructive">Bilden kunde inte läsas in. Kontrollera att länken går direkt till en bild.</p>
      ) : (
        <div className="fridge-shelf w-28">
          <div className="fridge-page" style={{ gridTemplateColumns: "1fr" }}>
            <div className="fridge-art">
              <img
                src={url}
                alt="Förhandsvisning av produktbild"
                referrerPolicy="no-referrer"
                className="h-full w-auto max-w-full object-contain object-bottom"
                onError={() => setFailed(true)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
