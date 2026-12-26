import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.use({ serviceWorkers: "block" });

/** Two apartments in a private collection, with the first save held open. */
async function setup(page, context) {
  await context.addCookies([
    { name: "house-persona", value: "owner", url: "http://127.0.0.1:3001" },
  ]);
  const created = await page.request.post("/api/collections", {
    data: { name: `Sync queue ${randomUUID()}` },
  });
  expect(created.ok()).toBeTruthy();
  const { id } = await created.json();
  const endpoint = `/api/collections/${id}`;
  for (const name of ["First home", "Second home"]) {
    const result = await page.request.post(`${endpoint}/mutations`, {
      data: {
        id: randomUUID(),
        type: "apartment.put",
        targetId: randomUUID(),
        expectedRevision: 0,
        payload: { name, status: "considering" },
      },
    });
    expect(result.ok()).toBeTruthy();
  }
  await page.goto(`/?collection=${id}&page=apartments`);
  await expect(page.locator(".property-row")).toHaveCount(2);
  await expect(page.locator(".save-status")).toHaveText("Saved");
  let release;
  const held = new Promise((resolve) => (release = resolve));
  let started;
  const firstSave = new Promise((resolve) => (started = resolve));
  await page.route("**/mutations", async (route) => {
    started();
    await held;
    await route.continue();
  });
  const choose = async (name, status) => {
    await page
      .locator(".property-row")
      .filter({ hasText: name })
      .getByRole("combobox", { name: "Status", exact: true })
      .click();
    await page.getByRole("option", { name: status, exact: true }).click();
  };
  const serverStatus = async (name) =>
    (await (await page.request.get(endpoint)).json()).apartments.find(
      (a) => a.name === name,
    ).status;
  return { choose, firstSave, release, serverStatus };
}

test("an edit made while its queued save waits is not replaced by the older value", async ({
  page,
  context,
}) => {
  const { choose, firstSave, release, serverStatus } = await setup(
    page,
    context,
  );
  await context.setOffline(true);
  await choose("First home", "Shortlisted");
  await choose("Second home", "Disqualified");
  await context.setOffline(false);
  await firstSave;
  await choose("Second home", "Shortlisted");
  release();
  await expect(page.locator(".save-status")).toHaveText("Saved");
  await expect.poll(() => serverStatus("Second home")).toBe("shortlisted");
  await page.reload();
  await expect(
    page
      .locator(".property-row")
      .filter({ hasText: "Second home" })
      .getByRole("combobox", { name: "Status", exact: true }),
  ).toHaveText("Shortlisted");
});

test("an edit queued during another save is sent as soon as that save ends", async ({
  page,
  context,
}) => {
  const { choose, firstSave, release, serverStatus } = await setup(
    page,
    context,
  );
  await choose("First home", "Shortlisted");
  await firstSave;
  await choose("Second home", "Shortlisted");
  // Let the second save ask for a sync while the first is still open.
  await page.waitForTimeout(1500);
  release();
  // Well under the 20-second background refresh, which would hide the delay.
  await expect
    .poll(() => serverStatus("Second home"), { timeout: 5000 })
    .toBe("shortlisted");
  await expect(page.locator(".save-status")).toHaveText("Saved");
});
