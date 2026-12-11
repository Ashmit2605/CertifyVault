import { defineConfig } from "drizzle-kit";

const databaseUrl = process.env.CERTIFYVAULT_FRESH_DATABASE_URL;

if (!databaseUrl) {
  throw new Error(
    "CERTIFYVAULT_FRESH_DATABASE_URL is required for fresh migrations.",
  );
}

if (
  process.argv.includes("migrate") &&
  process.env.CERTIFYVAULT_FRESH_PREFLIGHT_OK !== "1"
) {
  throw new Error(
    "Fresh migrations must be launched through npm run db:fresh:migrate.",
  );
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./src/db/fresh-migrations",
  dialect: "postgresql",
  migrations: {
    schema: "certifyvault_fresh_migrations",
    table: "__drizzle_migrations",
  },
  dbCredentials: {
    url: databaseUrl,
  },
});
