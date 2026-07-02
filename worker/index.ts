import { Hono } from "hono";
import type { Env } from "./types";
import analytics from "./routes/analytics";
import inbody from "./routes/inbody";
import meals from "./routes/meals";
import photos from "./routes/photos";

const app = new Hono<{ Bindings: Env }>();

app.route("/api/meals", meals);
app.route("/api/photos", photos);
app.route("/api/inbody", inbody);
app.route("/api/analytics", analytics);

export default app;
