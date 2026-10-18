import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

// Exports current source, including newly added files, not old Git history or user data.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const allowedDirs = new Set(["artifacts", "lib", "scripts", "docs"]);
const rootFiles = new Set([".gitignore", ".replitignore", ".replit", "replit.nix", "replit.md", ".npmrc",
  "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "PREPARAR-APK.cmd", "tsconfig.json", "tsconfig.base.json"]);
const excludedParts = new Set(["node_modules", ".git", "dist", "build", ".gradle", ".cache", ".idea"]);
const names = [...new Set(execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8" }).split("\0"))]
  .filter(name => {
    const parts = name.split("/");
    if (!allowedDirs.has(parts[0]) && !rootFiles.has(name)) return false;
    if (parts.some(part => excludedParts.has(part))) return false;
    if (/^\.env(?:\.|$)/i.test(path.basename(name)) ||
      /(?:^|\/)(?:local|key|keystore)\.properties$|\.(?:jks|keystore|pem|p12|pfx|db|sqlite|apk|aab)$/i.test(name)) return false;
    const absolute = path.join(root, name);
    return fs.existsSync(absolute) && fs.lstatSync(absolute).isFile();
  }).sort();
const npmrc = fs.readFileSync(path.join(root, ".npmrc"), "utf8");
if (/(_authToken|_password|_auth)\s*=/i.test(npmrc)) throw new Error("Revise credenciais no .npmrc antes de exportar.");
const version = fs.readFileSync(path.join(root, "artifacts/cnh-digital/android/app/build.gradle"), "utf8")
  .match(/versionName "([0-9.]+)"/)?.[1];
if (!version) throw new Error("Versão Android ausente.");
const target = path.join(root, "generated-artifacts", `cnh-projeto-completo-${version}.zip`);
fs.mkdirSync(path.dirname(target), { recursive: true });
execFileSync("python3", ["-c", `
import sys, zipfile, json, pathlib
root,target=sys.argv[1:]
names=json.load(sys.stdin)
required=['PREPARAR-APK.cmd','artifacts/api-server/package.json','artifacts/cnh-digital/android/app/build.gradle','docs/api-cnh-cursos.md','docs/prompt-outro-sistema-cursos.txt']
assert all(n in names for n in required)
with zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED) as z:
  for n in names: z.write(pathlib.Path(root)/n,n)
  z.writestr('LEIA-ME-CODIGO-COMPLETO.txt','Código atual do aplicativo, Android, servidor, bibliotecas, scripts e documentação. Não inclui histórico Git, credenciais, chave de assinatura, documentos, banco de usuários ou anexos da conversa. Não substitua o backend atual para atualizar o APK. Veja artifacts/cnh-digital/BUILD_APK.md e docs/api-cnh-cursos.md.')
with zipfile.ZipFile(target) as z:
  assert z.testzip() is None
  for n in names: assert z.read(n)==(pathlib.Path(root)/n).read_bytes()
`, root, target], { input: JSON.stringify(names), encoding: "utf8", maxBuffer: 1024 * 1024 });
const digest = createHash("sha256").update(fs.readFileSync(target)).digest("hex");
fs.writeFileSync(`${target}.sha256`, `${digest}  ${path.basename(target)}\n`);
console.log(JSON.stringify({ file: path.relative(root, target), sourceFiles: names.length, bytes: fs.statSync(target).size, sha256: digest }));
