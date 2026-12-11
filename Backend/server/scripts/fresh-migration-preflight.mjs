import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { Client } from "pg";

const confirmationVariable = "CERTIFYVAULT_FRESH_MIGRATE_CONFIRM";
const confirmationValue = "I_CONFIRM_FRESH_DATABASE_MIGRATION";
const databaseUrlVariable = "CERTIFYVAULT_FRESH_DATABASE_URL";
const blockedDatabaseNames = new Set([
  "certificate_db",
  "postgres",
  "template0",
  "template1",
]);
const serverDirectory = fileURLToPath(new URL("../", import.meta.url));
const drizzleKitPath = fileURLToPath(
  new URL("../node_modules/drizzle-kit/bin.cjs", import.meta.url),
);

const inventoryQuery = `
  WITH user_schemas AS (
    SELECT oid, nspname
    FROM pg_catalog.pg_namespace
    WHERE nspname NOT IN ('pg_catalog', 'information_schema')
      AND nspname NOT LIKE 'pg_toast%'
      AND nspname NOT LIKE 'pg_temp_%'
      AND nspname NOT LIKE 'pg_toast_temp_%'
  ),
  user_objects AS (
    SELECT n.nspname AS schema_name, c.relname AS object_name,
           'relation (' || c.relkind || ')' AS object_type
    FROM pg_catalog.pg_class c
    JOIN user_schemas n ON n.oid = c.relnamespace
    UNION ALL
    SELECT n.nspname, t.typname, 'type'
    FROM pg_catalog.pg_type t
    JOIN user_schemas n ON n.oid = t.typnamespace
    WHERE t.typtype <> 'p'
      AND NOT (t.typtype = 'b' AND t.typcategory = 'A')
    UNION ALL
    SELECT n.nspname, p.proname, 'routine'
    FROM pg_catalog.pg_proc p
    JOIN user_schemas n ON n.oid = p.pronamespace
    UNION ALL
    SELECT n.nspname, o.oprname, 'operator'
    FROM pg_catalog.pg_operator o
    JOIN user_schemas n ON n.oid = o.oprnamespace
    UNION ALL
    SELECT n.nspname, c.collname, 'collation'
    FROM pg_catalog.pg_collation c
    JOIN user_schemas n ON n.oid = c.collnamespace
    UNION ALL
    SELECT n.nspname, c.conname, 'conversion'
    FROM pg_catalog.pg_conversion c
    JOIN user_schemas n ON n.oid = c.connamespace
    UNION ALL
    SELECT n.nspname, o.opcname, 'operator class'
    FROM pg_catalog.pg_opclass o
    JOIN user_schemas n ON n.oid = o.opcnamespace
    UNION ALL
    SELECT n.nspname, o.opfname, 'operator family'
    FROM pg_catalog.pg_opfamily o
    JOIN user_schemas n ON n.oid = o.opfnamespace
    UNION ALL
    SELECT n.nspname, t.cfgname, 'text search configuration'
    FROM pg_catalog.pg_ts_config t
    JOIN user_schemas n ON n.oid = t.cfgnamespace
    UNION ALL
    SELECT n.nspname, t.dictname, 'text search dictionary'
    FROM pg_catalog.pg_ts_dict t
    JOIN user_schemas n ON n.oid = t.dictnamespace
    UNION ALL
    SELECT n.nspname, t.prsname, 'text search parser'
    FROM pg_catalog.pg_ts_parser t
    JOIN user_schemas n ON n.oid = t.prsnamespace
    UNION ALL
    SELECT n.nspname, t.tmplname, 'text search template'
    FROM pg_catalog.pg_ts_template t
    JOIN user_schemas n ON n.oid = t.tmplnamespace
    UNION ALL
    SELECT nspname, nspname, 'non-default schema'
    FROM user_schemas
    WHERE nspname <> 'public'
    UNION ALL
    SELECT 'database', extname, 'extension'
    FROM pg_catalog.pg_extension
    WHERE extname <> 'plpgsql'
    UNION ALL
    SELECT 'database', evtname, 'event trigger'
    FROM pg_catalog.pg_event_trigger
    UNION ALL
    SELECT 'database', fdwname, 'foreign-data wrapper'
    FROM pg_catalog.pg_foreign_data_wrapper
    UNION ALL
    SELECT 'database', srvname, 'foreign server'
    FROM pg_catalog.pg_foreign_server
    UNION ALL
    SELECT 'database', pubname, 'publication'
    FROM pg_catalog.pg_publication
  )
  SELECT schema_name, object_name, object_type
  FROM user_objects
  ORDER BY schema_name, object_type, object_name
  LIMIT 100
`;

function requireEnvironment() {
  const databaseUrl = process.env[databaseUrlVariable];
  if (!databaseUrl) {
    throw new Error(`${databaseUrlVariable} is required; DATABASE_URL is not used.`);
  }

  if (process.env[confirmationVariable] !== confirmationValue) {
    throw new Error(
      `${confirmationVariable} must equal ${confirmationValue} before preflight can run.`,
    );
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(databaseUrl);
  } catch {
    throw new Error(`${databaseUrlVariable} must be a valid PostgreSQL URL.`);
  }

  if (
    parsedUrl.protocol !== "postgres:" &&
    parsedUrl.protocol !== "postgresql:"
  ) {
    throw new Error(`${databaseUrlVariable} must use the postgres protocol.`);
  }

  const requestedDatabase = decodeURIComponent(parsedUrl.pathname.slice(1));
  if (!requestedDatabase || !parsedUrl.hostname) {
    throw new Error(
      `${databaseUrlVariable} must identify both a database and a host.`,
    );
  }

  if (blockedDatabaseNames.has(requestedDatabase.toLowerCase())) {
    throw new Error(
      `The database name "${requestedDatabase}" is blocked for fresh migrations.`,
    );
  }

  return { databaseUrl, requestedDatabase, requestedHost: parsedUrl.hostname };
}

async function confirmTarget(target) {
  console.log(
    `Fresh migration target: database=${target.database}, server=${target.address}:${target.port}, URL host=${target.requestedHost}`,
  );
  console.log(
    `To continue, type exactly: ${target.database}@${target.address}:${target.port}`,
  );

  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error("Interactive target confirmation is required; refusing to continue.");
  }

  const prompt = createInterface({ input: stdin, output: stdout });
  let answer;
  try {
    answer = await prompt.question("> ");
  } finally {
    prompt.close();
  }

  if (answer !== `${target.database}@${target.address}:${target.port}`) {
    throw new Error("Target confirmation did not match; no migration was started.");
  }
}

async function runPreflight() {
  const { databaseUrl, requestedDatabase, requestedHost } = requireEnvironment();
  const client = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 5000,
    application_name: "certifyvault-fresh-migration-preflight",
  });

  let connected = false;
  let inReadOnlyTransaction = false;
  let failure;

  try {
    await client.connect();
    connected = true;
    await client.query("BEGIN READ ONLY");
    inReadOnlyTransaction = true;

    const targetResult = await client.query(
      `SELECT current_database() AS database,
              inet_server_addr()::text AS address,
              inet_server_port() AS port`,
    );
    const targetRow = targetResult.rows[0];
    if (!targetRow?.database || !targetRow.address || !targetRow.port) {
      throw new Error("Could not identify the connected database and server; refusing to continue.");
    }

    if (targetRow.database !== requestedDatabase) {
      throw new Error(
        "The connected database name did not match the dedicated URL; refusing to continue.",
      );
    }

    if (blockedDatabaseNames.has(targetRow.database.toLowerCase())) {
      throw new Error(
        `The database name "${targetRow.database}" is blocked for fresh migrations.`,
      );
    }

    const publicSchemaResult = await client.query(
      "SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'public') AS exists",
    );
    if (!publicSchemaResult.rows[0]?.exists) {
      throw new Error("The public schema is missing; refusing to continue.");
    }

    const legacyHistoryResult = await client.query(`
      SELECT n.nspname
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relname = '__drizzle_migrations'
        AND c.relkind IN ('r', 'p')
        AND n.nspname NOT IN ('pg_catalog', 'information_schema')
      LIMIT 1
    `);
    if (legacyHistoryResult.rowCount !== 0) {
      throw new Error(
        `Existing Drizzle migration history was found in schema "${legacyHistoryResult.rows[0].nspname}"; no migration was started.`,
      );
    }

    const searchPathResult = await client.query(
      "SELECT current_schemas(false) AS schemas",
    );
    const activeSchemas = searchPathResult.rows[0]?.schemas;
    if (
      !Array.isArray(activeSchemas) ||
      activeSchemas.length !== 1 ||
      activeSchemas[0] !== "public"
    ) {
      throw new Error(
        "The effective search_path is not exactly public; refusing to run unqualified baseline DDL.",
      );
    }

    const objectsResult = await client.query(inventoryQuery);
    if (objectsResult.rowCount !== 0) {
      const sample = objectsResult.rows
        .slice(0, 10)
        .map((row) => `${row.schema_name}.${row.object_name} (${row.object_type})`)
        .join(", ");
      throw new Error(
        `Target is not empty; found user-created schema objects: ${sample}. No migration was started.`,
      );
    }

    await confirmTarget({
      database: targetRow.database,
      address: targetRow.address,
      port: targetRow.port,
      requestedHost,
    });

    await client.query("ROLLBACK");
    inReadOnlyTransaction = false;
  } catch (error) {
    failure = error;
  } finally {
    if (inReadOnlyTransaction) {
      try {
        await client.query("ROLLBACK");
      } catch {
        failure ??= new Error("Could not close the read-only preflight transaction.");
      }
    }

    if (connected) {
      try {
        await client.end();
      } catch {
        failure ??= new Error("Could not close the preflight database connection.");
      }
    }
  }

  if (failure) {
    throw failure;
  }
}

async function runDrizzleMigration() {
  const childEnvironment = { ...process.env };
  delete childEnvironment.DATABASE_URL;
  childEnvironment.CERTIFYVAULT_FRESH_PREFLIGHT_OK = "1";

  const exitCode = await new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        drizzleKitPath,
        "migrate",
        "--config=drizzle.fresh.config.ts",
      ],
      {
        cwd: serverDirectory,
        env: childEnvironment,
        stdio: "inherit",
      },
    );

    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (signal) {
        reject(new Error(`Drizzle Kit exited due to signal ${signal}.`));
        return;
      }
      resolve(code ?? 1);
    });
  });

  process.exitCode = exitCode;
}

try {
  await runPreflight();
  await runDrizzleMigration();
} catch (error) {
  const message =
    error instanceof Error ? error.message : "Unknown preflight error.";
  console.error(`Fresh migration preflight failed: ${message}`);
  console.error("Drizzle Kit was not launched.");
  process.exitCode = 1;
}
