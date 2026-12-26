import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("a collection is deleted only after its exact name is typed", async ({
  page,
  context,
}) => {
  await context.addCookies([
    { name: "house-persona", value: "owner", url: "http://127.0.0.1:3001" },
  ]);
  const name = `Delete me ${randomUUID()}`;
  const created = await page.request.post("/api/collections", {
    data: { name },
  });
  expect(created.ok()).toBeTruthy();
  const { id } = await created.json();
  const names = async () =>
    (await (await page.request.get("/api/session")).json()).collections.map(
      (c) => c.name,
    );
  await page.goto(`/?collection=${id}&page=preferences`);
  await page
    .getByRole("button", { name: "Delete collection", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Delete collection" });
  const confirm = dialog.getByRole("button", {
    name: "Delete collection",
    exact: true,
  });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("textbox").fill("Delete me");
  await expect(confirm).toBeDisabled();
  expect(await names()).toContain(name);
  await dialog.getByRole("textbox").fill(name);
  await confirm.click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(names).not.toContain(name);
});
