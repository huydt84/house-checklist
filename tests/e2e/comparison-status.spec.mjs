import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { readSheet } from "read-excel-file/node";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

test.use({ serviceWorkers: "block" });

test("comparison status filters properties and exports while preserving selection and history", async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  await page
    .context()
    .addCookies([
      { name: "house-persona", value: "owner", url: "http://127.0.0.1:3001" },
    ]);
  await page.request.post("/api/profile", { data: { locale: "en" } });
  const response = await page.request.post("/api/collections", {
    data: { name: `Comparison status ${randomUUID()}` },
  });
  expect(response.ok()).toBeTruthy();
  const collection = await response.json();
  const endpoint = `/api/collections/${collection.id}`;
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    const properties = [];
    for (const [name, status, archived] of [
      ["Considering first", "considering", false],
      ["Considering second", "considering", false],
      ["Shortlisted first", "shortlisted", false],
      ["Shortlisted second", "shortlisted", false],
      ["Disqualified property", "disqualified", false],
      ["Archived shortlist", "shortlisted", true],
    ]) {
      const result = await page.request.post(`${endpoint}/mutations`, {
        data: {
          id: randomUUID(),
          type: "apartment.put",
          targetId: randomUUID(),
          expectedRevision: 0,
          payload: { name, status, archived },
        },
      });
      expect(result.ok()).toBeTruthy();
      properties.push((await result.json()).record);
    }
    const selected = properties
      .slice(0, 4)
      .map((a) => a.id)
      .join(",");
    const params = new URLSearchParams({
      collection: collection.id,
      page: "compare",
      selected,
      pair: properties
        .slice(0, 2)
        .map((a) => a.id)
        .join(","),
    });
    const picker = page.locator(".compare-picker");
    const status = page.getByRole("combobox", { name: "Status", exact: true });
    const chooseStatus = async (label) => {
      await status.click();
      await page.getByRole("option", { name: label, exact: true }).click();
    };
    for (const width of [320, 390, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/?${params}`);
      await expect(picker.getByRole("checkbox")).toHaveCount(5);
      await chooseStatus("Shortlisted");
      await expect(picker.getByRole("checkbox")).toHaveCount(2);
      await expect(picker.locator("input:checked")).toHaveCount(2);
      const comparison = page.locator(
        width < 700 ? ".mobile-compare" : ".desktop-compare",
      );
      await expect(comparison).toBeVisible();
      for (const property of properties.slice(2, 4))
        await expect(
          comparison.getByRole("link", { name: property.name, exact: true }),
        ).toBeVisible();
      await expect(comparison).not.toContainText("Considering");
      await expect(picker).not.toContainText("Archived shortlist");
      expect(new URL(page.url()).searchParams.get("selected")).toBe(selected);
      if (width < 700) {
        const pairs = comparison.getByRole("combobox");
        expect(await pairs.nth(0).textContent()).toContain("Shortlisted first");
        expect(await pairs.nth(1).textContent()).toContain(
          "Shortlisted second",
        );
      }
      const bounds = await status.boundingBox();
      expect(bounds.height).toBeGreaterThanOrEqual(44);
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: testInfo.outputPath(`comparison-status-${width}.png`),
      });
      await page.reload();
      await expect(status).toContainText("Shortlisted");
      await chooseStatus("Considering");
      await expect(picker.getByRole("checkbox")).toHaveCount(2);
      await expect(comparison).not.toContainText("Shortlisted");
      await page.goBack();
      await expect(status).toContainText("Shortlisted");
      await expect(
        comparison.getByRole("link", {
          name: "Shortlisted first",
          exact: true,
        }),
      ).toBeVisible();
    }
    for (const format of ["Excel", "PDF"]) {
      const waiting = page.waitForEvent("download");
      await page
        .getByRole("button", { name: `Export ${format}`, exact: true })
        .click();
      const download = await waiting;
      const path = testInfo.outputPath(
        `status-filtered.${format === "Excel" ? "xlsx" : "pdf"}`,
      );
      await download.saveAs(path);
      let text;
      if (format === "Excel") {
        const rows = await readSheet(path);
        expect(
          rows.find(([label]) => label === "Shared checklist").slice(1),
        ).toEqual(["Shortlisted first", "Shortlisted second"]);
        text = JSON.stringify(rows);
      } else {
        const loading = getDocument({
          data: new Uint8Array(await readFile(path)),
          useSystemFonts: false,
        });
        const doc = await loading.promise;
        const pages = [];
        for (let n = 1; n <= doc.numPages; n++) {
          const content = await (await doc.getPage(n)).getTextContent();
          pages.push(content.items.map((i) => i.str || "").join(" "));
        }
        text = pages.join("\n");
        await loading.destroy();
      }
      expect(text).toContain("Shortlisted first");
      expect(text).toContain("Shortlisted second");
      expect(text).not.toContain("Considering first");
      expect(text).not.toContain("Considering second");
      expect(text).not.toContain("Archived shortlist");
    }
    await chooseStatus("Disqualified");
    await expect(picker.getByRole("checkbox")).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "Export PDF", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Export Excel", exact: true }),
    ).toBeDisabled();
    await expect(page.locator(".desktop-compare, .mobile-compare")).toHaveCount(
      0,
    );
    await expect(picker.getByRole("checkbox")).toBeDisabled();
    await page
      .getByRole("button", { name: "All statuses", exact: true })
      .click();
    await expect(picker.locator("input:checked")).toHaveCount(4);
    await picker
      .getByRole("checkbox", { name: "Considering first", exact: true })
      .uncheck();
    await chooseStatus("Disqualified");
    await picker
      .getByRole("checkbox", { name: "Disqualified property", exact: true })
      .check();
    await expect(picker.locator("input:checked")).toHaveCount(1);
    await expect(page.locator(".empty")).toContainText(
      "Select at least two apartments with this status",
    );
    await page
      .getByRole("button", { name: "All statuses", exact: true })
      .click();
    await expect(picker.locator("input:checked")).toHaveCount(4);
    expect(errors).toEqual([]);
  } finally {
    process.env.LOCAL_AUTH = "true";
    const { pool } = await import("../../lib/db.mjs");
    await pool().query("DELETE FROM collections WHERE id=$1", [collection.id]);
  }
});
