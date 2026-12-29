import { expect, test } from "bun:test";
import { resolve } from "node:path";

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
