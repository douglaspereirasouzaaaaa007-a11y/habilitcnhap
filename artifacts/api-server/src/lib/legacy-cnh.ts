export const legacyImageActions = [
  "update_images", "save_rendered_images", "reprocess_from_pdf", "reprocess_images",
] as const;

type Images = {
  image_front: string;
  image_back: string;
  image_detail: string;
  image_qrcode: string;
};
type StoredDocument = Partial<Images> & { pdf_base64?: string | null };
type Dependencies = {
  load: () => Promise<StoredDocument | null>;
  crop: (pdf: string) => Promise<Images>;
  save: (images: Images) => Promise<void>;
};

// APKs already installed call all of these action names without an admin token.
// They may read/repair their stored document, never replace it with request bytes.
export async function recoverLegacyImages({ load, crop, save }: Dependencies) {
  const stored = await load();
  if (!stored) {
    return { status: 403, body: { success: false, error: "Cadastro indisponível para reprocessamento." } };
  }
  const images: Images = {
    image_front: stored.image_front ?? "",
    image_back: stored.image_back ?? "",
    image_detail: stored.image_detail ?? "",
    image_qrcode: stored.image_qrcode ?? "",
  };
  // Return the exact existing images; opening an old APK must not overwrite them.
  if (Object.values(images).every(value => /^data:image\/(?:png|jpeg|jpg|webp);base64,/i.test(value))) {
    return { status: 200, body: { success: true, canonical: true, ...images } };
  }
  const legacyPdf = Object.values(images).find(value =>
    /^data:application\/(?:pdf|octet-stream);base64,/i.test(value));
  const pdf = stored.pdf_base64 || legacyPdf;
  if (!pdf) {
    // Older records can have only URLs; lack of PDF must not invalidate them.
    if (Object.values(images).every(value => /^https?:\/\/|^\/api\/storage\//i.test(value))) {
      return { status: 200, body: { success: true, canonical: true, ...images } };
    }
    return { status: 409, body: { success: false, error: "PDF original não encontrado; imagens existentes foram preservadas." } };
  }
  // Crop completely before persisting anything. A failure leaves the record intact.
  const cropped = await crop(pdf);
  if (!Object.keys(images).every(key => /^data:image\//i.test(cropped[key as keyof Images] ?? ""))) {
    throw new Error("Não foi possível gerar os quatro recortes; documento existente preservado.");
  }
  await save(cropped);
  return { status: 200, body: { success: true, canonical: true, ...cropped } };
}
