import { maxPhotoBytes, maxPhotoEdge, maxPhotoSourceBytes, maxPhotoSourcePixels } from "@klokkylen/contracts/catalogue";

export async function compressPhoto(file: File) {
  const invalid = new Error("Välj en JPEG-, PNG- eller WebP-bild på högst 10 MiB och 32 megapixlar.");
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > maxPhotoSourceBytes) throw invalid;
  const bitmap = await createImageBitmap(file).catch(() => {
    throw invalid;
  });
  try {
    if (bitmap.width * bitmap.height > maxPhotoSourcePixels) throw invalid;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw invalid;
    const longest = Math.max(bitmap.width, bitmap.height);
    for (let edge = Math.min(maxPhotoEdge, longest); edge >= 1; edge = Math.floor(edge * 0.8)) {
      canvas.width = Math.max(1, Math.round((bitmap.width * edge) / longest));
      canvas.height = Math.max(1, Math.round((bitmap.height * edge) / longest));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const result = canvas.toDataURL("image/webp", 0.85);
      if (result.startsWith("data:image/") && result.length <= 4 * Math.floor(maxPhotoBytes / 3)) return result;
    }
    throw invalid;
  } finally {
    bitmap.close();
  }
}
