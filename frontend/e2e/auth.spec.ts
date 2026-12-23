import { expect, test } from "@playwright/test";

test.describe("Auth and session proxy guard", () => {
  test("redirects unauthenticated visitors from protected routes to /login", async ({ page }) => {
    await page.goto("/crm/emails");
    await expect(page).toHaveURL(/\/login\?next=%2Fcrm%2Femails/);
    await expect(page.getByRole("heading", { name: /sign in/i })).toBeVisible();
  });

  test("OTP input supports pasting a 6-digit code", async ({ page }) => {
    await page.goto("/verify-otp?email=user@company.com");
    const firstDigit = page.getByLabel("OTP digit 1");
    await firstDigit.fill("482910");
    await expect(page.getByLabel("OTP digit 6")).toHaveValue("0");
  });

  test("forgot-password displays generic non-enumerating confirmation", async ({ page }) => {
    await page.route("**/api/v1/auth/forgot-password", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: {} }) });
    });

    await page.goto("/forgot-password");
    await page.getByLabel(/work email/i).fill("nobody@company.com");
    await page.getByRole("button", { name: /send reset otp/i }).click();
    await expect(page.getByRole("status")).toContainText(
      "If an account exists for that email address, a 6-digit verification code has been sent.",
    );
  });
});
