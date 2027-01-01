import type { Product } from "@klokkylen/contracts/catalogue";
import { TriangleAlert } from "lucide-react";
import { useCallback, useState } from "react";
import { cn } from "~/shared/utils";

type ProductArtProps = Pick<Product, "id" | "container" | "imageUrl"> & {
  className?: string;
  warnOnError?: boolean;
  loading?: "eager" | "lazy";
  fetchPriority?: "auto" | "low";
};

// A product keeps its own colour across reloads, views, and image changes.
const pastels = [
  "text-[#d7a9b5]", // rose
  "text-[#b8a8d6]", // lavender
  "text-[#9fbedb]", // sky
  "text-[#95c7bb]", // mint
  "text-[#acc58e]", // sage
  "text-[#e0c182]", // butter
  "text-[#e1b097]", // apricot
  "text-[#a6b9cd]", // slate blue
  "text-[#c9a8c6]", // lilac
  "text-[#a8c4a1]", // leaf
];

function pastelFor(id: string) {
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return pastels[(hash >>> 0) % pastels.length];
}

export function ProductArt({ imageUrl, ...props }: ProductArtProps) {
  return imageUrl ? (
    <LinkedProductArt key={imageUrl} imageUrl={imageUrl} {...props} />
  ) : (
    <span data-product-art="missing" className={cn("relative block", props.className)}>
      <DrinkArt id={props.id} container={props.container} />
    </span>
  );
}

function LinkedProductArt({
  id,
  imageUrl,
  container,
  className,
  warnOnError,
  loading = "lazy",
  fetchPriority,
}: Omit<ProductArtProps, "imageUrl"> & { imageUrl: string }) {
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  // A prefetched/cached image may already be complete when the element mounts.
  const checkComplete = useCallback((image: HTMLImageElement | null) => {
    if (image?.complete) setStatus(image.naturalWidth ? "ready" : "failed");
  }, []);

  return (
    <span data-product-art={status} className={cn("relative block", className)}>
      {status !== "ready" && <DrinkArt id={id} container={container} pending={status === "loading"} />}
      {status !== "failed" && (
        <img
          ref={checkComplete}
          src={imageUrl}
          alt=""
          loading={loading}
          fetchPriority={fetchPriority}
          referrerPolicy="no-referrer"
          className={cn("absolute inset-0 size-full object-contain object-bottom", status === "loading" && "opacity-0")}
          onLoad={() => setStatus("ready")}
          onError={() => setStatus("failed")}
        />
      )}
      {status === "failed" && warnOnError && (
        <span
          title="Produktbilden kunde inte läsas in"
          className="absolute -top-1 -right-1 rounded-full bg-card p-0.5 text-amber-700 dark:text-amber-400"
        >
          <TriangleAlert className="size-3.5" aria-hidden="true" />
          <span className="sr-only">Produktbilden kunde inte läsas in</span>
        </span>
      )}
    </span>
  );
}

function DrinkArt({ id, container, pending = false }: Pick<Product, "id" | "container"> & { pending?: boolean }) {
  const className = cn("absolute inset-0 size-full", pastelFor(id), pending && "motion-safe:animate-pulse");
  return container === "can" ? (
    <svg className={className} viewBox="0 0 40 72" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      <rect x="4" y="6" width="32" height="62" rx="5" fill="currentColor" />
      <rect x="7" y="2" width="26" height="6" rx="2" fill="#c7cdd1" />
      <rect x="4" y="62" width="32" height="6" rx="3" fill="#b8bfc4" />
      <rect x="4" y="27" width="32" height="16" fill="#fff" opacity=".7" />
      <rect x="8" y="10" width="4" height="48" rx="2" fill="#fff" opacity=".25" />
    </svg>
  ) : (
    <svg className={className} viewBox="0 0 40 92" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      <rect x="15" y="2" width="10" height="6" rx="1" fill="#b8bfc4" />
      <path d="M15 8h10v14c0 6 11 10 11 20v44a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V42c0-10 11-14 11-20z" fill="currentColor" />
      <rect x="4" y="54" width="32" height="16" fill="#fff" opacity=".7" />
      <rect x="8" y="44" width="4" height="40" rx="2" fill="#fff" opacity=".25" />
    </svg>
  );
}
