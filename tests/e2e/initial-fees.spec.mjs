import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { t } from "../../lib/i18n.mjs";
test.use({ actionTimeout: 10000 });

test.afterEach(async ({ page }) => {
  for (const persona of ["viewer", "owner"]) {
    await page
      .context()
      .addCookies([
        { name: "house-persona", value: persona, url: "http://127.0.0.1:3001" },
      ]);
    await page.request.post("/api/profile", { data: { locale: "en" } });
  }
});

async function fixture(page) {
  await page
    .context()
    .addCookies([
      { name: "house-persona", value: "owner", url: "http://127.0.0.1:3001" },
    ]);
  await page.request.post("/api/profile", { data: { locale: "en" } });
  const session = await (await page.request.get("/api/session")).json();
  const cid = session.collections[0].id;
  const snapshot = await (
    await page.request.get(`/api/collections/${cid}`)
  ).json();
  const apartmentId = randomUUID();
  async function put(command) {
    const response = await page.request.post(
      `/api/collections/${cid}/mutations`,
      {
        data: { id: randomUUID(), expectedRevision: 0, ...command },
      },
    );
    expect(response.ok(), await response.text()).toBeTruthy();
  }
  await put({
    type: "apartment.put",
    targetId: apartmentId,
    payload: { name: `Browser ${Date.now()}` },
  });
  for (const [key, value] of Object.entries({
    H01: 100000,
    H02: 5000,
    H03: 100000,
    H04: 0,
    H10: 22000,
    F05: 0,
    F06: 0,
    G06: 0,
    H13: 25000,
  })) {
    await put({
      type: "answer.put",
      targetId: randomUUID(),
      apartmentId,
      criterionId: snapshot.criteria.find((criterion) => criterion.key === key)
        .id,
      checklistRevision: snapshot.collection.checklistRevision,
      payload: { state: "answered", value },
    });
  }
  await page.goto(
    `/?collection=${cid}&page=apartment&apartment=${apartmentId}&tab=costs`,
  );
  await expect(page.locator(".initial-fees")).toBeVisible();
  return { cid, apartmentId, snapshot };
}

async function saveSettings(page) {
  await page
    .locator(".initial-fees")
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(page.locator(".save-status")).toHaveText("Saved");
}
async function choose(page, dialog, name, option) {
  await dialog.getByRole("combobox", { name, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test("initial fees preview, persist, and replace linked custom charges through delete and undo", async ({
  page,
}) => {
  test.setTimeout(90000);
  const { snapshot } = await fixture(page);
  const section = page.locator(".initial-fees");
  const total = section.locator(".initial-fee-totals > div").last();
  await expect(total).toContainText("409,500");
  await expect(section.locator('[data-initial-fee="H01"]')).toContainText(
    "One month paid in advance",
  );
  await expect(section.locator('[data-initial-fee="H13"]')).toContainText(
    "Excluded by choice",
  );
  await section.getByText("Edit estimate assumptions", { exact: true }).click();
  await section
    .getByLabel("Brokerage · % of rent, tax included", { exact: true })
    .fill("55");
  await expect(total).toContainText("354,500");
  await saveSettings(page);
  await page.reload();
  await expect(total).toContainText("354,500");
  await section
    .getByRole("checkbox", { name: "Include estimated amounts", exact: true })
    .uncheck();
  await expect(total).toContainText("227,000");
  await expect(section.locator('[data-initial-fee="H05"]')).toContainText(
    "Estimate excluded",
  );
  await section
    .getByText("Prepaid rent and management", { exact: true })
    .click();
  await section
    .getByLabel("Prepaid rent + management override (JPY)", { exact: true })
    .fill("150000");
  await expect(total).toContainText("272,000");
  await saveSettings(page);
  const manual = page.getByLabel("24-month expense estimate (JPY)", {
    exact: true,
  });
  await manual.fill("777777");
  await manual
    .locator("xpath=ancestor::form")
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(page.locator(".save-status")).toHaveText("Saved");
  await page.reload();
  await expect(total).toContainText("272,000");
  await expect(
    section.getByRole("checkbox", {
      name: "Include estimated amounts",
      exact: true,
    }),
  ).not.toBeChecked();
  await expect(page.locator(".cost-summary")).toContainText("105,000");
  await expect(page.locator(".cost-summary")).toContainText("777,777");

  await page.getByRole("button", { name: "Add a charge", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("Guarantor minimum");
  await choose(
    page,
    dialog,
    t("en", "amountSource"),
    snapshot.criteria.find((item) => item.key === "H07").labels.en,
  );
  await choose(page, dialog, t("en", "formula"), t("en", "percentage"));
  await dialog.getByLabel("%", { exact: true }).fill("10");
  await dialog.getByRole("checkbox", { name: "Rent", exact: true }).check();
  await dialog
    .getByRole("checkbox", { name: "Management fees", exact: true })
    .check();
  await dialog
    .getByLabel("Minimum charge (JPY)", { exact: true })
    .fill("20000");
  await dialog
    .getByRole("checkbox", { name: "Include in initial fee", exact: true })
    .check();
  await dialog
    .getByRole("checkbox", { name: "Estimated amount", exact: true })
    .check();
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(section.locator('[data-initial-fee="H07"]')).toContainText(
    "Guarantor minimum",
  );
  await expect(total).toContainText("272,000");
  await section
    .getByRole("checkbox", { name: "Include estimated amounts", exact: true })
    .check();
  await saveSettings(page);
  await expect(total).toContainText("367,000");
  await page
    .getByRole("button", { name: "Delete: Guarantor minimum", exact: true })
    .click();
  await expect(total).toContainText("399,500");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(total).toContainText("367,000");
  await page
    .locator(".record-row")
    .filter({ hasText: "Guarantor minimum" })
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  await choose(page, dialog, t("en", "phase"), t("en", "recurring"));
  await expect(
    dialog.getByRole("checkbox", {
      name: "Include in initial fee",
      exact: true,
    }),
  ).not.toBeChecked();
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(total).toContainText("399,500");
});

test("initial fee controls and saved viewer totals fit every supported width, language and theme", async ({
  page,
}, testInfo) => {
  test.setTimeout(180000);
  await fixture(page);
  for (const locale of ["en", "ja", "vi"]) {
    await page.request.post("/api/profile", { data: { locale } });
    for (const theme of ["light", "dark"]) {
      await page.evaluate(
        ({ locale, theme }) => {
          localStorage.setItem("house-language", locale);
          localStorage.setItem("house-theme", theme);
        },
        { locale, theme },
      );
      await page.reload();
      const section = page.locator(".initial-fees");
      await expect(
        section.getByRole("heading", {
          name: t(locale, "initialFees"),
          exact: true,
        }),
      ).toBeVisible();
      await section.locator("summary").last().click();
      for (const width of [320, 390, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await section.scrollIntoViewIfNeeded();
        await expect(
          section.getByRole("checkbox", {
            name: t(locale, "includeEstimates"),
            exact: true,
          }),
        ).toBeEnabled();
        const input = section.getByLabel(t(locale, "brokeragePercent"), {
          exact: true,
        });
        await expect(input).toBeEnabled();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        await page.screenshot({
          path: testInfo.outputPath(`initial-${locale}-${theme}-${width}.png`),
          fullPage: true,
        });
      }
    }
  }
  await page
    .context()
    .addCookies([
      { name: "house-persona", value: "viewer", url: "http://127.0.0.1:3001" },
    ]);
  for (const locale of ["en", "ja", "vi"]) {
    await page.request.post("/api/profile", { data: { locale } });
    for (const theme of ["light", "dark"]) {
      await page.evaluate(
        ({ locale, theme }) => {
          localStorage.setItem("house-language", locale);
          localStorage.setItem("house-theme", theme);
        },
        { locale, theme },
      );
      await page.reload();
      await expect(page.locator(".view-only")).toBeVisible();
      for (const width of [320, 390, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        const section = page.locator(".initial-fees");
        await section.scrollIntoViewIfNeeded();
        await expect(
          section.getByRole("checkbox", {
            name: t(locale, "includeEstimates"),
            exact: true,
          }),
        ).toBeDisabled();
        await expect(
          section.locator(".initial-fee-totals > div").last(),
        ).toContainText(locale === "vi" ? "409.500" : "409,500");
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        if (locale === "vi")
          await page.screenshot({
            path: testInfo.outputPath(`initial-viewer-${theme}-${width}.png`),
            fullPage: true,
          });
      }
    }
  }
});
