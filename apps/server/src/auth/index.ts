import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { config } from "../config.ts";
import { db } from "../db/index.ts";
import * as schema from "../db/schema.ts";

export const auth = betterAuth({
  baseURL: config.baseUrl,
  secret: config.secret,
  database: drizzleAdapter(db, { provider: "sqlite", schema }),
  emailAndPassword: { enabled: true, minPasswordLength: 10, disableSignUp: !config.allowSignup },
  // Set by app.ts from the connection, so a visitor cannot fake it to dodge the rate limit.
  advanced: { ipAddress: { ipAddressHeaders: ["x-client-ip"] } },
});
