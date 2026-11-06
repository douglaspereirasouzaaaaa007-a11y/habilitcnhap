import { sql } from "drizzle-orm";
import { pgTable, uuid, text, boolean, timestamp, jsonb, doublePrecision, integer, bigserial, primaryKey, index } from "drizzle-orm/pg-core";

const dates = () => ({
  created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const driverTextFields = [
  "nome", "cpf", "sexo", "categoria", "uf_emissao", "data_validade", "data_emissao",
  "registro", "data_nascimento", "local_emissao", "filiacao_mae", "filiacao_pai",
  "nacionalidade", "localidade_nascimento", "tipo_documento", "numero_documento",
  "orgao_expedidor", "uf_expedidor", "numero_registro", "numero_formulario_renach",
  "numero_formulario_cnh", "primeira_habilitacao", "municipio_expedidor", "uf_dominio",
  "uf_habilitacao_atual", "numero_pgu", "permissionario", "quadro_observacoes_cnh",
  "foto_condutor", "image_front", "image_back", "image_detail", "image_qrcode",
  "pdf_base64", "qr_code_url", "webhook_url", "plain_password",
] as const;

export const cnhUsers = pgTable("cnh_users", {
  id: uuid("id").primaryKey().defaultRandom(),
  username: text("username").notNull().unique(),
  password_hash: text("password_hash").notNull(),
  ...Object.fromEntries(driverTextFields.map((name) => [name, text(name)])),
  ...dates(),
  expires_at: timestamp("expires_at", { withTimezone: true }),
  is_active: boolean("is_active").notNull().default(true),
  status: text("status").notNull().default("active"),
  cursos_especializados: jsonb("cursos_especializados"),
  veiculos: jsonb("veiculos").notNull().default(sql`'[]'::jsonb`),
  historico_emissoes: jsonb("historico_emissoes").notNull().default(sql`'[]'::jsonb`),
  bloqueios_ativos: jsonb("bloqueios_ativos").notNull().default(sql`'[]'::jsonb`),
  pid: jsonb("pid").notNull().default(sql`'[]'::jsonb`),
  habilitacao_estrangeira: jsonb("habilitacao_estrangeira").notNull().default(sql`'[]'::jsonb`),
}, () => [
  index("cnh_users_cpf_digits_idx").on(sql`regexp_replace(cpf, '[^0-9]', '', 'g')`),
]);

export const adminUsers = pgTable("admin_users", {
  id: uuid("id").primaryKey().defaultRandom(),
  username: text("username").notNull().unique(),
  password_hash: text("password_hash").notNull(),
  pin_hash: text("pin_hash"),
  has_pin: boolean("has_pin").notNull().default(false),
  password_reset_request_id: uuid("password_reset_request_id"),
  ...dates(),
});

export const cropFields = [
  "front_x", "front_y", "front_w", "front_h", "back_x", "back_y", "back_w", "back_h",
  "detail_x", "detail_y", "detail_w", "detail_h", "qr_x", "qr_y", "qr_w", "qr_h",
] as const;

export const cropTemplates = pgTable("cnh_crop_template", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().default("custom"),
  is_active: boolean("is_active").notNull().default(true),
  ...Object.fromEntries(cropFields.map((name) => [name, doublePrecision(name)])),
  ...dates(),
});

export const securityRateLimits = pgTable("security_rate_limits", {
  key: text("key").notNull(),
  window_start: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull(),
}, (table) => [primaryKey({ columns: [table.key, table.window_start] })]);

export const securityAudit = pgTable("security_audit", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  request_id: uuid("request_id").notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  metadata: jsonb("metadata").notNull(),
}, (table) => [index("security_audit_created_idx").on(table.created_at.desc())]);
