import express, { type Express, type ErrorRequestHandler } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { auditRequests } from "./lib/security";
import backupsRouter from "./routes/backups";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(auditRequests);
app.use(cors());
app.use("/api", backupsRouter);
// Limite generoso para aceitar PDF + foto + assinatura em base64 no mesmo payload
// (um PDF de CNH + imagens pode facilmente passar de 5MB em base64)
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

app.use("/api", router);

const handleError: ErrorRequestHandler = (err, req, res, _next) => {
  const status = err?.type === "entity.too.large" ? 413 : err instanceof SyntaxError ? 400 : 500;
  // Do not log parser errors: their `body` property may contain credentials/PDFs.
  req.log.warn({ status, error_type: err?.type ?? err?.name }, "Request rejected");
  res.status(status).json({ success: false, error: status === 413 ? "Arquivo ou solicitação excede o limite permitido." :
    status === 400 ? "JSON inválido." : "Falha interna ao processar a solicitação." });
};
app.use(handleError);

export default app;
