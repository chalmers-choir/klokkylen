// Runs the database suites in a new, migrated database and drops it afterwards. TEST_DATABASE_URL names a local
// server and a role that may create databases; it defaults to the development container. The database it names is never used.
import { SQL } from "bun";

const server = new URL(process.env.TEST_DATABASE_URL || "postgres://klokkylen:development-only@127.0.0.1:5547/klokkylen");
if (!["127.0.0.1", "localhost"].includes(server.hostname)) {
  console.error("TEST_DATABASE_URL must name a PostgreSQL server on this machine.");
  process.exit(1);
}
const root = new URL("..", import.meta.url).pathname;
const name = `klokkylen_test_${crypto.randomUUID().replaceAll("-", "")}`;
const database = new URL(server);
database.pathname = `/${name}`;

async function run(command: string[], cwd: string, env: Record<string, string>) {
  return await Bun.spawn([process.execPath, ...command], { cwd, env: { ...process.env, ...env }, stdio: ["inherit", "inherit", "inherit"] })
    .exited;
}

const admin = new SQL(server.href, { max: 1, connectionTimeout: 5 });
let exitCode = 1;
try {
  await admin.unsafe(`create database ${name}`);
  try {
    exitCode = await run(["run", "db:migrate"], `${root}apps/api`, { DATABASE_URL: database.href });
    if (exitCode === 0) {
      const filters = process.argv.slice(2);
      exitCode = await run(["test", ...(filters.length ? filters : [".integration.test."])], root, { TEST_DATABASE_URL: database.href });
    }
  } finally {
    await admin.unsafe(`drop database ${name} with (force)`);
  }
} finally {
  await admin.close();
}
process.exit(exitCode);
