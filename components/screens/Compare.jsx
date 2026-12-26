"use client";
import { RouteLink, useRouteState } from "../navigation";
import { Columns, SlidersHorizontal } from "@phosphor-icons/react";
import { useHouse, PageTitle } from "../context";
import { Button, SelectField, Toggle, Empty, Chip } from "../ui";
import { t, money } from "../../lib/i18n.mjs";
import {
  findAnswer,
  textFor,
  completion,
  answerNotes,
  STATUSES,
} from "../../lib/domain.mjs";
import PdfExport from "../PdfExport";
import ExcelExport from "../ExcelExport";
import {
  comparisonRows,
  comparisonSummaryRows,
} from "../../lib/comparison.mjs";
import { Value } from "../AnswerControl";
export default function Compare() {
  const {
    locale,
    snapshot,
    selected,
    toggleCompare,
    navigate,
    navigationPatch,
  } = useHouse();
  const [statusValue, setStatus] = useRouteState("compareStatus"),
    [section, setSection] = useRouteState("compareSection"),
    [stage, setStage] = useRouteState("compareStage"),
    [required, setRequired] = useRouteState("compareRequired", false),
    [unanswered, setUnanswered] = useRouteState("compareUnanswered", false),
    [questions, setQuestions] = useRouteState("compareQuestions", false),
    [pairValue, setPairValue] = useRouteState("pair");
  const pairIds = pairValue.split(",");
  const status = STATUSES.includes(statusValue) ? statusValue : "";
  const aptOptions = snapshot.apartments.filter(
    (a) => !a.archived && (!status || a.status === status),
  );
  const apartments = selected
    .map((id) => aptOptions.find((a) => a.id === id))
    .filter(Boolean);
  const firstId = apartments.some((a) => a.id === pairIds[0])
    ? pairIds[0]
    : apartments[0]?.id;
  const secondId = apartments.some(
    (a) => a.id === pairIds[1] && a.id !== firstId,
  )
    ? pairIds[1]
    : apartments.find((a) => a.id !== firstId)?.id;
  const pair = [firstId, secondId].map((id) =>
    apartments.findIndex((a) => a.id === id),
  );
  const costValue = (apartment, label, value) =>
    value != null ? (
      <strong>{money(value, locale)}</strong>
    ) : (
      <div className="missing-cost">
        <strong>{t(locale, "costNotEntered")}</strong>
        <small>
          {t(
            locale,
            label === "monthlyHousing"
              ? "rentPlusManagement"
              : label === "total24"
                ? "enterExpenseEstimate"
                : "enterRentStart",
          )}
        </small>
        <RouteLink
          className="text-button"
          patch={navigationPatch("apartments", apartment.id, { tab: "costs" })}
        >
          {t(locale, "viewCosts")}
        </RouteLink>
      </div>
    );
  const filters = { section, stage, required, unanswered, questions };
  const rows = comparisonRows(
    snapshot,
    apartments.map((a) => a.id),
    filters,
  );
  const mobileRows = comparisonRows(
    snapshot,
    [firstId, secondId].filter(Boolean),
    filters,
  );
  const summaryRows = comparisonSummaryRows(
    snapshot,
    apartments.map((a) => a.id),
  );
  const pairApartments = pair.map((index) => apartments[index]).filter(Boolean);
  const mobileSummaryRows = comparisonSummaryRows(
    snapshot,
    pairApartments.map((a) => a.id),
  );
  const cell = (apt, row) => {
    const a = findAnswer(snapshot, apt.id, row.criterion.id, row.scenarioId);
    return (
      <>
        <Value answer={a} criterion={row.criterion} locale={locale} />
        {row.criterion.supportFields
          ?.filter(
            (field) =>
              field.type === "boolean" &&
              typeof a?.support?.[field.id] === "boolean",
          )
          .map((field) => (
            <small key={field.id}>
              {textFor(field, locale)}:{" "}
              {t(
                locale,
                a.support[field.id]
                  ? "applianceAvailable"
                  : "applianceUnavailable",
              )}
            </small>
          ))}
        {a?.suitability && a.suitability !== "unassessed" && (
          <small className="suitability-tag">
            {t(locale, a.suitability)}
            {a.settingsRevision !== snapshot.collection.revision &&
              ` · ${t(locale, "reviewNeeded")}`}
          </small>
        )}
        {answerNotes(a, row.criterion) && (
          <p className="comparison-note">{answerNotes(a, row.criterion)}</p>
        )}
      </>
    );
  };
  return (
    <>
      <PageTitle title={t(locale, "compare")}>
        <ExcelExport
          apartmentIds={apartments.map((a) => a.id)}
          filters={filters}
          disabled={apartments.length < 2}
        />
        <PdfExport
          kind="comparison"
          apartmentIds={apartments.map((a) => a.id)}
          filters={filters}
          disabled={apartments.length < 2}
        />
      </PageTitle>
      <SelectField
        className="compare-status-filter"
        label={t(locale, "status")}
        value={status}
        onChange={setStatus}
        options={[
          { value: "", label: t(locale, "allStatuses") },
          ...STATUSES.map((value) => ({ value, label: t(locale, value) })),
        ]}
      />
      <div className="compare-picker">
        {aptOptions.map((a) => (
          <Toggle
            key={a.id}
            label={a.name}
            checked={selected.includes(a.id)}
            disabled={!selected.includes(a.id) && selected.length === 4}
            onChange={() => toggleCompare(a.id)}
          />
        ))}
      </div>
      {apartments.length < 2 ? (
        <Empty
          title={t(locale, "emptyCompare")}
          description={t(
            locale,
            status ? "emptyCompareFilteredText" : "emptyCompareText",
          )}
          icon={<Columns size={44} />}
        >
          {status ? (
            <Button onClick={() => setStatus("")}>
              {t(locale, "allStatuses")}
            </Button>
          ) : (
            <Button onClick={() => navigate("apartments")}>
              {t(locale, "apartments")}
            </Button>
          )}
        </Empty>
      ) : (
        <>
          <div className="compare-filters">
            <SelectField
              label={t(locale, "section")}
              value={section}
              onChange={setSection}
              options={[
                { value: "", label: t(locale, "allSections") },
                ...snapshot.sections
                  .filter((s) => s.enabled)
                  .map((s) => ({ value: s.id, label: textFor(s, locale) })),
              ]}
            />
            <SelectField
              label={t(locale, "stages")}
              value={stage}
              onChange={setStage}
              options={[
                { value: "", label: t(locale, "allStages") },
                ...["L", "A", "V", "S"].map((value) => ({
                  value,
                  label: t(locale, value),
                })),
              ]}
            />
            <Toggle
              label={t(locale, "requirements")}
              checked={required}
              onChange={setRequired}
            />
            <Toggle
              label={t(locale, "unanswered")}
              checked={unanswered}
              onChange={setUnanswered}
            />
            <Toggle
              label={t(locale, "unresolved")}
              checked={questions}
              onChange={setQuestions}
            />
          </div>
          <div className="desktop-compare">
            <table className="comparison-table">
              <thead>
                <tr>
                  <th scope="col">{t(locale, "checklist")}</th>
                  {apartments.map((a) => {
                    const c = completion(snapshot, a.id);
                    return (
                      <th scope="col" key={a.id}>
                        <RouteLink patch={navigationPatch("apartments", a.id)}>
                          {a.name}
                        </RouteLink>
                        <small>
                          {c.answered}/{c.total} {t(locale, "answered")}
                        </small>
                        {c.journeysMissing && (
                          <small>{t(locale, "journeysMissing")}</small>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {!!summaryRows.length && (
                  <tr className="comparison-section">
                    <th colSpan={apartments.length + 1}>
                      {t(locale, "costs")}
                    </th>
                  </tr>
                )}
                {summaryRows.map((row) => (
                  <tr key={row.kind === "cost" ? row.label : row.scenario.id}>
                    <th scope="row">
                      {row.kind === "cost" ? (
                        t(locale, row.label)
                      ) : (
                        <>
                          {row.scenario.person} · {row.scenario.name}
                          <small>
                            {row.scenario.frequency} /{" "}
                            {t(locale, row.scenario.frequencyUnit)}
                          </small>
                        </>
                      )}
                    </th>
                    {apartments.map((a, index) => (
                      <td key={a.id}>
                        {row.kind === "cost" ? (
                          costValue(a, row.label, row.values[index])
                        ) : (
                          <>
                            {money(row.values[index], locale)}
                            <small>{t(locale, row.basis[index])}</small>
                          </>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
                {!!rows.length && (
                  <tr className="comparison-section">
                    <th colSpan={apartments.length + 1}>
                      {t(locale, "checklist")}
                    </th>
                  </tr>
                )}
                {rows.map((row) => (
                  <tr key={`${row.criterion.id}:${row.scenarioId}`}>
                    <th scope="row">
                      {textFor(row.criterion, locale)}
                      {row.scenario && (
                        <small>
                          {row.scenario.person} · {row.scenario.name}
                        </small>
                      )}
                    </th>
                    {apartments.map((a) => (
                      <td key={a.id}>{cell(a, row)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length && (
              <p className="empty-filter">{t(locale, "noMatchingChecks")}</p>
            )}
          </div>
          <div className="mobile-compare">
            <div className="pair-picker">
              {[0, 1].map((index) => (
                <div key={index}>
                  <SelectField
                    label={`${t(locale, "apartment")} ${index + 1}`}
                    value={apartments[pair[index]]?.id || ""}
                    onChange={(value) => {
                      const next = [firstId, secondId];
                      if (next[1 - index] === value)
                        next[1 - index] = next[index];
                      next[index] = value;
                      setPairValue(next.join(","));
                    }}
                    options={apartments.map((a) => ({
                      value: a.id,
                      label: a.name,
                    }))}
                  />
                  <RouteLink
                    className="text-button"
                    patch={navigationPatch(
                      "apartments",
                      apartments[pair[index]]?.id,
                    )}
                  >
                    {apartments[pair[index]]?.name}
                  </RouteLink>
                </div>
              ))}
            </div>
            {mobileSummaryRows.map((row) => (
              <article
                className="mobile-comparison-row"
                key={row.kind === "cost" ? row.label : row.scenario.id}
              >
                <h3>
                  {row.kind === "cost"
                    ? t(locale, row.label)
                    : `${row.scenario.person} · ${row.scenario.name}`}{" "}
                  <small>
                    {t(
                      locale,
                      row.kind === "journey"
                        ? "monthly"
                        : row.label === "total24"
                          ? "manualEstimate"
                          : row.label === "monthlyHousing"
                            ? "rentPlusManagement"
                            : "knownCharges",
                    )}
                  </small>
                </h3>
                {pairApartments.map((apt, i) => (
                  <div key={i}>
                    <span className="sr-only">{apt.name}</span>
                    {row.kind === "cost" ? (
                      costValue(apt, row.label, row.values[i])
                    ) : (
                      <>
                        <strong>{money(row.values[i], locale)}</strong>
                        <small>{t(locale, row.basis[i])}</small>
                      </>
                    )}
                  </div>
                ))}
              </article>
            ))}
            {mobileRows.map((row) => (
              <article
                className="mobile-comparison-row"
                key={`${row.criterion.id}:${row.scenarioId}`}
              >
                <h3>
                  {textFor(row.criterion, locale)}
                  {row.scenario && (
                    <small>
                      {row.scenario.person} · {row.scenario.name}
                    </small>
                  )}
                </h3>
                {pair.map((idx, i) => {
                  const apt = apartments[Math.min(idx, apartments.length - 1)];
                  return (
                    <div key={i}>
                      <span className="sr-only">{apt.name}</span>
                      <div>{cell(apt, row)}</div>
                    </div>
                  );
                })}
              </article>
            ))}
            {!mobileRows.length && (
              <p className="empty-filter">{t(locale, "noMatchingChecks")}</p>
            )}
          </div>
        </>
      )}
    </>
  );
}
