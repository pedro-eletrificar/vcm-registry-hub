import { Hono } from "hono";
import { logger } from "hono/logger";
import { cors } from "hono/cors";
import { prettyJSON } from "hono/pretty-json";
import { icvcmRouter } from "./routes/icvcm.js";

export const app = new Hono();

app.use("*", logger());
app.use("*", cors());
app.use("*", prettyJSON());

app.get("/health", (c) => c.json({ status: "ok", service: "vcm-registry-hub" }));
app.route("/v2", icvcmRouter);
app.notFound((c) => c.json({ error: "Not found" }, 404));
