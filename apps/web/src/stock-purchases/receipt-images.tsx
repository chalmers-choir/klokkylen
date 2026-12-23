import { formats } from "@klokkylen/contracts/receipt-images";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, ArrowDown } from "lucide-react";
import { useRef, useState } from "react";
import {
  changeReceiptImage,
  getReceiptImage,
  listReceiptImages,
  startReceiptUpload,
  type ChangeReceiptImageData,
  type StartReceiptUploadData,
} from "~/api/generated";
import { apiRequest } from "~/api/request";
import { SectionHeading } from "~/records/detail-ui";
import { Button } from "~/shared/ui/button";
import { compressReceipt, receiptHint as hint, tooLong } from "./compress-receipt";
const failure = "Det gick inte att hantera kvittobilden. Försök igen.";

function FileButton({ label, onFile }: { label: string; onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        hidden
        type="file"
        ref={input}
        accept={formats.join(",")}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
      <Button type="button" variant="outline" onClick={() => input.current?.click()}>
        {label}
      </Button>
    </>
  );
}

function Preview({ id, imageId, label }: { id: string; imageId: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const ticket = useQuery({
    queryKey: ["receipt-preview", id, imageId],
    queryFn: ({ signal }) => apiRequest((options) => getReceiptImage({ path: { id, imageId }, ...options }), failure, signal),
    enabled: open,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  return (
    <>
      <Button
        type="button"
        variant="link"
        aria-expanded={open}
        onClick={() => {
          setFailed(false);
          setOpen(!open);
        }}
      >
        {open ? "Dölj" : "Visa"} {label}
      </Button>
      {open && (
        <div className="order-last w-full">
          {ticket.isError || failed ? (
            <p role="alert">{failure}</p>
          ) : ticket.isFetching || !ticket.data ? (
            <p role="status">Hämtar bild…</p>
          ) : (
            <a href={ticket.data.url} target="_blank" rel="noreferrer">
              <img
                className="mx-auto max-h-96 rounded-lg object-contain"
                referrerPolicy="no-referrer"
                src={ticket.data.url}
                onError={() => setFailed(true)}
                alt={label}
              />
            </a>
          )}
        </div>
      )}
    </>
  );
}

type Change = { file: File; replaces?: string } | { id: string; action: "up" | "down" | "remove" };

export function ReceiptImages({ id, editable }: { id: string; editable: boolean }) {
  const saveChange = (body: ChangeReceiptImageData["body"]) =>
    apiRequest((options) => changeReceiptImage({ path: { id }, body, ...options }), failure);
  const queryKey = ["receipt-images", id];
  const client = useQueryClient();
  const list = useQuery({
    queryKey,
    queryFn: ({ signal }) => apiRequest((options) => listReceiptImages({ path: { id }, ...options }), failure, signal),
  });
  const change = useMutation({
    mutationFn: async (input: Change) => {
      if ("file" in input) {
        const { replaces } = input;
        const file = await compressReceipt(input.file);
        const ticket = await apiRequest(
          (options) =>
            startReceiptUpload({
              path: { id },
              body: { contentType: file.type as StartReceiptUploadData["body"]["contentType"], size: file.size, replaces },
              ...options,
            }),
          failure,
        );
        const put = await fetch(ticket.url, {
          method: "PUT",
          body: file,
          credentials: "omit",
          referrerPolicy: "no-referrer",
          redirect: "error",
        });
        if (!put.ok) throw new Error(failure);
        await saveChange({ action: "finish", id: ticket.id });
      } else await saveChange(input);
    },
    onSettled: () => client.invalidateQueries({ queryKey }),
  });
  return (
    <fieldset disabled={change.isPending} className="grid min-w-0 gap-2">
      <SectionHeading aside={editable ? <FileButton label="Lägg till bild" onFile={(file) => change.mutate({ file })} /> : undefined}>
        Kvittobilder
      </SectionHeading>
      {editable && <p className="text-xs text-muted-foreground">{hint}</p>}
      {list.isError && (
        <Button variant="link" onClick={() => void list.refetch()}>
          Hämta kvittobilder igen
        </Button>
      )}
      {list.data?.map(({ id: imageId, size }, index, rows) => {
        const label = "bild " + (index + 1);
        return (
          <div key={imageId} className="flex flex-wrap items-center gap-1 rounded-xl border p-2">
            <Preview id={id} imageId={imageId} label={label} />
            <span className="mr-auto text-xs tabular-nums text-muted-foreground">{Math.ceil(size / 1024)} KiB</span>
            {editable && (
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={"Flytta upp " + label}
                  disabled={!index}
                  onClick={() => change.mutate({ action: "up", id: imageId })}
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={"Flytta ned " + label}
                  disabled={index === rows.length - 1}
                  onClick={() => change.mutate({ action: "down", id: imageId })}
                >
                  <ArrowDown />
                </Button>
                <FileButton label="Ersätt" onFile={(file) => change.mutate({ file, replaces: imageId })} />
                <Button
                  variant="destructive"
                  onClick={() => {
                    if (window.confirm("Ta bort " + label + " från inköpet?")) change.mutate({ action: "remove", id: imageId });
                  }}
                >
                  Ta bort
                </Button>
              </>
            )}
          </div>
        );
      })}
      {change.isPending && <p role="status">Sparar…</p>}
      {change.isError && (
        <p role="alert" className="text-destructive">
          {[hint, tooLong].includes(change.error.message) ? change.error.message : failure}
        </p>
      )}
    </fieldset>
  );
}
