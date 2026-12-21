import { formats, maxReceiptBytes } from "@klokkylen/contracts/receipt-images";

export const receiptHint = "JPEG, PNG eller WebP upp till 10 MiB. Bilder över 150 KB komprimeras före uppladdning.";
export const tooLong = "Dela upp kvittot i flera bilder så att texten går att läsa.";

function jpeg(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(tooLong))), "image/jpeg", quality),
  );
}

export async function compressReceipt(file: File): Promise<Blob> {
  if (!formats.some((type) => type === file.type) || !file.size || file.size > 10 * 1024 * 1024) throw new Error(receiptHint);
  if (file.size <= maxReceiptBytes) return file;
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error(tooLong);
    // Keep fine print legible. Reduce quality before reducing resolution, always from the original.
    const longest = Math.max(bitmap.width, bitmap.height);
    const shortest = Math.min(bitmap.width, bitmap.height);
    for (let scale = Math.min(1, 2400 / longest); scale * shortest >= Math.min(shortest, 560); scale *= 0.85) {
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      context.fillStyle = "white";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.9, 0.78, 0.65, 0.5]) {
        const result = await jpeg(canvas, quality);
        if (result.size <= maxReceiptBytes) return result;
      }
    }
    throw new Error(tooLong);
  } finally {
    bitmap.close();
  }
}
