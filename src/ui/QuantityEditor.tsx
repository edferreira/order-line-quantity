import { useId, useState } from "react";
import type { OrderLine } from "../api/types";

export type SaveResult = { ok: true; line: OrderLine } | { ok: false; error: string };

interface Props {
  line: OrderLine;
  onSave: (quantity: number) => Promise<SaveResult>;
}

type Outcome = { kind: "idle" } | { kind: "saved" } | { kind: "error"; code: string };

export function errorMessage(code: string, packSize: number): string {
  switch (code) {
    case "INVALID_QUANTITY":
      return "Enter a whole number from 1 to 999.";
    case "NOT_PACK_MULTIPLE":
      return `Quantity must be a multiple of ${packSize}.`;
    case "ORDER_NOT_EDITABLE":
      return "This order can no longer be changed.";
    default:
      return "Something went wrong. Please try again.";
  }
}

export function QuantityEditor({ line, onSave }: Props) {
  const inputId = useId();
  const [value, setValue] = useState(String(line.quantity));
  const [saving, setSaving] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>({ kind: "idle" });

  async function handleSave() {
    setSaving(true);
    setOutcome({ kind: "idle" });
    try {
      const result = await onSave(Number(value));
      setOutcome(result.ok ? { kind: "saved" } : { kind: "error", code: result.error });
    } catch {
      setOutcome({ kind: "error", code: "UNKNOWN" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <p>{line.description}</p>
      <label htmlFor={inputId}>Quantity</label>
      <input
        id={inputId}
        type="number"
        min={0}
        max={999}
        step={line.packSize}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button type="button" onClick={handleSave} disabled={saving}>
        Save
      </button>
      {outcome.kind === "error" && <p role="alert">{errorMessage(outcome.code, line.packSize)}</p>}
      {outcome.kind === "saved" && <p role="status">Saved</p>}
    </div>
  );
}
