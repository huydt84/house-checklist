import { activeCriteria } from "./domain.mjs";
import { ensure } from "./errors.mjs";

export const MAX_OVERVIEW_FIELDS = 6;
export const DEFAULT_OVERVIEW_FIELDS = [
  "room",
  "viewingAt",
  "rentStart",
  "agentName",
  "agentEmail",
  "agentPhone",
];
const propertyFields = [
  ...DEFAULT_OVERVIEW_FIELDS,
  "name",
  "address",
  "handoverDate",
  "moveOutDate",
  "mapUrl",
  "advantages",
  "disadvantages",
  "rejectionReason",
];

export function overviewOptions(snapshot) {
  return [
    ...propertyFields.map((key) => ({ id: key, kind: "property", key })),
    ...activeCriteria(snapshot)
      .filter((criterion) => criterion.scope === "apartment")
      .map((criterion) => ({
        id: `criterion:${criterion.id}`,
        kind: "criterion",
        criterion,
      })),
  ];
}

export function overviewFields(snapshot) {
  const options = new Map(overviewOptions(snapshot).map((f) => [f.id, f]));
  return (
    snapshot.collection.settings.overviewFields ?? DEFAULT_OVERVIEW_FIELDS
  ).flatMap((id) => (options.has(id) ? [options.get(id)] : []));
}

export function validateOverviewFields(fields, options) {
  ensure(
    Array.isArray(fields) &&
      fields.length <= MAX_OVERVIEW_FIELDS &&
      fields.every((id) => typeof id === "string") &&
      new Set(fields).size === fields.length &&
      fields.every((id) => options.some((option) => option.id === id)),
    "INVALID_OVERVIEW_FIELDS",
  );
}
