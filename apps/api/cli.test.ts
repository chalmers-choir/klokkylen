import { expect, test } from "bun:test";

function run(args: string[], input = "") {
  const result = Bun.spawnSync([process.execPath, "cli.ts", ...args], {
    cwd: import.meta.dir,
    stdin: Buffer.from(input),
    env: {
      ...process.env,
      NODE_ENV: "production",
      ENVIRONMENT: "production",
      APP_VERSION: "fixture",
      APP_ORIGIN: "https://klokkylen.chalmerssangkor.se",
      DATABASE_URL: "",
      PORT: "secret-invalid-port",
      S3_ENDPOINT: "",
      S3_SECRET_ACCESS_KEY: "secret-key",
    },
  });
  return { code: result.exitCode, output: result.stdout.toString() + result.stderr.toString() };
}

test("non-interactive help lists commands and warns about production", () => {
  const { output, code } = run([]);
  expect(code).toBe(0);
  expect(output).toContain("PRODUCTION");
  expect(output).toContain("bun cli.ts db check");
  expect(output).toContain("bun cli.ts storage cleanup --yes");
  expect(run(["storage", "cleanup"]).code).toBe(2);
  expect(output).toContain("bun cli.ts storage migrate-photos --yes");
  expect(run(["storage", "migrate-photos"]).code).toBe(2);
  expect(output).toContain("bun cli.ts auth cleanup --yes");
  expect(run(["auth", "cleanup"]).code).toBe(2);
  expect(run(["unknown"]).code).toBe(2);
});

test("simple input retries invalid choices and stops on cancellation or EOF", () => {
  const { output, code } = run(["--simple"], "bad\r\n2\r\n2\r\n4\r\n1\r\n");
  expect(code).toBe(0);
  expect(output).toContain("Enter a number");
  expect(output).toContain("migrate service");
  expect(output).not.toContain("failed");
  expect(output).not.toContain("\x1b");
  expect(run(["--simple"]).code).toBe(0);
});

test("failed checks return nonzero without exposing configuration", () => {
  expect(run(["db", "check"]).code).toBe(1);
  const storage = run(["storage", "check"]);
  expect(storage.code).toBe(1);
  expect(storage.output).toContain("Check service status and configuration");
  expect(storage.output).not.toContain("secret-key");
  const cleanup = run(["storage", "cleanup", "--yes"]);
  expect(cleanup.code).toBe(1);
  expect(cleanup.output).not.toContain("secret-key");
  const { output, code } = run(["health"]);
  expect(code).toBe(1);
  expect(output).not.toContain("secret-invalid-port");
});
