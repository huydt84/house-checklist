import test from "node:test";
import assert from "node:assert/strict";
import { apartmentCosts } from "../../lib/calculations.mjs";
import listings from "../fixtures/initial-fee-listings.json" with { type: "json" };

function snapshot(values = {}, settings = {}, records = []) {
  return {
    collection: { settings: {} },
    apartments: [{ id: "apt", initialFeeSettings: settings }],
    criteria: Object.keys(values).map((key) => ({ id: key, key })),
    answers: Object.entries(values).map(([key, value]) => ({
      apartmentId: "apt",
      criterionId: key,
      state: "answered",
      value,
    })),
    records: records.map((record) => ({
      apartmentId: "apt",
      kind: "cost",
      ...record,
    })),
  };
}
const sample = {
  H01: 115000,
  H02: 10000,
  H03: 115000,
  H04: 115000,
  H05: 63250,
  H07: 62500,
  H10: 22000,
  H12: 20000,
  F05: 0,
  F06: 0,
  G06: 0,
};
for (const listing of listings.cases) {
  test(`listing terms and editable brokerage reproduce ${listing.name}`, () => {
    const s = snapshot(listing.values, { included: listing.included });
    for (const key of listing.estimatedSources || [])
      s.answers.find((answer) => answer.criterionId === key).source =
        "estimate";
    assert.equal(apartmentCosts(s, "apt").upfront, listing.soraiTotal);
    if (listing.withoutCleaning != null) {
      s.apartments[0].initialFeeSettings.included = { H13: false };
      assert.equal(apartmentCosts(s, "apt").upfront, listing.withoutCleaning);
      s.apartments[0].initialFeeSettings.included = listing.included;
    }
    s.answers.find((answer) => answer.criterionId === "H05").value = null;
    assert.equal(
      apartmentCosts(s, "apt").upfront,
      listing.withDefaultBrokerage,
    );
  });
}
test("initial cash includes all seven listing fees without a rent-start date", () => {
  const s = snapshot(sample);
  s.apartments[0].rentStart = "2026-11-01";
  assert.equal(apartmentCosts(s, "apt").upfront, 522750);
  delete s.apartments[0].rentStart;
  const result = apartmentCosts(s, "apt");
  assert.equal(result.upfront, 522750);
  assert.equal(result.deposits, 115000);
  assert.equal(result.monthly, 125000);
  assert.equal(result.expense, null);
});

test("missing fees use editable estimates without writing answers; entered zero and exemptions win", () => {
  const s = snapshot({ ...sample, H05: null, H07: null, H12: null });
  const original = structuredClone(s);
  let fees = apartmentCosts(s, "apt").initialFees;
  assert.equal(fees.knownSubtotal, 377000);
  assert.equal(fees.estimatedSubtotal, 209000);
  assert.equal(fees.total, 586000);
  assert.equal(fees.hasEstimates, true);
  assert.equal(fees.complete, false);
  assert.deepEqual(s, original);
  s.apartments[0].initialFeeSettings = {
    brokeragePercent: 55,
    guarantorPercent: 100,
    insuranceAmount: 15000,
  };
  assert.equal(apartmentCosts(s, "apt").upfront, 580250);
  for (const [key, state, value] of [
    ["H05", "answered", 0],
    ["H07", "not_applicable", null],
    ["H12", "answered", 18000],
  ])
    Object.assign(
      s.answers.find((answer) => answer.criterionId === key),
      { state, value },
    );
  fees = apartmentCosts(s, "apt").initialFees;
  assert.equal(fees.total, 395000);
  assert.equal(fees.estimatedSubtotal, 0);
  assert.equal(fees.complete, true);
});

test("the estimate switch excludes entered estimates and dependent formulas while preserving missing amounts", () => {
  const s = snapshot(
    { ...sample, H05: null, H07: null, H12: null },
    { includeEstimates: false },
  );
  s.answers.find((answer) => answer.criterionId === "H01").source = "estimate";
  const fees = apartmentCosts(s, "apt").initialFees;
  assert.equal(fees.total, 262000);
  assert.equal(fees.knownSubtotal, 262000);
  assert.equal(fees.estimatedSubtotal, 324000);
  assert.equal(fees.partial, true);
  assert.deepEqual(fees.estimatedExcluded, ["H01", "H05", "H07", "H12"]);
  const empty = apartmentCosts(
    snapshot({}, { includeEstimates: false }),
    "apt",
  );
  assert.equal(empty.upfront, null);
  assert.equal(empty.initialFees.knownSubtotal, null);
  assert.ok(empty.missing.includes("H01"));
  assert.ok(empty.missing.includes("H05"));
  assert.equal(
    empty.initialFees.lines.find((line) => line.id === "H05").amount,
    null,
  );
});

test("custom charges count one installment only when opted in; linked charges replace the original fee", () => {
  const s = snapshot(sample, {}, [
    {
      id: "linked",
      name: "Broker",
      amountSource: "H05",
      formula: { type: "rent_multiple", factor: 1 },
      includeInInitialFee: true,
      phase: "upfront",
      frequencyUnit: "monthly",
    },
    {
      id: "extra",
      name: "Furniture",
      amount: 10000,
      includeInInitialFee: true,
      phase: "upfront",
      frequencyUnit: "annual",
    },
    { id: "ref", name: "Reference", amount: 999999, phase: "upfront" },
    {
      id: "paid",
      name: "Payment",
      kind: "payment",
      amount: 999999,
      includeInInitialFee: true,
      phase: "upfront",
    },
    {
      id: "adjust",
      name: "Discount",
      kind: "adjustment",
      amount: 999999,
      includeInInitialFee: true,
      phase: "upfront",
    },
    {
      id: "company",
      name: "Company",
      amount: 999999,
      includeInInitialFee: true,
      phase: "upfront",
      payer: "employer",
    },
    {
      id: "later",
      name: "Move out",
      amount: 999999,
      includeInInitialFee: true,
      phase: "move_out",
    },
  ]);
  assert.equal(apartmentCosts(s, "apt").upfront, 584500);
  s.records[0].archived = true;
  assert.equal(apartmentCosts(s, "apt").upfront, 532750);
  s.records[0].archived = false;
  assert.equal(apartmentCosts(s, "apt").upfront, 584500);
  s.records[0].payer = "employer";
  assert.equal(apartmentCosts(s, "apt").upfront, 469500);
  s.apartments[0].initialFeeSettings.included = { H03: false };
  assert.equal(apartmentCosts(s, "apt").upfront, 354500);
  assert.equal(apartmentCosts(s, "apt").deposits, 0);
});

test("prepaid overrides replace both housing charges, retain monthly housing, and can be zero or estimated", () => {
  const s = snapshot(sample, { prepaidHousingAmount: 200000 });
  s.apartments[0].expense24 = 3330000;
  assert.equal(apartmentCosts(s, "apt").upfront, 597750);
  assert.equal(apartmentCosts(s, "apt").monthly, 125000);
  assert.equal(apartmentCosts(s, "apt").expense, 3330000);
  s.apartments[0].initialFeeSettings.prepaidHousingAmount = 0;
  assert.equal(apartmentCosts(s, "apt").upfront, 397750);
  Object.assign(s.apartments[0].initialFeeSettings, {
    prepaidHousingAmount: 200000,
    prepaidIsEstimate: true,
    includeEstimates: false,
  });
  assert.equal(apartmentCosts(s, "apt").upfront, 397750);
  assert.equal(apartmentCosts(s, "apt").initialFees.partial, true);
  s.apartments[0].initialFeeSettings.prepaidHousingAmount = null;
  assert.equal(apartmentCosts(s, "apt").upfront, 522750);
});

test("mixed-purpose fees require opt-in and unresolved tax or duplicates keep a reviewed total partial", () => {
  const s = snapshot({ ...sample, H09: 5000, H11: 12000, H13: 33000 }, {}, [
    {
      id: "tax",
      name: "Unknown tax",
      amount: 10000,
      taxTreatment: "unknown",
      includeInInitialFee: true,
      phase: "upfront",
    },
    {
      id: "duplicate",
      name: "Duplicate",
      amount: 10000,
      duplicateGroup: "cleaning",
      includeInInitialFee: true,
      phase: "upfront",
    },
  ]);
  s.apartments[0].costsReviewed = true;
  assert.equal(apartmentCosts(s, "apt").upfront, 522750);
  assert.equal(apartmentCosts(s, "apt").complete, false);
  assert.deepEqual(apartmentCosts(s, "apt").missing, ["tax", "duplicate"]);
  s.apartments[0].initialFeeSettings.included = {
    H09: true,
    H11: true,
    H13: true,
  };
  assert.equal(apartmentCosts(s, "apt").upfront, 572750);
});

test("each custom formula is rounded before summing and estimated bases propagate to custom costs", () => {
  const s = snapshot(sample, {}, [
    {
      id: "one",
      name: "One",
      includeInInitialFee: true,
      phase: "upfront",
      formula: {
        type: "percentage",
        percent: 0.0012,
        bases: ["rent", "management"],
      },
    },
    {
      id: "two",
      name: "Two",
      includeInInitialFee: true,
      phase: "upfront",
      formula: { type: "rent_multiple", factor: 0.00001 },
      taxTreatment: "exclusive",
      taxRate: 50,
    },
    {
      id: "deposit",
      name: "Extra deposit",
      includeInInitialFee: true,
      phase: "upfront",
      treatment: "deposit",
      amount: 10000,
    },
  ]);
  assert.equal(apartmentCosts(s, "apt").upfront, 532754);
  assert.equal(apartmentCosts(s, "apt").deposits, 125000);
  s.answers.find((answer) => answer.criterionId === "H02").source = "estimate";
  s.apartments[0].initialFeeSettings.includeEstimates = false;
  assert.equal(apartmentCosts(s, "apt").upfront, 522752);
  assert.equal(
    apartmentCosts(s, "apt").initialFees.lines.find((line) => line.id === "one")
      .status,
    "estimated",
  );
});

test("a guarantor plan respects its minimum and retains recurring installment terms", () => {
  const s = snapshot({ ...sample, H01: 20000, H02: 0, H07: null }, {}, [
    {
      id: "guarantor",
      name: "Guarantor plan",
      amountSource: "H07",
      includeInInitialFee: true,
      phase: "upfront",
      formula: {
        type: "percentage",
        percent: 50,
        bases: ["rent", "management"],
        minimumAmount: 20000,
      },
    },
    {
      id: "insurance",
      name: "Monthly insurance",
      amountSource: "H12",
      amount: 900,
      includeInInitialFee: true,
      phase: "upfront",
      frequencyUnit: "monthly",
    },
  ]);
  s.answers.find((answer) => answer.criterionId === "H12").value = 900;
  const result = apartmentCosts(s, "apt");
  assert.equal(
    result.initialFees.lines.find((line) => line.id === "H07").amount,
    20000,
  );
  assert.equal(
    result.initialFees.lines.find((line) => line.id === "H12").amount,
    900,
  );
  assert.equal(
    result.initialFees.lines.find((line) => line.id === "H12").basis
      .frequencyUnit,
    "monthly",
  );
  assert.equal(result.upfront, 356150);
});
