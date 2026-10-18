import test from "node:test";
import assert from "node:assert/strict";
import { legacyImageActions, recoverLegacyImages } from "./legacy-cnh";
import { cropPdfBase64 } from "./pdfCrop";

const images = {
  image_front: "data:image/png;base64,ZnJvbnQ=",
  image_back: "data:image/png;base64,YmFjaw==",
  image_detail: "data:image/png;base64,ZGV0YWls",
  image_qrcode: "data:image/png;base64,cXI=",
};

test("all installed APK action names are supported", () => {
  assert.deepEqual([...legacyImageActions], [
    "update_images", "save_rendered_images", "reprocess_from_pdf", "reprocess_images",
  ]);
});

test("existing four images return unchanged, with no PDF requirement, crop or write", async () => {
  const result = await recoverLegacyImages({
    load: async () => images,
    crop: async () => { throw new Error("must not crop"); },
    save: async () => { throw new Error("must not write"); },
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { success: true, canonical: true, ...images });
});

test("invalid/inactive IDs are refused without crop or write", async () => {
  const result = await recoverLegacyImages({
    load: async () => null,
    crop: async () => { throw new Error("must not crop"); },
    save: async () => { throw new Error("must not write"); },
  });
  assert.equal(result.status, 403);
});

test("missing crops recover only from the stored PDF and return all four images", async () => {
  let writes = 0;
  const result = await recoverLegacyImages({
    load: async () => ({ pdf_base64: "stored-document" }),
    crop: async pdf => { assert.equal(pdf, "stored-document"); return images; },
    save: async saved => { writes++; assert.deepEqual(saved, images); },
  });
  assert.equal(result.status, 200);
  assert.equal(writes, 1);
  assert.deepEqual(result.body, { success: true, canonical: true, ...images });
});

test("legacy PDF in the image field can be repaired without replacing the original PDF", async () => {
  const pdf = "data:application/pdf;base64,c3RvcmVk";
  const result = await recoverLegacyImages({
    load: async () => ({ image_front: pdf }),
    crop: async value => { assert.equal(value, pdf); return images; },
    save: async saved => { assert.ok(!("pdf_base64" in saved)); },
  });
  assert.equal(result.status, 200);
});

test("crop errors and incomplete output preserve every original field", async () => {
  for (const crop of [
    async () => { throw new Error("renderer failed"); },
    async () => ({ ...images, image_qrcode: "" }),
  ]) {
    await assert.rejects(recoverLegacyImages({
      load: async () => ({ pdf_base64: "stored", image_front: images.image_front }),
      crop,
      save: async () => { assert.fail("must not write after failure"); },
    }));
  }
});

test("missing PDF preserves legacy URLs, and cannot synthesize missing documents", async () => {
  const urls = Object.fromEntries(Object.keys(images).map(key => [key, `https://example.invalid/${key}.png`]));
  const deps = {
    crop: async () => { throw new Error("must not crop"); },
    save: async () => { throw new Error("must not write"); },
  };
  assert.equal((await recoverLegacyImages({ ...deps, load: async () => urls })).status, 200);
  assert.equal((await recoverLegacyImages({ ...deps, load: async () => ({ image_front: images.image_front }) })).status, 409);
});

test("real native PDF rendering repairs a synthetic document without touching the database", async () => {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << >> /Contents 4 0 R >>",
    "<< /Length 0 >>\nstream\n\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [i, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 5\n0000000000 65535 f \n${offsets.slice(1).map(n => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  let writes = 0;
  const result = await recoverLegacyImages({
    load: async () => ({ pdf_base64: Buffer.from(pdf).toString("base64") }),
    crop: value => cropPdfBase64(value, null),
    save: async output => {
      writes++;
      for (const value of Object.values(output)) {
        const bytes = Buffer.from(value.split(",")[1], "base64");
        assert.ok(bytes.length > 100);
        assert.equal(bytes.subarray(0, 2).toString("hex"), "ffd8");
      }
    },
  });
  assert.equal(result.status, 200);
  assert.equal(writes, 1);
});
