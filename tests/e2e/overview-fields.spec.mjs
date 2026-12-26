import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { t } from "../../lib/i18n.mjs";

test("overview fields can be selected, ordered, edited and shared within one collection", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120000);
  await context.addCookies([
    { name: "house-persona", value: "owner", url: "http://127.0.0.1:3001" },
  ]);
  const collections = [];
  const create = async (type, endpoint, payload) => {
    const current = await (await page.request.get(endpoint)).json();
    const response = await page.request.post(`${endpoint}/mutations`, {
      data: {
        id: randomUUID(),
        targetId: randomUUID(),
        type,
        expectedRevision: 0,
        checklistRevision: current.collection.checklistRevision,
        payload,
      },
    });
    expect(response.ok()).toBe(true);
    return (await response.json()).record;
  };
  try {
    for (const name of ["Overview choices", "Independent overview"]) {
      const response = await page.request.post("/api/collections", {
        data: { name: `${name} ${randomUUID()}` },
      });
      expect(response.ok()).toBe(true);
      collections.push(await response.json());
    }
    const endpoint = `/api/collections/${collections[0].id}`;
    const first = await create("apartment.put", endpoint, {
      name: "First home",
      room: "307",
      handoverDate: "2026-11-01",
    });
    const second = await create("apartment.put", endpoint, {
      name: "Second home",
      room: "501",
    });
    const fixture = await (await page.request.get(endpoint)).json();
    const custom = await create("criterion.put", endpoint, {
      sectionId: fixture.sections.find((s) => s.key === "A").id,
      key: `custom.${randomUUID()}`,
      type: "text",
      sourceLocale: "en",
      labels: {
        en: "Balcony outlook",
        vi: "Hướng nhìn ban công",
        ja: "バルコニーの眺望",
      },
      guidance: {},
      scope: "apartment",
      order: 999,
      importance: "information",
      stages: ["V"],
      choices: [],
      supportFields: [],
    });
    const url = (collection, apartment) =>
      `/?collection=${collection.id}&page=apartment&apartment=${apartment.id}&tab=overview`;
    await page.request.post("/api/profile", { data: { locale: "en" } });
    await page.goto(url(collections[0], first));
    await page.evaluate(() => localStorage.setItem("house-language", "en"));
    await page.reload();
    const facts = page.locator(".overview-summary .facts-grid");
    await expect(facts.locator("dt")).toHaveCount(6);
    await page
      .getByRole("button", { name: "Choose fields", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("status")).toContainText("6/6");
    await expect(
      dialog.getByRole("checkbox", { name: "Balcony outlook", exact: true }),
    ).toBeDisabled();
    for (const key of [
      "viewingAt",
      "rentStart",
      "agentName",
      "agentEmail",
      "agentPhone",
    ]) {
      await dialog
        .getByRole("checkbox", { name: t("en", key), exact: true })
        .uncheck();
    }
    await dialog
      .getByRole("searchbox", { name: "Search fields" })
      .fill("Balcony outlook");
    await dialog
      .getByRole("checkbox", { name: "Balcony outlook", exact: true })
      .check();
    await dialog.getByRole("searchbox").fill("");
    await dialog
      .getByRole("checkbox", { name: t("en", "handoverDate"), exact: true })
      .check();
    await dialog
      .getByRole("button", { name: "Move up: Balcony outlook", exact: true })
      .click();
    await dialog
      .getByRole("button", { name: t("en", "save"), exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(facts.locator("dt")).toContainText([
      "Balcony outlook",
      t("en", "room"),
      t("en", "handoverDate"),
    ]);
    await page
      .getByRole("button", { name: "Edit: Balcony outlook", exact: true })
      .click();
    await dialog
      .getByRole("textbox", { name: "Answer", exact: true })
      .fill("Open view of the park");
    await expect
      .poll(async () => {
        const saved = await (await page.request.get(endpoint)).json();
        return saved.answers.find(
          (a) => a.criterionId === custom.id && a.apartmentId === first.id,
        )?.value;
      })
      .toBe("Open view of the park");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(facts).toContainText("Open view of the park");
    await expect(facts).toContainText("307");
    await page.reload();
    await expect(facts.locator("dt")).toHaveCount(3);
    await expect(facts).toContainText("Open view of the park");
    await page.goto(url(collections[0], second));
    await expect(facts.locator("dt")).toHaveCount(3);
    await expect(facts).toContainText("501");
    await expect(facts).not.toContainText("Open view of the park");
    const otherEndpoint = `/api/collections/${collections[1].id}`;
    const otherApartment = await create("apartment.put", otherEndpoint, {
      name: "Other home",
    });
    await page.goto(url(collections[1], otherApartment));
    await expect(facts.locator("dt")).toHaveCount(6);
    await page.goto(url(collections[0], first));
    await mkdir(".impeccable/review", { recursive: true });
    for (const [width, locale, theme] of [
      [320, "vi", "light"],
      [390, "ja", "dark"],
      [1440, "en", "light"],
      [1920, "vi", "light"],
    ]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.request.post("/api/profile", { data: { locale } });
      await page.evaluate(
        ({ locale, theme }) => {
          localStorage.setItem("house-language", locale);
          localStorage.setItem("house-theme", theme);
        },
        { locale, theme },
      );
      await page.reload();
      await expect(facts.locator("dt")).toHaveCount(3);
      await expect(facts).toContainText("Open view of the park");
      await page
        .locator(".overview-summary")
        .evaluate((node) => node.scrollIntoView({ block: "center" }));
      await page.locator(".overview-summary").screenshot({
        path: `.impeccable/review/overview-${testInfo.project.name}-${width}.png`,
      });
      await page
        .getByRole("button", {
          name: t(locale, "chooseOverviewFields"),
          exact: true,
        })
        .click();
      await expect(
        dialog.getByRole("button", { name: t(locale, "save"), exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(
        await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await dialog.screenshot({
        path: `.impeccable/review/overview-editor-${testInfo.project.name}-${width}.png`,
      });
      await dialog
        .getByRole("button", { name: t(locale, "cancel"), exact: true })
        .click();
    }
    const saved = await (await page.request.get(endpoint)).json();
    expect(saved.collection.settings.overviewFields).toEqual([
      `criterion:${custom.id}`,
      "room",
      "handoverDate",
    ]);
    expect(saved.apartments.find((a) => a.id === first.id).handoverDate).toBe(
      "2026-11-01",
    );
  } finally {
    await page.request.post("/api/profile", { data: { locale: "en" } });
    process.env.LOCAL_AUTH = "true";
    const { pool } = await import("../../lib/db.mjs");
    for (const collection of collections)
      await pool().query("DELETE FROM collections WHERE id=$1", [
        collection.id,
      ]);
  }
});
