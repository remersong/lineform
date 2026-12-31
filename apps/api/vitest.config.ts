import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run inside workerd against a local D1, with the real migrations applied (test/setup.ts).
export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: { DEV_AUTH: "1", MODERATORS: "mod@lineform.test", APP_TOKEN_SECRET: "test-app-token-secret", SECRETS_KEY: "test-secrets-key", GOOGLE_CLIENT_ID: "test-client.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "test-google-secret", REVIEW_PASSWORD: "test-review-password", MCP_RESOURCE: "https://api.test/mcp", TEST_MIGRATIONS: migrations },
        },
      }),
    ],
    test: { setupFiles: ["./test/setup.ts"] },
  };
});
