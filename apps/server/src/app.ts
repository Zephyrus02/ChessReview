import fastifyStatic from "@fastify/static";
import { fromNodeHeaders } from "better-auth/node";
import Fastify from "fastify";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createQueue } from "./analysis/queue.ts";
import { relabelOutdated } from "./analysis/save.ts";
import { auth } from "./auth/index.ts";
import { config, ROOT } from "./config.ts";
import { db } from "./db/index.ts";
import { apiRoutes, sessionUserId } from "./routes/api.ts";

export async function buildApp() {
  const app = Fastify({ logger: true, trustProxy: config.trustProxy });

  app.addHook("onSend", async (_request, reply) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "same-origin");
    reply.header("Cross-Origin-Opener-Policy", "same-origin");
    reply.header("Cross-Origin-Embedder-Policy", "require-corp");
  });

  app.route({
    method: ["GET", "POST"],
    url: "/api/auth/*",
    async handler(request, reply) {
      const url = new URL(request.url, config.baseUrl);
      const headers = fromNodeHeaders(request.headers);
      headers.set("x-client-ip", request.ip);
      const response = await auth.handler(
        new Request(url, {
          method: request.method,
          headers,
          ...(request.body ? { body: JSON.stringify(request.body) } : {}),
        }),
      );
      reply.status(response.status);
      response.headers.forEach((value, key) => {
        if (key !== "set-cookie") reply.header(key, value);
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) reply.header("set-cookie", cookies);
      return reply.send(response.body ? await response.text() : null);
    },
  });

  /** Open to anyone: whether the app is up, and whether new logins can be made. */
  app.get("/api/health", async () => ({ ok: true, signup: config.allowSignup }));

  await relabelOutdated(db);
  const queue = createQueue(db);
  void queue.wake(); // resume anything left over
  await app.register(apiRoutes(db, sessionUserId, queue), { prefix: "/api" });

  const web = resolve(ROOT, "apps/web/dist");
  if (existsSync(web)) {
    await app.register(fastifyStatic, { root: web });
    app.setNotFoundHandler((request, reply) =>
      request.url.startsWith("/api/") ? reply.code(404).send({ error: "Not found" }) : reply.sendFile("index.html"),
    );
  }
  return app;
}
