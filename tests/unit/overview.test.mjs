import test from "node:test";
import assert from "node:assert/strict";
import { overviewFields, overviewOptions } from "../../lib/overview.mjs";

const fixture = {
  collection: { settings: {} },
  sections: [
    { id: "s", enabled: true, key: "A" },
    { id: "off", enabled: false },
  ],
  criteria: [
    {
      id: "custom",
      sectionId: "s",
      scope: "apartment",
      type: "text",
      order: 1,
    },
    { id: "archived", sectionId: "s", scope: "apartment", archived: true },
    { id: "disabled", sectionId: "off", scope: "apartment" },
    { id: "journey", sectionId: "s", scope: "journey" },
  ],
};
test("existing collections keep the six overview defaults until configured", () => {
  assert.deepEqual(
    overviewFields(fixture).map((f) => f.id),
    ["room", "viewingAt", "rentStart", "agentName", "agentEmail", "agentPhone"],
  );
});
test("overview resolves ordered custom selections, hides inactive definitions, and respects an empty selection", () => {
  const configured = (overviewFields) => ({
    ...fixture,
    collection: { settings: { overviewFields } },
  });
  assert.deepEqual(
    overviewFields(
      configured([
        "criterion:custom",
        "address",
        "criterion:archived",
        "criterion:disabled",
      ]),
    ).map((f) => f.id),
    ["criterion:custom", "address"],
  );
  assert.deepEqual(overviewFields(configured([])), []);
  assert.deepEqual(
    overviewOptions(fixture)
      .filter((f) => f.kind === "criterion")
      .map((f) => f.criterion.id),
    ["custom"],
  );
});
