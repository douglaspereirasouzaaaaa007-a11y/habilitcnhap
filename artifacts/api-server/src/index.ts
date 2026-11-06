import app from "./app";
import { logger } from "./lib/logger";
import { pool } from "@workspace/db";
import { initializeSecurity } from "./lib/security";
import { bootstrapAdmin } from "./lib/bootstrap-admin";
import { applyAdminPasswordReset } from "./lib/admin-password-reset";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error("PORT environment variable is required but was not provided.");
}

const port = Number(rawPort);
if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// ── Migrations — rodam ANTES do servidor aceitar requisições ────────────────
// Garante que todas as colunas existem na produção.
// ADD COLUMN IF NOT EXISTS é idempotente: seguro rodar sempre.

async function runMigrations() {
  const columns: Array<[string, string]> = [
    ["plain_password",           "TEXT"],
    ["pdf_base64",               "TEXT"],
    ["qr_code_url",              "TEXT"],
    ["webhook_url",              "TEXT"],
    ["expires_at",               "TIMESTAMPTZ"],
    ["is_active",                "BOOLEAN DEFAULT true"],
    ["status",                   "TEXT DEFAULT 'active'"],
    ["localidade_nascimento",    "TEXT"],
    ["tipo_documento",           "TEXT"],
    ["numero_documento",         "TEXT"],
    ["orgao_expedidor",          "TEXT"],
    ["uf_expedidor",             "TEXT"],
    ["numero_registro",          "TEXT"],
    ["numero_formulario_renach", "TEXT"],
    ["numero_formulario_cnh",    "TEXT"],
    ["primeira_habilitacao",     "TEXT"],
    ["municipio_expedidor",      "TEXT"],
    ["uf_dominio",               "TEXT"],
    ["uf_habilitacao_atual",     "TEXT"],
    ["numero_pgu",               "TEXT"],
    ["permissionario",           "TEXT"],
    ["quadro_observacoes_cnh",   "TEXT"],
    ["cursos_especializados",    "JSONB"],
    ["foto_condutor",            "TEXT"],
    ["veiculos",                 "JSONB DEFAULT '[]'::jsonb"],
    ["historico_emissoes",       "JSONB DEFAULT '[]'::jsonb"],
    ["bloqueios_ativos",         "JSONB DEFAULT '[]'::jsonb"],
    ["pid",                      "JSONB DEFAULT '[]'::jsonb"],
    ["habilitacao_estrangeira",  "JSONB DEFAULT '[]'::jsonb"],
  ];

  for (const [col, type] of columns) {
    try {
      await pool.query(
        `ALTER TABLE cnh_users ADD COLUMN IF NOT EXISTS "${col}" ${type}`
      );
    } catch (e) {
      logger.warn({ err: e, col }, `Migration: falha ao adicionar coluna ${col}`);
    }
  }
  await initializeSecurity();
  await bootstrapAdmin();
  const resetStatus = await applyAdminPasswordReset();
  if (resetStatus !== "disabled") {
    logger.info({ status: resetStatus }, "Recuperação administrativa de uso único");
  }
  logger.info("Migrations concluídas");

  // Migração de dados: normaliza sexo onde está nulo/vazio
  try {
    const r = await pool.query(`
      UPDATE cnh_users
      SET sexo = CASE
        WHEN lower(translate(
               split_part(trim(nome), ' ', 1),
               'áàãâéêíóôõúüçÁÀÃÂÉÊÍÓÔÕÚÜÇ',
               'aaaaeeiooouucaaaaeeiooouuc'
             )) LIKE '%a'
        THEN 'Feminino'
        ELSE 'Masculino'
      END,
      updated_at = now()
      WHERE (sexo IS NULL OR trim(sexo) = '') AND nome IS NOT NULL
    `);
    if (r.rowCount && r.rowCount > 0) {
      logger.info({ count: r.rowCount }, "Sexo inferido pelo nome");
    }
  } catch (e) {
    logger.warn({ err: e }, "Migration: falha ao normalizar sexo");
  }
}

// Rodar migrations e só então iniciar o servidor
runMigrations()
  .then(() => {
    app.listen(port, (err) => {
      if (err) {
        logger.error({ err }, "Error listening on port");
        process.exit(1);
      }
      logger.info({ port }, "Server listening");
      // Publishing an app update must not start a data-deletion job.
      // Incident cleanup remains available only through the confirmed admin action.
    });
  })
  .catch((err) => {
    logger.error({ err }, "Migrations falharam — servidor não iniciado");
    process.exit(1);
  });
