import { Router } from "express";
import { pool } from "@workspace/db";
import { ChangeUserPasswordBody } from "@workspace/api-zod";
import { rateClient, rateLimit } from "../lib/security";
import { changeDriverPassword } from "../lib/driver-password";

const router = Router();

router.post("/fn/user-change-password", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  if (!await rateLimit(req, res, "driver-password-ip", rateClient(req), 10, 900)) return;
  const parsed = ChangeUserPasswordBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: "Informe a senha atual e uma nova senha de 8 a 64 caracteres." });
    return;
  }
  const input = parsed.data;
  if (input.current_password.includes("\0") || input.new_password.includes("\0") ||
      !input.new_password.trim() || Buffer.byteLength(input.new_password, "utf8") > 72) {
    res.status(400).json({ success: false, error: "Senha inválida. Use de 8 a 64 caracteres, até 72 bytes." });
    return;
  }
  if (input.new_password === input.current_password) {
    res.status(400).json({ success: false, error: "A nova senha deve ser diferente da senha atual." });
    return;
  }
  if (!await rateLimit(req, res, "driver-password-account", input.user_id.toLowerCase(), 5, 900)) return;
  if (!await rateLimit(req, res, "driver-password-global", "all", 120, 60)) return;
  try {
    const changed = await changeDriverPassword(pool, input);
    if (!changed) {
      res.status(401).json({ success: false, error: "Senha atual incorreta ou cadastro indisponível." });
      return;
    }
    res.locals.auditActor = `driver:${input.user_id}`;
    res.json({ success: true });
  } catch {
    // Never log submitted credentials, SQL parameters or full driver records.
    req.log.error({ action: "driver-password-change" }, "Falha ao alterar senha do condutor");
    res.status(503).json({ success: false, error: "Não foi possível alterar a senha agora. Tente novamente." });
  }
});

export default router;
