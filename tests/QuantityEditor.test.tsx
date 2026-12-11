// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { OrderLine } from "../src/api/types";
import { QuantityEditor, type SaveResult } from "../src/ui/QuantityEditor";

afterEach(cleanup);

const line: OrderLine = {
  id: "L1",
  sku: "BALL-5",
  description: "Training ball, size 5",
  packSize: 6,
  unitPriceCents: 1500,
  quantity: 12,
};

const typeAndSave = (value: string) => {
  fireEvent.change(screen.getByLabelText("Quantity"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
};

it("starts at the line's quantity and calls onSave with a number", async () => {
  const onSave = vi.fn(async (): Promise<SaveResult> => ({ ok: true, line: { ...line, quantity: 18 } }));
  render(<QuantityEditor line={line} onSave={onSave} />);
  expect(screen.getByLabelText("Quantity")).toHaveProperty("value", "12");

  typeAndSave("18");
  expect(onSave).toHaveBeenCalledWith(18);
  expect(await screen.findByRole("status")).toHaveProperty("textContent", "Saved");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("disables Save while onSave is pending", async () => {
  let finish: (r: SaveResult) => void = () => {};
  const onSave = vi.fn(() => new Promise<SaveResult>((resolve) => (finish = resolve)));
  render(<QuantityEditor line={line} onSave={onSave} />);

  typeAndSave("18");
  const button = screen.getByRole("button", { name: "Save" });
  expect(button).toHaveProperty("disabled", true);
  fireEvent.click(button);
  expect(onSave).toHaveBeenCalledTimes(1);

  await act(async () => finish({ ok: true, line }));
  expect(button).toHaveProperty("disabled", false);
});

it.each([
  ["INVALID_QUANTITY", "Enter a whole number from 1 to 999."],
  ["NOT_PACK_MULTIPLE", "Quantity must be a multiple of 6."],
  ["ORDER_NOT_EDITABLE", "This order can no longer be changed."],
  ["SOMETHING_ELSE", "Something went wrong. Please try again."],
])("shows the message for %s", async (error, message) => {
  render(<QuantityEditor line={line} onSave={async () => ({ ok: false, error })} />);
  typeAndSave("7");
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", message);
  expect(screen.queryByRole("status")).toBeNull();
});

it("shows the generic message when onSave throws", async () => {
  render(<QuantityEditor line={line} onSave={() => Promise.reject(new Error("network"))} />);
  typeAndSave("18");
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Something went wrong. Please try again.");
  expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", false);
});
