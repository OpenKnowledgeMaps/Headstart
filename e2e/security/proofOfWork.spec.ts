/**
 * Tests computational proof-of-work and challenge verification.
 * Requires a non-exempt test runner IP address.
 *
 * Run: npx playwright test --config=playwright.pow.config.ts
 */

import { test, expect } from "@playwright/test";
import type { Page, Response, APIResponse } from "@playwright/test";
import { createHash } from "node:crypto";
import { prepareVisualisation } from "../../vis/js/utils/e2eVisualisationLoader";

const SEARCH_URL =
  "/search?type=get&vis_type=overview&q=digital%20education" +
  "&service=base&sorting=most-relevant" +
  "&document_types%5B%5D=121&lang_id%5B%5D=all-lang" +
  "&min_descsize=300";

const SEARCH_ENDPOINT = "**/services/searchBASE.php";

const DIFFICULTY = 14;

/**
 * Independently verifies the SHA-256 proof.
 */
function hasValidProof(
  challenge: string,
  nonce: string,
  difficulty: number,
): boolean {
  const hash = createHash("sha256")
    .update(`${challenge}:${nonce}`)
    .digest();

  for (let bit = 0; bit < difficulty; bit++) {
    if ((hash[bit >> 3] & (128 >> (bit % 8))) !== 0) {
      return false;
    }
  }

  return true;
}

/**
 * Verifies that Headstart returned a challenge rejection.
 */
async function expectRejected(response: Response | APIResponse) {
  expect(response.status()).toBe(403);

  expect(await response.json()).toEqual({
    success: false,
    error: "Invalid or expired search challenge.",
  });
}

/**
 * Modifies a search request before forwarding it to Headstart.
 */
async function submitModifiedSearch(
  page: Page,
  modify: (params: URLSearchParams) => void,
) {
  await page.route(SEARCH_ENDPOINT, async (route) => {
    const params = new URLSearchParams(
      route.request().postData() ?? "",
    );

    modify(params);

    await route.continue({
      postData: params.toString(),
    });
  });

  const [response] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().endsWith("/services/searchBASE.php") &&
        response.request().method() === "POST",
    ),
    page.goto(SEARCH_URL),
  ]);

  return response;
}

/**
 * Simulates a failure of the Web Crypto API.
 */
async function disableProofOfWorkComputation(page: Page) {
  await page.addInitScript(() => {
    if (location.pathname === "/search") {
      Object.defineProperty(crypto.subtle, "digest", {
        value: async () => {
          throw new Error("Simulated Web Crypto failure");
        },
      });
    }
  });
}

test.describe("Proof-of-work: non-exempt clients", () => {
  test("Accepts valid proof-of-work and rejects its reuse", async ({
    page,
  }) => {
    const [response] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith("/services/searchBASE.php") &&
          response.request().method() === "POST",
      ),
      prepareVisualisation(page, SEARCH_URL),
    ]);

    const originalRequest = response.request();

    const params = new URLSearchParams(
      originalRequest.postData() ?? "",
    );

    const challenge = params.get("pow_challenge")!;
    const nonce = params.get("pow_nonce")!;

    expect(challenge).toMatch(/^[a-f0-9]{64}$/);
    expect(nonce).toMatch(/^\d+$/);

    // Check that the browser actually solved the challenge.
    expect(
      hasValidProof(challenge, nonce, DIFFICULTY),
      `Invalid proof at difficulty ${DIFFICULTY}. ` +
        `Received nonce: ${nonce}. ` +
        "Check the IP exclusion list and configured difficulty.",
    ).toBe(true);

    expect(response.status()).toBe(200);

    await expect(
      page.locator("#search-term-unique"),
    ).toContainText("digital education");

    // Replay the accepted request using the same session.
    const replayResponse = await page.request.post(
      originalRequest.url(),
      {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        data: originalRequest.postData() ?? "",
      },
    );

    await expectRejected(replayResponse);
  });

  test("Rejects missing proof-of-work parameters", async ({ page }) => {
    const response = await submitModifiedSearch(page, (params) => {
      params.delete("pow_challenge");
      params.delete("pow_nonce");
    });

    await expectRejected(response);
  });

  test("Rejects an unknown challenge", async ({ page }) => {
    const response = await submitModifiedSearch(page, (params) => {
      params.set("pow_challenge", "0".repeat(64));
    });

    await expectRejected(response);
  });

  test("Rejects a malformed nonce", async ({ page }) => {
    const response = await submitModifiedSearch(page, (params) => {
      params.set("pow_nonce", "invalid-nonce");
    });

    await expectRejected(response);
  });

  test("Rejects a cryptographically incorrect nonce", async ({ page }) => {
    const response = await submitModifiedSearch(page, (params) => {
      const challenge = params.get("pow_challenge")!;

      // Find a syntactically valid nonce that fails verification.
      let invalidNonce = 1;

      while (
        hasValidProof(challenge, String(invalidNonce), DIFFICULTY)
      ) {
        invalidNonce++;
      }

      params.set("pow_nonce", String(invalidNonce));
    });

    await expectRejected(response);
  });

  test("Does not forward a search if computation fails", async ({
    page,
  }) => {
    const forwardedRequests: string[] = [];

    // Record and abort any search or fallback requests.
    await page.route(
      /\/server\/services\/(?:search[^/]+\.php|getLastVersion\.php)(?:\?.*)?$/,
      async (route) => {
        forwardedRequests.push(route.request().url());
        await route.abort();
      },
    );

    await disableProofOfWorkComputation(page);

    await page.goto(SEARCH_URL);

    await expect(page.locator("#status")).toHaveText(
      "Could not initialise your search. Please try again.",
    );

    // Allow time to detect incorrectly scheduled fallback requests.
    await page.waitForTimeout(12000);

    expect(forwardedRequests).toHaveLength(0);
  });
});