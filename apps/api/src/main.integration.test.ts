import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { sessionDigest } from "@chalmers-choir/auth";
import { testDatabase } from "./db/test-database";

const port = 3412;

test("serves health and finishes open requests when asked to stop", async () => {
  const api = Bun.spawn([process.execPath, resolve(import.meta.dir, "main.ts")], {
    env: {
      PATH: process.env.PATH,
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      PORT: String(port),
      APP_VERSION: "1.2.3",
      ENVIRONMENT: "test",
      NODE_ENV: "test",
    },
    stdout: "ignore",
    stderr: "inherit",
  });
  try {
    let response: Response | undefined;
    for (let attempt = 0; !response && attempt < 100; attempt++) {
      response = await fetch(`http://127.0.0.1:${port}/api/health`).catch(() => undefined);
      if (!response) await Bun.sleep(50);
    }
    expect(response?.status).toBe(200);
    expect(await response?.json()).toEqual({ status: "ok", version: "1.2.3", environment: "test" });

    const open = fetch(`http://127.0.0.1:${port}/api/health`);
    await Bun.sleep(1);
    const start = performance.now();
    api.kill("SIGTERM");
    expect(await api.exited).toBe(0);
    expect(performance.now() - start).toBeLessThan(5000);
    expect((await open).status).toBe(200);
  } finally {
    api.kill("SIGKILL");
  }
});

test("starts serving before the one-time receipt cleanup finishes", async () => {
  const db = testDatabase();
  const id = crypto.randomUUID();
  const deleting = Promise.withResolvers<void>();
  const finishDelete = Promise.withResolvers<void>();
  let deletes = 0;
  const garage = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      if (req.method === "DELETE" && new URL(req.url).pathname === "/klokkylen-local/files/" + id) {
        deletes++;
        deleting.resolve();
        await finishDelete.promise;
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 404 });
    },
  });
  await db`insert into storage_file(id, digest, delete_after) values (${id}, repeat('a', 64), now() - interval '1 day')`;
  const api = Bun.spawn([process.execPath, resolve(import.meta.dir, "main.ts")], {
    env: {
      PATH: process.env.PATH,
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      PORT: String(port),
      ENVIRONMENT: "test",
      NODE_ENV: "test",
      S3_ENDPOINT: garage.url.origin,
      S3_REGION: "garage",
      S3_BUCKET: "klokkylen-local",
      S3_ACCESS_KEY_ID: "fixture",
      S3_SECRET_ACCESS_KEY: "fixture",
    },
    stdout: "ignore",
    stderr: "inherit",
  });
  try {
    // Hold the storage delete open to prove it can't hold up request serving.
    const timeout = setTimeout(() => deleting.reject(new Error("Cleanup did not start")), 10_000);
    try {
      await deleting.promise;
    } finally {
      clearTimeout(timeout);
    }
    const response = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(response.status).toBe(200);
    expect(await db`select id from storage_file where id = ${id}`).toHaveLength(1);
    finishDelete.resolve();
    for (let attempt = 0; attempt < 100; attempt++) {
      if (!(await db`select id from storage_file where id = ${id}`).length) break;
      await Bun.sleep(25);
    }
    expect(await db`select id from storage_file where id = ${id}`).toHaveLength(0);
    expect(deletes).toBe(1);
    api.kill("SIGTERM");
    expect(await api.exited).toBe(0);
  } finally {
    finishDelete.resolve();
    api.kill("SIGKILL");
    await garage.stop(true);
    await db.end();
  }
}, 15_000);

test("startup and confirmed manual auth cleanup remove only expired shared auth data", async () => {
  const db = testDatabase();
  const expired = sessionDigest(crypto.randomUUID());
  const active = sessionDigest(crypto.randomUUID());
  const issuer = "https://hub.startup.test";
  const settings = {
    PATH: process.env.PATH,
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    PORT: String(port),
    ENVIRONMENT: "test",
    NODE_ENV: "test",
  };
  await db`insert into auth_session(token_digest, data, issued_at, expires_at)
    values (${expired}, '{}', now()-interval '2 hours', now()-interval '1 hour'),
           (${active}, '{}', now()-interval '1 minute', now()+interval '1 hour')`;
  await db`insert into auth_login(digest, expires_at)
    values (${expired}, now()-interval '1 hour'), (${active}, now()+interval '1 hour')`;
  await db`insert into auth_logout(issuer, jti_digest, subject, issued_at, expires_at)
    values (${issuer}, ${expired}, 'member', now()-interval '2 hours', now()-interval '1 hour'),
           (${issuer}, ${active}, 'member', now()-interval '1 minute', now()+interval '1 hour')`;
  const api = Bun.spawn([process.execPath, resolve(import.meta.dir, "main.ts")], {
    env: settings,
    stdout: "ignore",
    stderr: "inherit",
  });
  async function remaining(digest: string) {
    const [row] = await db`select
      exists(select 1 from auth_session where token_digest = ${digest}) as session,
      exists(select 1 from auth_login where digest = ${digest}) as login,
      exists(select 1 from auth_logout where issuer = ${issuer} and jti_digest = ${digest}) as logout`;
    return row;
  }
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      const row = await remaining(expired);
      if (row && !row.session && !row.login && !row.logout) break;
      await Bun.sleep(50);
    }
    expect(await remaining(expired)).toEqual({ session: false, login: false, logout: false });
    expect(await remaining(active)).toEqual({ session: true, login: true, logout: true });
    const manual = sessionDigest(crypto.randomUUID());
    await db`insert into auth_login(digest, expires_at) values (${manual}, now()-interval '1 hour')`;
    expect((await fetch(`http://127.0.0.1:${port}/api/health`)).status).toBe(200);
    expect(await remaining(manual)).toMatchObject({ login: true });
    const cli = Bun.spawn([process.execPath, resolve(import.meta.dir, "../cli.ts"), "auth", "cleanup", "--yes"], {
      env: { ...settings, APP_ORIGIN: "http://127.0.0.1:5175" },
      stdout: "pipe",
      stderr: "inherit",
    });
    const [code, output] = await Promise.all([cli.exited, new Response(cli.stdout).text()]);
    expect(code).toBe(0);
    expect(output).toContain("Expired login markers:");
    expect(await remaining(manual)).toMatchObject({ login: false });
    expect(await remaining(active)).toEqual({ session: true, login: true, logout: true });
    api.kill("SIGTERM");
    expect(await api.exited).toBe(0);
  } finally {
    api.kill("SIGKILL");
    await db.end();
  }
}, 15_000);
