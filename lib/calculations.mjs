import Decimal from "decimal.js";
import { DateTime } from "luxon";
import { fieldValue, fieldAnswer } from "./domain.mjs";
const D = (x) => new Decimal(x ?? 0);
const date = (x) =>
  x ? DateTime.fromISO(x, { zone: "Asia/Tokyo" }).startOf("day") : null;
const valid = (x) =>
  x !== null && x !== undefined && x !== "" && Number.isFinite(Number(x));
const yen = (x) => Number(D(x).toDecimalPlaces(0, Decimal.ROUND_HALF_UP));
export function resolveAmount(item, bases = {}) {
  let amount;
  if (item.formula?.type === "rent_multiple") {
    if (!valid(bases.rent) || !valid(item.formula.factor)) return null;
    amount = D(bases.rent).mul(item.formula.factor);
  } else if (item.formula?.type === "percentage") {
    if (
      !item.formula.bases?.length ||
      !valid(item.formula.percent) ||
      item.formula.bases.some((key) => !valid(bases[key]))
    )
      return null;
    amount = item.formula.bases
      .reduce((sum, key) => sum.add(bases[key]), D(0))
      .mul(item.formula.percent)
      .div(100);
  } else {
    if (item.formula?.type && item.formula.type !== "fixed") return null;
    if (!valid(item.amount)) return null;
    amount = D(item.amount);
  }
  if (
    ["rent_multiple", "percentage"].includes(item.formula?.type) &&
    valid(item.formula.minimumAmount)
  )
    amount = Decimal.max(amount, D(item.formula.minimumAmount));
  if (item.taxTreatment === "exclusive") {
    if (!valid(item.taxRate)) return null;
    amount = amount.mul(D(1).add(D(item.taxRate).div(100)));
  }
  return amount;
}
export function calculateCosts({
  items = [],
  adjustments = [],
  benefits = [],
  payments = [],
  startDate,
  months = 24,
  handoverDate,
  moveOutDate,
  reviewed = false,
  bases = {},
}) {
  const start = date(startDate),
    end = start?.isValid ? start.plus({ months }) : null;
  const result = {
    expense: null,
    net: null,
    upfront: null,
    monthly: 0,
    deposits: 0,
    holds: 0,
    confirmedBenefits: 0,
    missing: [],
    disputed: [],
    dueAfter: [],
    assumptions: [],
    lines: [],
    complete: false,
  };
  if (!start?.isValid) {
    result.missing.push("startDate");
    let knownMonthly = D(0);
    for (const item of items.filter(
      (i) =>
        !i.archived &&
        i.state !== "not_applicable" &&
        i.frequencyUnit === "monthly",
    )) {
      const amount = resolveAmount(item, bases);
      if (item.duplicateGroup && !item.duplicateResolved)
        result.disputed.push(item);
      else if (amount === null) result.missing.push(item.id);
      else if (!item.treatment || item.treatment === "expense")
        knownMonthly = knownMonthly.add(amount);
    }
    result.monthly = yen(knownMonthly);
    return result;
  }
  if (!reviewed) result.missing.push("unreviewedCharges");
  let expense = D(0),
    monthly = D(0),
    upfront = D(0),
    deposits = D(0),
    holds = D(0),
    confirmedBenefits = D(0);
  const handover = date(handoverDate) || start;
  const active = items.filter(
    (i) => !i.archived && i.state !== "not_applicable",
  );
  for (const item of active) {
    if (item.duplicateGroup && !item.duplicateResolved) {
      result.disputed.push(item);
      continue;
    }
    const amount = resolveAmount(item, bases);
    if (amount === null) {
      result.missing.push(item.id);
      continue;
    }
    const anchor = date(item.startDate) || start;
    if (!anchor?.isValid) {
      result.missing.push(item.id);
      continue;
    }
    if (item.taxTreatment === "unknown") result.missing.push(`${item.id}:tax`);
    let dates = [];
    if (item.phase === "move_out") {
      if (!moveOutDate) {
        result.assumptions.push(`${item.id}:moveOutNotAssumed`);
        continue;
      }
      dates = [date(moveOutDate)];
    } else if (
      item.frequencyUnit === "monthly" ||
      item.frequencyUnit === "annual"
    ) {
      const step = item.frequencyUnit === "annual" ? 12 : 1;
      for (let n = 0; n < 1200; n++) {
        const at = anchor.plus({ months: n * step });
        if (at > end) break;
        dates.push(at);
      }
    } else if (item.frequencyUnit === "renewal")
      dates = [
        date(item.dueDate) || anchor.plus({ months: item.renewalMonths || 24 }),
      ];
    else dates = [date(item.dueDate) || anchor];
    if (item.endDate) dates = dates.filter((at) => at < date(item.endDate));
    const events = dates.filter(
      (at) =>
        (at >= start ||
          (item.phase === "upfront" &&
            !["monthly", "annual"].includes(item.frequencyUnit))) &&
        (at < end || (item.phase === "move_out" && +at === +end)),
    );
    for (const at of dates.filter(
      (at) => +at === +end && item.phase !== "move_out",
    ))
      result.dueAfter.push({
        id: item.id,
        name: item.name,
        amount: yen(amount),
        date: at.toISODate(),
      });
    let line = D(0);
    for (const at of events) {
      let due = amount;
      for (const adj of adjustments.filter(
        (a) =>
          !a.archived &&
          a.confirmed &&
          (a.costId === item.id || a.costId === item.amountSource),
      )) {
        const from = date(adj.startDate) || start,
          to = date(adj.endDate) || end;
        if (at >= from && at < to) {
          const resolved = resolveAmount(adj, bases);
          if (!adj.full && resolved === null) {
            if (!result.missing.includes(adj.id)) result.missing.push(adj.id);
            continue;
          }
          const discount = adj.full ? due : resolved;
          due = Decimal.max(0, due.minus(discount));
        }
      }
      if (item.treatment === "deposit") {
        deposits = deposits.add(due);
      } else if (item.treatment === "hold") {
        holds = holds.add(due);
      } else line = line.add(due);
      const coveredPayments = payments.filter(
        (p) =>
          !p.archived &&
          (p.costId === item.id || p.costId === item.amountSource) &&
          p.coverageDate === at.toISODate() &&
          p.paymentType !== "refund",
      );
      // A payment settles the obligation; it never creates a second expense.
      if (coveredPayments.length) {
        const paid = coveredPayments
          .filter(
            (p) => (date(p.paidAt) || at) <= handover && p.payer !== "employer",
          )
          .reduce((sum, p) => sum.add(valid(p.amount) ? p.amount : 0), D(0));
        upfront = upfront.add(paid);
        const totalPaid = coveredPayments.reduce(
          (sum, p) => sum.add(valid(p.amount) ? p.amount : 0),
          D(0),
        );
        if (at <= handover && item.payer !== "employer")
          upfront = upfront.add(Decimal.max(0, due.minus(totalPaid)));
      } else if (
        (item.phase === "upfront" || at <= handover) &&
        item.payer !== "employer"
      )
        upfront = upfront.add(due);
    }
    expense = expense.add(line);
    if (
      item.frequencyUnit === "monthly" &&
      (!item.treatment || item.treatment === "expense")
    )
      monthly = monthly.add(amount);
    result.lines.push({
      id: item.id,
      name: item.name,
      amount: yen(line),
      occurrences: events.length,
      treatment: item.treatment || "expense",
    });
  }
  for (const refund of payments.filter(
    (p) => !p.archived && p.paymentType === "refund" && p.payer !== "employer",
  )) {
    if ((date(refund.paidAt) || end) <= handover && valid(refund.amount))
      upfront = upfront.minus(refund.amount);
  }
  for (const benefit of benefits.filter((b) => !b.archived)) {
    if (
      !benefit.confirmed ||
      benefit.compatible === false ||
      benefit.compatible == null
    ) {
      result.assumptions.push(`${benefit.id}:unconfirmedBenefit`);
      continue;
    }
    const amount = resolveAmount(benefit, bases);
    if (amount === null) {
      result.missing.push(benefit.id);
      continue;
    }
    const from = date(benefit.startDate) || start,
      to = date(benefit.endDate) || end;
    const monthsCount = Array.from({ length: months }, (_, n) =>
      start.plus({ months: n }),
    ).filter((at) => at >= from && at < to).length;
    const occurrences =
      benefit.frequencyUnit === "monthly"
        ? monthsCount
        : benefit.frequencyUnit === "annual"
          ? Array.from({ length: Math.ceil(months / 12) }, (_, n) =>
              start.plus({ years: n }),
            ).filter((at) => at >= from && at < to).length
          : from < end && to > start
            ? 1
            : 0;
    confirmedBenefits = confirmedBenefits.add(amount.mul(occurrences));
  }
  return {
    ...result,
    expense: yen(expense),
    net: yen(expense.minus(confirmedBenefits)),
    upfront: yen(upfront),
    monthly: yen(monthly),
    deposits: yen(deposits),
    holds: yen(holds),
    confirmedBenefits: yen(confirmedBenefits),
    complete: result.missing.length === 0 && result.disputed.length === 0,
    startDate: start.toISODate(),
    endDate: end.toISODate(),
  };
}
export const initialFeeDefinitions = [
  ["H01", "rent"],
  ["H02", "management"],
  ["H03", "deposit"],
  ["H04", "keyMoney"],
  ["H05", "initialBrokerage"],
  ["H07", "initialGuarantor"],
  ["H10", "lock"],
  ["H12", "initialInsurance"],
  ["F05", "internet"],
  ["F06", "internetSetup"],
  ["G06", "bicycleParking"],
  ["H09", "initialSurcharges", false],
  ["H11", "initialPackages", false],
  ["H13", "initialCleaning", false],
].map(([key, name, included = true]) => ({ key, name, included }));
export const initialFeeKeys = initialFeeDefinitions.map((item) => item.key);
export const initialFeeDefaults = {
  includeEstimates: true,
  brokeragePercent: 110,
  guarantorPercent: 50,
  insuranceAmount: 20000,
  prepaidHousingAmount: null,
  prepaidIsEstimate: false,
};
export function initialFeeSettings(apartment) {
  const saved = apartment.initialFeeSettings || {};
  return {
    ...initialFeeDefaults,
    ...Object.fromEntries(
      Object.entries(saved).filter(
        ([, value]) => value != null && value !== "",
      ),
    ),
    included: Object.fromEntries(
      Object.entries(saved.included || {}).sort(([left], [right]) =>
        left.localeCompare(right),
      ),
    ),
  };
}
function checklistAmount(snapshot, apartmentId, key) {
  const answer = fieldAnswer(snapshot, apartmentId, key.split(".")[0]);
  const amount =
    key === "G06.station"
      ? answer?.support?.station
      : answer?.state === "not_applicable"
        ? 0
        : fieldValue(snapshot, apartmentId, key);
  return {
    amount: valid(amount) ? Number(amount) : null,
    estimated:
      answer?.state !== "not_applicable" && answer?.source === "estimate",
    notApplicable: key !== "G06.station" && answer?.state === "not_applicable",
  };
}
export function calculateInitialFees(snapshot, apartmentId) {
  const apartment = snapshot.apartments.find((item) => item.id === apartmentId);
  if (!apartment) return null;
  const settings = initialFeeSettings(apartment);
  const source = (key) => checklistAmount(snapshot, apartmentId, key);
  const baseSources = { rent: source("H01"), management: source("H02") };
  const bases = Object.fromEntries(
    Object.entries(baseSources).map(([key, value]) => [key, value.amount]),
  );
  const formulaEstimated = (formula) =>
    (formula?.type === "rent_multiple"
      ? ["rent"]
      : formula?.type === "percentage"
        ? formula.bases || []
        : []
    ).some((key) => baseSources[key]?.estimated);
  const fallbacks = {
    H05: {
      type: "rent_multiple",
      factor: D(settings.brokeragePercent).div(100).toNumber(),
    },
    H07: {
      type: "percentage",
      percent: settings.guarantorPercent,
      bases: ["rent", "management"],
    },
    H12: { type: "fixed" },
  };
  const records = snapshot.records.filter(
    (item) =>
      item.apartmentId === apartmentId &&
      item.kind === "cost" &&
      !item.archived &&
      item.includeInInitialFee === true &&
      item.phase === "upfront",
  );
  const linked = new Map();
  for (const record of records.filter((item) => item.amountSource)) {
    const group = linked.get(record.amountSource) || [];
    linked.set(record.amountSource, [...group, record]);
  }
  const hasPrepaid = valid(settings.prepaidHousingAmount);
  const fromRecord = (record, definition) => {
    const from = record.amountSource ? source(record.amountSource) : null;
    const usesSource = from?.amount != null;
    const amount = resolveAmount(
      { ...record, amount: usesSource ? from.amount : record.amount },
      bases,
    );
    const formula = record.formula || { type: "fixed" };
    const estimated =
      record.amountIsEstimate === true ||
      formulaEstimated(formula) ||
      ((formula.type === "fixed" || !formula.type) &&
        usesSource &&
        from.estimated);
    return {
      id: definition?.key || record.id,
      key: definition?.key,
      recordId: record.id,
      name: record.name,
      custom: true,
      amount: amount == null ? null : yen(amount),
      status:
        amount == null
          ? "missing"
          : estimated
            ? "estimated"
            : formula.type !== "fixed"
              ? "derived"
              : "entered",
      basis: {
        ...formula,
        frequencyUnit: record.frequencyUnit,
        taxRate: record.taxTreatment === "exclusive" ? record.taxRate : null,
      },
      selected: definition ? (settings.included[definition.key] ?? true) : true,
      payer: record.payer,
      treatment:
        record.treatment || (definition?.key === "H03" ? "deposit" : "expense"),
      issue:
        record.duplicateGroup && !record.duplicateResolved
          ? "duplicate"
          : record.taxTreatment === "unknown"
            ? "taxUnknown"
            : null,
    };
  };
  const definitions = [...initialFeeDefinitions];
  if (
    source("G06.station").amount != null ||
    linked.has("G06.station") ||
    Object.hasOwn(settings.included, "G06.station")
  )
    definitions.push({
      key: "G06.station",
      name: "stationParking",
      included: true,
    });
  const lines = definitions.map((definition) => {
    const { key, name, included } = definition;
    const replacements = linked.get(key);
    if (replacements?.length) {
      const line = fromRecord(replacements[0], definition);
      if (replacements.length > 1) line.issue = "duplicate";
      return line;
    }
    const from = source(key);
    const fallback = from.amount == null ? fallbacks[key] : null;
    const resolved = fallback
      ? resolveAmount(
          { formula: fallback, amount: settings.insuranceAmount },
          bases,
        )
      : from.amount;
    const monthly = ["H01", "H02", "F05", "G06", "G06.station"].includes(key);
    return {
      id: key,
      key,
      name,
      amount: resolved == null ? null : yen(resolved),
      status:
        resolved == null
          ? "missing"
          : fallback || from.estimated
            ? "estimated"
            : monthly && !from.notApplicable
              ? "derived"
              : "entered",
      basis: from.notApplicable
        ? { type: "notApplicable" }
        : fallback || { type: monthly ? "oneMonth" : "fixed" },
      fallback: Boolean(fallback),
      selected: settings.included[key] ?? included,
      treatment: key === "H03" ? "deposit" : "expense",
    };
  });
  lines.push(
    ...records
      .filter(
        (record) =>
          !definitions.some(
            (definition) => definition.key === record.amountSource,
          ),
      )
      .map((record) => fromRecord(record)),
  );
  if (hasPrepaid)
    lines.unshift({
      id: "prepaidHousing",
      key: "prepaidHousing",
      name: "prepaidHousing",
      amount: yen(settings.prepaidHousingAmount),
      status: settings.prepaidIsEstimate ? "estimated" : "entered",
      basis: { type: "prepaid" },
      selected: settings.included.prepaidHousing ?? true,
      treatment: "expense",
    });
  for (const line of lines) {
    line.excludedReason =
      hasPrepaid && ["H01", "H02"].includes(line.key)
        ? "prepaidCovered"
        : !line.selected
          ? "notSelected"
          : line.payer === "employer"
            ? "employer"
            : line.status === "estimated" && !settings.includeEstimates
              ? "estimatesExcluded"
              : null;
    line.included = !line.excludedReason && line.amount != null && !line.issue;
  }
  const selected = lines.filter(
    (line) =>
      !line.excludedReason || line.excludedReason === "estimatesExcluded",
  );
  const unresolved = selected.filter(
    (line) => line.amount == null || line.issue,
  );
  const estimated = selected.filter(
    (line) => line.status === "estimated" && !line.issue,
  );
  const known = selected.filter(
    (line) => line.status !== "estimated" && line.amount != null && !line.issue,
  );
  const counted = lines.filter((line) => line.included);
  const sum = (rows) =>
    rows.reduce((total, line) => total.add(line.amount), D(0)).toNumber();
  const estimatedExcluded = estimated.filter((line) => !line.included);
  const partial = unresolved.length > 0 || estimatedExcluded.length > 0;
  const hasEstimates = counted.some((line) => line.status === "estimated");
  const treatmentTotal = (treatment) => {
    const rows = selected.filter((line) => line.treatment === treatment);
    return rows.some((line) => !line.included) ? null : sum(rows);
  };
  return {
    lines,
    knownSubtotal: known.length ? sum(known) : selected.length ? null : 0,
    estimatedSubtotal: sum(estimated),
    total: counted.length ? sum(counted) : selected.length ? null : 0,
    deposits: treatmentTotal("deposit"),
    holds: treatmentTotal("hold"),
    missing: unresolved.map((line) => line.id),
    estimatedExcluded: estimatedExcluded.map((line) => line.id),
    partial,
    hasEstimates,
    complete: !partial && !hasEstimates,
    statusKey: partial
      ? hasEstimates
        ? "initialPartialEstimate"
        : "initialPartial"
      : hasEstimates
        ? "initialEstimatedTotal"
        : "initialKnownTotal",
  };
}
export function apartmentCosts(snapshot, apartmentId) {
  const apartment = snapshot.apartments.find((a) => a.id === apartmentId);
  if (!apartment) return null;
  const initialFees = calculateInitialFees(snapshot, apartmentId);
  const housing = ["H01", "H02"].map(
    (key) => checklistAmount(snapshot, apartmentId, key).amount,
  );
  const expense = valid(apartment.expense24) ? yen(apartment.expense24) : null;
  return {
    initialFees,
    upfront: initialFees.total,
    monthly: housing.every(valid) ? yen(D(housing[0]).add(housing[1])) : null,
    expense,
    net: expense,
    deposits: initialFees.deposits,
    holds: initialFees.holds,
    complete: initialFees.complete,
    missing: initialFees.missing,
    disputed: [],
    assumptions: [],
    startDate: apartment.rentStart || snapshot.collection.settings.moveInDate,
  };
}
export function calculateTravel({ scenario, journey, startDate, months = 24 }) {
  const start = date(startDate),
    end = start?.isValid ? start.plus({ months }) : null;
  if (!start?.isValid || !valid(scenario.frequency))
    return { total: null, monthly: null, missing: ["frequencyOrDate"] };
  const missing = [];
  for (const k of ["outboundFare", "returnFare"])
    if (!valid(journey[k])) missing.push(k);
  if (journey.includeTaxi && !valid(journey.taxiFare)) missing.push("taxiFare");
  const occurrences =
    scenario.frequencyUnit === "month"
      ? D(scenario.frequency).mul(months)
      : D(end.diff(start, "days").days).div(7).mul(scenario.frequency);
  const gross = D(journey.outboundFare)
    .add(D(journey.returnFare))
    .add(D(journey.taxiFare))
    .add(D(journey.bookingSurcharge));
  const reimbursement = journey.reimbursementConfirmed
    ? Decimal.min(gross, D(journey.reimbursed))
    : D(0);
  return {
    total: yen(gross.mul(occurrences)),
    net: yen(gross.minus(reimbursement).mul(occurrences)),
    monthly: yen(gross.mul(occurrences).div(months)),
    occurrences: occurrences.toNumber(),
    missing,
    days: end.diff(start, "days").days,
  };
}
