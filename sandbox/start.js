import { startSandbox } from "./sandbox.js";

console.log("Starting the sandbox (temporary database, made-up posts)…");

try {
  const { loginUrl, stop } = await startSandbox();

  // Replace the database library's own handlers, which would stop Postgres
  // while the app is still connected to it.
  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.removeAllListeners(signal);
    process.on(signal, async () => {
      if (stopping) return;
      stopping = true;
      await stop();
      console.log("\nSandbox stopped and its data deleted.");
      process.exit(0);
    });
  }

  console.log(`\nSandbox ready. Open ${loginUrl}\nPress Ctrl+C to stop; its data is deleted.\n`);
} catch (err) {
  console.error(err.message || err);
  process.exit(1);
}
