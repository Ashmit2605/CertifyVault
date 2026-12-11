console.error(
  "Fresh migration workflow is not approved for execution. No Drizzle Kit command was run and no database was accessed.",
);
process.exitCode = 1;
