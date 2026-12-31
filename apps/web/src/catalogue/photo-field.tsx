import { maxProductImageUrlLength, photoPath } from "@klokkylen/contracts/catalogue";
import { useState } from "react";
import { Button } from "~/shared/ui/button";
import { FieldDescription } from "~/shared/ui/field";
import { Input } from "~/shared/ui/input";
import { fetchPhoto } from "./api";
import { compressPhoto } from "./compress-photo";

export function PhotoField({
  image,
  link,
  setLink,
  onChange,
  onBusy,
}: {
  image: string;
  link: string;
  setLink: (link: string) => void;
  onChange: (value: string) => void;
  onBusy: (busy: boolean) => void;
}) {
  const external = image.startsWith("https:");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const url = URL.parse(link.trim());
  const valid = url?.protocol === "https:" && !url.username && !url.password;
  function choose(value: string) {
    onChange(value);
    setError("");
    onBusy(false);
  }
  async function load(source: string | File) {
    setLoading(true);
    onBusy(true);
    setError("");
    try {
      choose(await (typeof source === "string" ? fetchPhoto(source) : compressPhoto(source)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Bilden kunde inte läsas.");
      onBusy(false);
    } finally {
      setLoading(false);
    }
  }
  return (
    <fieldset disabled={loading} className="grid min-w-0 gap-3">
      <legend className="mb-2 text-sm font-medium">Produktbild (valfri)</legend>
      {image && (
        <div className="flex items-center gap-3">
          <ImagePreview key={image} url={image} />
          <div className="grid gap-2 text-sm">
            <span>
              {external ? "Äldre bild från extern webbplats" : image.startsWith(photoPath) ? "Sparad bild" : "Bilden sparas med produkten"}
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => choose("")}>
              Ta bort bild
            </Button>
          </div>
        </div>
      )}
      <label className="grid gap-1 text-sm">
        Bildlänk eller produktsida
        <Input
          type="url"
          placeholder="https://…"
          maxLength={maxProductImageUrlLength}
          value={link}
          onChange={(e) => {
            const next = e.target.value;
            setLink(next);
            setError("");
          }}
        />
      </label>
      <FieldDescription>Klokkylen hämtar och sparar en kopia när du sparar produkten.</FieldDescription>
      {link.trim() && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={!valid} onClick={() => load(link.trim())}>
            Förhandsvisa
          </Button>
          {!valid && <FieldDescription>Ange en länk med HTTPS.</FieldDescription>}
        </div>
      )}
      <label className="grid gap-1 text-sm">
        Eller välj en bildfil
        <Input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void load(file);
          }}
        />
      </label>
      <FieldDescription>
        JPEG, PNG eller WebP upp till 10 MiB och 32 megapixlar. Kopior och filer anpassas till högst 1 024 pixlar på längsta sidan och 250
        kB.
      </FieldDescription>
      {loading && <p role="status">Läser in bilden…</p>}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </fieldset>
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
