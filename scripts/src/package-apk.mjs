// Create a Windows-oriented APK source package, never a server/database export.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const output = path.join(root, "generated-artifacts", "cnh-apk-atualizado");
const zipFile = path.join(root, "generated-artifacts", "cnh-apk-1.2.2.zip");
const androidAssets = path.join(root, "artifacts/cnh-digital/android/app/src/main/assets/public");
if (!fs.existsSync(path.join(androidAssets, "index.html"))) {
  throw new Error("Execute pnpm --filter @workspace/cnh-digital run build:apk antes de empacotar.");
}

fs.mkdirSync(output, { recursive: true });
const excluded = new Set([
  "node_modules", ".git", ".gradle", ".idea", ".replit-artifact", "build",
  "local.properties", "google-services.json", "key.properties", "keystore.properties",
]);
const filter = (file) => {
  const name = path.basename(file);
  return !excluded.has(name) &&
    !/^\.env(?:\.|$)/i.test(name) &&
    !/\.(jks|keystore|pem|p12|pfx)$/i.test(name) &&
    !name.endsWith(".tsbuildinfo");
};
const copy = (relative) => fs.cpSync(path.join(root, relative), path.join(output, relative), {
  recursive: true, filter,
});

// Remove only this generated output so older exports cannot leave stale files.
for (const entry of fs.readdirSync(output)) fs.rmSync(path.join(output, entry), { recursive: true, force: true });
for (const relative of [
  "artifacts/cnh-digital", "lib/api-client-react", "docs",
  "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.base.json", "PREPARAR-APK.cmd", ".gitignore",
]) copy(relative);

const original = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const portablePackage = {
  name: "cnh-apk-windows",
  private: true,
  type: "module",
  packageManager: "pnpm@10.26.1",
  engines: { node: ">=22.13.0" },
  scripts: { preinstall: original.scripts.preinstall },
  // Do not export root-only Linux canvas/server/connectors dependencies.
  devDependencies: { typescript: original.devDependencies.typescript },
};
fs.writeFileSync(path.join(output, "package.json"), `${JSON.stringify(portablePackage, null, 2)}\n`);
fs.copyFileSync(path.join(root, "artifacts/cnh-digital/BUILD_APK.md"), path.join(output, "LEIA-ME-APK.md"));
fs.copyFileSync(path.join(root, "artifacts/cnh-digital/BUILD_APK.md"), path.join(output, "LEIA-ME-APK.txt"));

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const absolute = path.join(dir, entry.name);
  return entry.isDirectory() ? walk(absolute) : [absolute];
});
const files = walk(output);
for (const file of files) {
  if (!filter(file) || file.includes(`${path.sep}node_modules${path.sep}`)) {
    throw new Error(`Arquivo não autorizado no pacote: ${path.relative(output, file)}`);
  }
  if (/\.(bat|cmd)$/i.test(file)) {
    // CMD-compatible line endings without changing the workspace source files.
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/\r?\n/g, "\r\n"));
  }
}
const gradle = fs.readFileSync(path.join(output, "artifacts/cnh-digital/android/app/build.gradle"), "utf8");
if (!gradle.includes('applicationId "com.cnhdobrasil.app"') || !gradle.includes("versionCode 5")) {
  throw new Error("Identidade/versão Android inesperada.");
}
const html = fs.readFileSync(path.join(output, "artifacts/cnh-digital/android/app/src/main/assets/public/index.html"), "utf8");
if (!html.includes("assets/")) throw new Error("Build Android ausente.");
if (fs.existsSync(zipFile)) fs.unlinkSync(zipFile);
execFileSync("zip", ["-qr", zipFile, "."], { cwd: output });
const bytes = fs.readFileSync(zipFile);
fs.writeFileSync(`${zipFile}.sha256`, `${createHash("sha256").update(bytes).digest("hex")}  ${path.basename(zipFile)}\n`);
console.log(JSON.stringify({ zip: path.relative(root, zipFile), files: files.length, bytes: bytes.length }));
