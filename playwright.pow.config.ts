/**
 * Computational proof-of-work test configuration.
 * Requires a non-exempt test runner IP address.
 */

import { defineConfig } from "@playwright/test";
import baseConfig from "./playwright.config";

export default defineConfig({
  ...baseConfig,

  // Override regular test exclusions.
  testIgnore: [],

  // Execute only computational proof-of-work tests.
  testMatch: "**/security/proofOfWork.spec.ts",
});