import { backup } from "./backup.ts";
import { config } from "./config.ts";

console.log(`Saved ${await backup(config.databasePath, config.backupPath)}`);
