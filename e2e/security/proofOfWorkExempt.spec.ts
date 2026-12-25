/**
 * Tests IP exemptions and direct endpoint protection.
 * Requires an exempt test runner IP address.
 * Part of the regular Playwright test suite.
 */

import { test, expect } from "@playwright/test";
import type { APIResponse } from "@playwright/test";
import { prepareVisualisation } from "../../vis/js/utils/e2eVisualisationLoader";

const SEARCH_URL =
  "/search?type=get&vis_type=overview&q=digital%20education" +
  "&service=base&sorting=most-relevant" +
  "&document_types%5B%5D=121&lang_id%5B%5D=all-lang" +
  "&min_descsize=300";

const SEARCH_API_PATH = "/headstart/server/services/";

const SEARCH_SERVICES = [
  "searchBASE.php",
  "searchPubmed.php",
  "searchORCID.php",
  "searchOpenAire.php",
  "searchAQUANAVI.php",
];

/**
 * Verifies that Headstart returned a challenge rejection.
 */
async function expectRejected(response: APIResponse) {
  expect(response.status()).toBe(403);

  expect(await response.json()).toEqual({
    success: false,
    error: "Invalid or expired search challenge.",
  });
}

test.describe("Proof-of-work: endpoint protection", () => {
  // Even exempt clients require a server-issued challenge.
  for (const service of SEARCH_SERVICES) {
    test(`Rejects direct access to ${service}`, async ({ request }) => {
      const response = await request.post(
        `${SEARCH_API_PATH}${service}`,
        {
          form: {
            q: "digital education",
          },
        },
      );

      await expectRejected(response);
    });
  }
});

test.describe("Proof-of-work: exempt clients", () => {
  test("Accepts searches without computational proof-of-work", async ({
    page,
  }) => {
    // Disable computation to verify that the exemption works.
    await page.addInitScript(() => {
      if (location.pathname === "/search") {
        Object.defineProperty(crypto.subtle, "digest", {
          value: async () => {
            throw new Error("Proof-of-work should not be required");
          },
        });
      }
    });

    const [response] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith("/services/searchBASE.php") &&
          response.request().method() === "POST",
      ),
      prepareVisualisation(page, SEARCH_URL),
    ]);

    const params = new URLSearchParams(
      response.request().postData() ?? "",
    );

    // An exempt search still requires a challenge and a zero nonce.
    expect(params.get("pow_challenge")).toMatch(/^[a-f0-9]{64}$/);
    expect(params.get("pow_nonce")).toBe("0");

    expect(response.status()).toBe(200);

    await expect(
      page.locator("#search-term-unique"),
    ).toContainText("digital education");
  });
});