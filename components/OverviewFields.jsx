"use client";
import { useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  X,
  SlidersHorizontal,
} from "@phosphor-icons/react";
import { useHouse, Form } from "./context";
import { Dialog, Field, Toggle } from "./ui";
import { textFor } from "../lib/domain.mjs";
import { t } from "../lib/i18n.mjs";
import {
  MAX_OVERVIEW_FIELDS,
  overviewFields,
  overviewOptions,
} from "../lib/overview.mjs";

export function overviewFieldLabel(field, locale) {
  return field.kind === "property"
    ? t(locale, field.key)
    : textFor(field.criterion, locale);
}

export default function OverviewFieldsButton() {
  const { locale, snapshot, editable, save } = useHouse();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState([]);
  if (!editable) return null;
  const matches = options.filter((field) =>
    `${overviewFieldLabel(field, locale)} ${field.kind === "criterion" ? field.criterion.sourceKey || field.criterion.key : ""}`
      .toLocaleLowerCase(locale)
      .includes(query.trim().toLocaleLowerCase(locale)),
  );
  return (
    <>
      <button
        className="text-button"
        onClick={() => {
          setQuery("");
          setOptions(overviewOptions(snapshot));
          setOpen(true);
        }}
      >
        <SlidersHorizontal aria-hidden="true" />
        {t(locale, "chooseOverviewFields")}
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t(locale, "chooseOverviewFields")}
        description={t(locale, "overviewFieldsHelp")}
        locale={locale}
      >
        <Form
          initial={{
            fields: overviewFields(snapshot).map((field) => field.id),
          }}
          onCancel={() => setOpen(false)}
          onSubmit={async ({ fields }) => {
            await save("collection.put", snapshot.collection, {
              settings: { overviewFields: fields },
            });
            setOpen(false);
          }}
        >
          {({ fields }, update) => {
            const remove = (id) =>
              update(
                "fields",
                fields.filter((key) => key !== id),
              );
            const move = (index, offset) => {
              const next = [...fields];
              [next[index], next[index + offset]] = [
                next[index + offset],
                next[index],
              ];
              update("fields", next);
            };
            return (
              <>
                <p className="overview-field-count" role="status">
                  {fields.length}/{MAX_OVERVIEW_FIELDS} ·{" "}
                  {t(locale, "selectedFields")}
                </p>
                <ol className="overview-field-order">
                  {fields.map((id, index) => {
                    const field = options.find((field) => field.id === id);
                    const label = overviewFieldLabel(field, locale);
                    return (
                      <li key={id}>
                        <span>{label}</span>
                        <div className="overview-field-actions">
                          <button
                            type="button"
                            className="icon-button"
                            disabled={index === 0}
                            aria-label={`${t(locale, "moveUp")}: ${label}`}
                            onClick={() => move(index, -1)}
                          >
                            <ArrowUp />
                          </button>
                          <button
                            type="button"
                            className="icon-button"
                            disabled={index === fields.length - 1}
                            aria-label={`${t(locale, "moveDown")}: ${label}`}
                            onClick={() => move(index, 1)}
                          >
                            <ArrowDown />
                          </button>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`${t(locale, "remove")}: ${label}`}
                            onClick={() => remove(id)}
                          >
                            <X />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ol>
                <Field
                  label={t(locale, "searchOverviewFields")}
                  type="search"
                  value={query}
                  onChange={setQuery}
                />
                <p className="muted">
                  {t(
                    locale,
                    fields.length === MAX_OVERVIEW_FIELDS
                      ? "overviewFieldsLimit"
                      : "overviewFieldsAvailable",
                  )}
                </p>
                <div className="overview-field-options">
                  {["property", "criterion"].map((kind) => {
                    const group = matches.filter(
                      (field) => field.kind === kind,
                    );
                    return (
                      group.length > 0 && (
                        <div key={kind}>
                          <h3>
                            {t(
                              locale,
                              kind === "property"
                                ? "propertyDetails"
                                : "checklist",
                            )}
                          </h3>
                          {group.map((field) => (
                            <Toggle
                              key={field.id}
                              label={overviewFieldLabel(field, locale)}
                              checked={fields.includes(field.id)}
                              disabled={
                                !fields.includes(field.id) &&
                                fields.length >= MAX_OVERVIEW_FIELDS
                              }
                              onChange={(checked) =>
                                checked
                                  ? update("fields", [...fields, field.id])
                                  : remove(field.id)
                              }
                            />
                          ))}
                        </div>
                      )
                    );
                  })}
                  {!matches.length && (
                    <p className="muted">{t(locale, "noMatchingChecks")}</p>
                  )}
                </div>
              </>
            );
          }}
        </Form>
      </Dialog>
    </>
  );
}
