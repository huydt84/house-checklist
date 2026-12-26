import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool, closeDb } from "../../lib/db.mjs";
import {
  createCollection,
  upsertUser,
  mutate,
  snapshot,
} from "../../lib/repository.mjs";

let owner, editor, viewer, first, second;
const command = (collection, fields, extra = {}) => ({
  id: randomUUID(),
  type: "collection.put",
  targetId: collection.id,
  expectedRevision: collection.revision,
  payload: { settings: { overviewFields: fields } },
  ...extra,
});
before(async () => {
  [owner, editor, viewer] = await Promise.all(
    ["owner", "editor", "viewer"].map((role) =>
      upsertUser({
        sub: `test:${randomUUID()}`,
        email: `${randomUUID()}@example.test`,
        name: role,
      }),
    ),
  );
  first = await createCollection(owner, "Overview first");
  second = await createCollection(owner, "Overview second");
  await pool().query(
    "INSERT INTO memberships(collection_id,user_id,role) VALUES($1,$2,'editor'),($1,$3,'viewer')",
    [first.id, editor.id, viewer.id],
  );
});
after(async () => {
  await pool().query("DELETE FROM collections WHERE id=ANY($1::uuid[])", [
    [first.id, second.id],
  ]);
  await pool().query("DELETE FROM users WHERE id=ANY($1::uuid[])", [
    [owner.id, editor.id, viewer.id],
  ]);
  await closeDb();
});
test("overview settings persist independently, allow editors, reject viewers and stale writes, and preserve hidden answers", async () => {
  const initial = await snapshot(first.id, owner);
  const criterion = initial.criteria.find((c) => c.key === "A02");
  const apt = (
    await mutate(first.id, owner, {
      id: randomUUID(),
      type: "apartment.put",
      targetId: randomUUID(),
      expectedRevision: 0,
      payload: { name: "Overview apartment", room: "307" },
    })
  ).record;
  await mutate(first.id, owner, {
    id: randomUUID(),
    type: "answer.put",
    checklistRevision: initial.collection.checklistRevision,
    apartmentId: apt.id,
    criterionId: criterion.id,
    targetId: randomUUID(),
    expectedRevision: 0,
    payload: {
      state: "answered",
      value: 42,
    },
  });
  const before = await snapshot(first.id, owner);
  const selected = [`criterion:${criterion.id}`, "room", "handoverDate"];
  await mutate(first.id, editor, command(before.collection, selected));
  let saved = await snapshot(first.id, owner);
  assert.deepEqual(saved.collection.settings.overviewFields, selected);
  assert.deepEqual(saved.apartments, before.apartments);
  assert.deepEqual(saved.answers, before.answers);
  assert.equal(
    (await snapshot(second.id, owner)).collection.settings.overviewFields,
    undefined,
  );
  await assert.rejects(
    mutate(first.id, viewer, command(saved.collection, [])),
    { code: "FORBIDDEN" },
  );
  await assert.rejects(
    mutate(first.id, owner, command(before.collection, [])),
    { code: "CONFLICT" },
  );
  await mutate(first.id, owner, command(saved.collection, []));
  saved = await snapshot(first.id, owner);
  assert.deepEqual(saved.collection.settings.overviewFields, []);
  assert.deepEqual(saved.answers, before.answers);
  assert.equal(saved.apartments[0].room, "307");
});
test("server rejects oversized, duplicate, foreign, inactive and journey overview fields without changing settings", async () => {
  const local = await snapshot(first.id, owner);
  const foreign = (await snapshot(second.id, owner)).criteria[0];
  const journey = local.criteria.find((c) => c.scope === "journey");
  const archived = local.criteria.find((c) => c.key === "A03");
  await mutate(
    first.id,
    owner,
    command(local.collection, [`criterion:${archived.id}`]),
  );
  await mutate(first.id, owner, {
    id: randomUUID(),
    type: "criterion.put",
    checklistRevision: local.collection.checklistRevision,
    targetId: archived.id,
    expectedRevision: archived.revision,
    payload: { archived: true },
  });
  const baseline = await snapshot(first.id, owner);
  for (const fields of [
    null,
    "room",
    {},
    ["room", "room"],
    ["unknown"],
    [12],
    [
      "room",
      "viewingAt",
      "rentStart",
      "agentName",
      "agentEmail",
      "agentPhone",
      "address",
    ],
    [`criterion:${foreign.id}`],
    [`criterion:${journey.id}`],
    ["room", `criterion:${archived.id}`],
  ]) {
    await assert.rejects(
      mutate(first.id, owner, command(baseline.collection, fields)),
      { code: "INVALID_OVERVIEW_FIELDS" },
    );
  }
  assert.deepEqual(
    (await snapshot(first.id, owner)).collection,
    baseline.collection,
  );
  await mutate(
    first.id,
    owner,
    command(baseline.collection, baseline.collection.settings.overviewFields, {
      payload: {
        settings: { ...baseline.collection.settings, budget: 120000 },
      },
    }),
  );
  const saved = (await snapshot(first.id, owner)).collection;
  assert.equal(saved.settings.budget, 120000);
  assert.deepEqual(saved.settings.overviewFields, [`criterion:${archived.id}`]);
});
