"use client";
import { Form, useHouse } from "./context";
import { Button, Field, Toggle } from "./ui";
import {
  calculateInitialFees,
  initialFeeSettings,
} from "../lib/calculations.mjs";
import {
  t,
  money,
  initialFeeName,
  initialFeeDescription,
} from "../lib/i18n.mjs";

export default function InitialFees({ apartment, onEditRecord }) {
  const { snapshot, locale, save } = useHouse();
  return (
    <section
      className="panel initial-fees"
      aria-labelledby="initial-fees-title"
    >
      <h2 id="initial-fees-title">{t(locale, "initialFees")}</h2>
      <p className="cost-calculation-help">{t(locale, "initialFeesHelp")}</p>
      <Form
        key={`${apartment.id}:${JSON.stringify(initialFeeSettings(apartment))}`}
        initial={initialFeeSettings(apartment)}
        onSubmit={(value) =>
          save("apartment.put", apartment, { initialFeeSettings: value })
        }
      >
        {(value, update) => {
          const result = calculateInitialFees(
            {
              ...snapshot,
              apartments: snapshot.apartments.map((item) =>
                item.id === apartment.id
                  ? { ...item, initialFeeSettings: value }
                  : item,
              ),
            },
            apartment.id,
          );
          return (
            <>
              <Toggle
                label={t(locale, "includeEstimates")}
                checked={value.includeEstimates}
                onChange={(checked) => update("includeEstimates", checked)}
              />
              <div className="initial-fee-totals" aria-live="polite">
                <div>
                  <span>{t(locale, "initialKnownSubtotal")}</span>
                  <strong>{money(result.knownSubtotal, locale)}</strong>
                </div>
                <div>
                  <span>{t(locale, "initialEstimatedAddition")}</span>
                  <strong>
                    {money(
                      value.includeEstimates ? result.estimatedSubtotal : 0,
                      locale,
                    )}
                  </strong>
                </div>
                <div>
                  <span>{t(locale, "upfront")}</span>
                  <strong>{money(result.total, locale)}</strong>
                </div>
              </div>
              <p className="initial-fee-status">
                {t(locale, result.statusKey)}
              </p>
              {!value.includeEstimates && (
                <p className="cost-calculation-help">
                  {t(locale, "initialExcludedEstimateHelp")}
                </p>
              )}
              <ul className="initial-fee-lines">
                {result.lines.map((line) => (
                  <li
                    key={line.id}
                    data-initial-fee={line.id}
                    data-included={line.included}
                  >
                    <div>
                      {line.key ? (
                        <Toggle
                          label={initialFeeName(line, locale)}
                          checked={line.selected}
                          disabled={line.excludedReason === "prepaidCovered"}
                          onChange={(checked) =>
                            update("included", {
                              ...value.included,
                              [line.key]: checked,
                            })
                          }
                        />
                      ) : (
                        <strong>{initialFeeName(line, locale)}</strong>
                      )}
                      <p>{initialFeeDescription(line, locale)}</p>
                      {line.recordId && (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() =>
                            onEditRecord(
                              snapshot.records.find(
                                (record) => record.id === line.recordId,
                              ),
                            )
                          }
                        >
                          {t(locale, "edit")}
                        </Button>
                      )}
                    </div>
                    <strong
                      className={
                        line.status === "estimated" ? "initial-estimate" : ""
                      }
                    >
                      {money(line.amount, locale)}
                    </strong>
                  </li>
                ))}
              </ul>
              <details className="initial-fee-settings">
                <summary>{t(locale, "prepaidHousing")}</summary>
                <Field
                  label={t(locale, "prepaidHousingAmount")}
                  type="number"
                  min={0}
                  step={1}
                  value={value.prepaidHousingAmount}
                  onChange={(amount) => update("prepaidHousingAmount", amount)}
                  hint={t(locale, "initialPrepaidHelp")}
                />
                <Toggle
                  label={t(locale, "prepaidIsEstimate")}
                  checked={value.prepaidIsEstimate}
                  onChange={(checked) => update("prepaidIsEstimate", checked)}
                />
              </details>
              <details className="initial-fee-settings">
                <summary>{t(locale, "initialAssumptions")}</summary>
                <p className="cost-calculation-help">
                  {t(locale, "initialAssumptionsHelp")}
                </p>
                <div className="form-grid">
                  {[
                    "brokeragePercent",
                    "guarantorPercent",
                    "insuranceAmount",
                  ].map((key) => (
                    <Field
                      key={key}
                      label={t(locale, key)}
                      type="number"
                      min={0}
                      max={key === "insuranceAmount" ? undefined : 10000}
                      step={key === "insuranceAmount" ? 1 : "any"}
                      value={value[key]}
                      onChange={(amount) => update(key, amount)}
                    />
                  ))}
                </div>
              </details>
            </>
          );
        }}
      </Form>
    </section>
  );
}
