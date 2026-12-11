import express from "express";
import type { ErrorCode, Order, OrderLine } from "./types";
import { createStore } from "./store";

const MIN_QUANTITY = 1;
const MAX_QUANTITY = 999;

function isValidQuantity(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= MIN_QUANTITY && value <= MAX_QUANTITY;
}

function computeTotalCents(lines: OrderLine[]): number {
  return lines.reduce((sum, l) => sum + l.quantity * l.unitPriceCents, 0);
}

export function createApp(store: Map<string, Order> = createStore()) {
  const app = express();
  app.use(express.json());

  app.get("/orders/:orderId", (req, res) => {
    const order = store.get(req.params.orderId);
    if (!order) {
      res.status(404).json({ error: "NOT_FOUND" });
      return;
    }
    res.json(order);
  });

  app.patch("/orders/:orderId/lines/:lineId", (req, res) => {
    const fail = (status: number, error: ErrorCode) => res.status(status).json({ error });

    // 1. Order and line must exist (line ids are only unique within an order).
    const order = store.get(req.params.orderId);
    const line = order?.lines.find((l) => l.id === req.params.lineId);
    if (!order || !line) return fail(404, "NOT_FOUND");

    // 2. Only draft orders can be edited.
    if (order.status !== "draft") return fail(409, "ORDER_NOT_EDITABLE");

    // 3. Quantity must be a real integer number in 1..999 (no strings like "12").
    const body: unknown = req.body;
    const quantity = typeof body === "object" && body !== null ? (body as { quantity?: unknown }).quantity : undefined;
    if (!isValidQuantity(quantity)) return fail(422, "INVALID_QUANTITY");

    // 4. Quantity must be a whole number of packs.
    if (quantity % line.packSize !== 0) return fail(422, "NOT_PACK_MULTIPLE");

    // 5. All checks passed: build the updated order, then swap it in in one step.
    const lines = order.lines.map((l) => (l.id === line.id ? { ...l, quantity } : l));
    const updated: Order = { ...order, lines, totalCents: computeTotalCents(lines) };
    store.set(order.id, updated);
    return res.status(200).json(updated);
  });

  return app;
}
