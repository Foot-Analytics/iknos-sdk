import { defineConfig } from "@hey-api/openapi-ts";

export default defineConfig({
  input: "./openapi/v2.beta.json",
  output: {
    path: "src/generated",
    importFileExtension: ".js",
  },
  plugins: [
    "@hey-api/typescript",
    // throwOnError: true makes the generated client throw by default, and
    // types call results as `{ data }` (never undefined), as in the README.
    { name: "@hey-api/client-fetch", throwOnError: true },
    "@hey-api/sdk",
  ],
});
