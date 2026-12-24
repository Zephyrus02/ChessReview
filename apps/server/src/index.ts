import { buildApp } from "./app.ts";
import { backup } from "./backup.ts";
import { config } from "./config.ts";

const app = await buildApp();
await app.listen({ port: config.port, host: config.host });

const save = () =>
  backup(config.databasePath, config.backupPath).then(
    (path) => app.log.info(`Database backed up to ${path}`),
    (error: unknown) => app.log.error(error, "Backup failed"),
  );
if (config.production) {
  void save();
  setInterval(save, 24 * 60 * 60 * 1000).unref();
}

// Containers are stopped with a signal. Unfinished analysis resumes on the next start.
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => process.exit(0));
