import messages from "../../data/messages.json" with { type: "json" };

/** Pick an item from an apartment's "More actions" menu. */
export async function moreAction(scope, item, locale = "en") {
  const page = scope.page?.() ?? scope;
  await scope
    .getByRole("button", { name: messages.moreActions[locale], exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: messages[item][locale], exact: true })
    .click();
}
