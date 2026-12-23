"use client";

import {
  ALLERGENS,
  CITIES,
  DIETS,
  type Diet,
  type ProfileFields,
} from "@/lib/frontend/types";

interface Props {
  value: ProfileFields;
  onChange: (value: ProfileFields) => void;
}

export default function ProfileFieldsForm({
  value,
  onChange,
}: Props) {
  function update<K extends keyof ProfileFields>(
    key: K,
    next: ProfileFields[K],
  ) {
    onChange({ ...value, [key]: next });
  }

  function toggleAllergen(allergen: string) {
    update(
      "allergens",
      value.allergens.includes(allergen)
        ? value.allergens.filter(item => item !== allergen)
        : [...value.allergens, allergen],
    );
  }

  return (
    <div className="profile-fields">
      <label className="field">
        <span>Full name</span>
        <input
          required
          maxLength={100}
          value={value.display_name}
          onChange={e => update("display_name", e.target.value)}
          placeholder="Your name"
          autoComplete="name"
        />
      </label>

      <div className="field-grid">
        <label className="field">
          <span>Delivery city</span>
          <select
            value={value.city}
            onChange={e => update("city", e.target.value)}
          >
            {CITIES.map(city => (
              <option key={city}>{city}</option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Dietary preference</span>
          <select
            value={value.diet}
            onChange={e => update("diet", e.target.value as Diet)}
          >
            {DIETS.map(diet => (
              <option key={diet.value} value={diet.value}>
                {diet.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="field">
        <span>Delivery address</span>
        <input
          required
          minLength={3}
          maxLength={500}
          value={value.address}
          onChange={e => update("address", e.target.value)}
          placeholder="Area, street, or delivery address"
          autoComplete="street-address"
        />
      </label>

      <fieldset className="allergen-field">
        <legend>Allergens to avoid</legend>
        <p className="muted small">
          Select everything that Genie must exclude.
        </p>
        <div className="allergen-options">
          {ALLERGENS.map(allergen => (
            <button
              key={allergen.value}
              type="button"
              aria-pressed={value.allergens.includes(allergen.value)}
              className={
                value.allergens.includes(allergen.value)
                  ? "allergen-chip selected"
                  : "allergen-chip"
              }
              onClick={() => toggleAllergen(allergen.value)}
            >
              {allergen.label}
            </button>
          ))}
          {value.allergens
            .filter(item => !ALLERGENS.some(a => a.value === item))
            .map(item => (
              <button
                key={item}
                type="button"
                className="allergen-chip selected"
                aria-pressed="true"
                onClick={() => toggleAllergen(item)}
              >
                {item.replaceAll("_", " ")}
              </button>
            ))}
        </div>
      </fieldset>

      <label className="field">
        <span>Default order budget (INR)</span>
        <input
          required
          type="number"
          min={1}
          max={100000}
          step={1}
          value={Number.isFinite(value.budget) ? value.budget : ""}
          onChange={e => update("budget", e.target.valueAsNumber)}
        />
      </label>
    </div>
  );
}
