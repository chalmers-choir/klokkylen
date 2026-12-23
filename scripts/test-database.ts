import { SQL } from "bun";

const root = new URL("..", import.meta.url).pathname;

/** Runs a command from the repository root, or a directory in it, and returns its exit code. */
export async function run(command: string[], { cwd = "", env = {} }: { cwd?: string; env?: Record<string, string> } = {}) {
  return await Bun.spawn([process.execPath, ...command], {
    cwd: root + cwd,
    env: { ...process.env, ...env },
    stdio: ["inherit", "inherit", "inherit"],
  }).exited;
}

/**
 * Creates a migrated database, passes its URL on and drops it afterwards. TEST_DATABASE_URL names a local server and a
 * role that may create databases; it defaults to the development container. The database it names is never used.
 */
export async function withTestDatabase(action: (url: string) => Promise<number>) {
  const server = new URL(process.env.TEST_DATABASE_URL || "postgres://klokkylen:development-only@127.0.0.1:5547/klokkylen");
  if (!["127.0.0.1", "localhost"].includes(server.hostname)) {
    throw new Error("TEST_DATABASE_URL must name a PostgreSQL server on this machine.");
  }
  const name = `klokkylen_test_${crypto.randomUUID().replaceAll("-", "")}`;
  const database = new URL(server);
  database.pathname = `/${name}`;

  const admin = new SQL(server.href, { max: 1, connectionTimeout: 5 });
  try {
    await admin.unsafe(`create database ${name}`);
    try {
      const migrated = await run(["run", "db:migrate"], { cwd: "apps/api", env: { DATABASE_URL: database.href } });
      return migrated === 0 ? await action(database.href) : migrated;
    } finally {
      await admin.unsafe(`drop database ${name} with (force)`);
    }
  } finally {
    await admin.close();
  }
}
