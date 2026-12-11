import { once } from "node:events";
import type { Server } from "node:http";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/api/app";

// Supertest's default (`request(app)`) listens on every address but connects to 127.0.0.1. On a machine
// where another program holds the same port on 127.0.0.1 only, the request reaches that program and gets a
// stray 404. Binding to 127.0.0.1 ourselves makes the OS hand out a port that is really free there.
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((done) => s.close(done))));
});

async function startApi() {
  const server = createApp().listen(0, "127.0.0.1");
  servers.push(server);
  await once(server, "listening");
  const api = request(server);
  return {
    getOrder: async (id: string) => (await api.get(`/orders/${id}`)).body,
    get: (path: string) => api.get(path),
    patch: (orderId: string, lineId: string, body: object) => api.patch(`/orders/${orderId}/lines/${lineId}`).send(body),
  };
}

it("returns an order by id", async () => {
  const res = await (await startApi()).get("/orders/SO-1001");
  expect(res.status).toBe(200);
  expect(res.body.totalCents).toBe(26000);
});

describe("PATCH /orders/:orderId/lines/:lineId", () => {
  it("updates the quantity and recalculates the total", async () => {
    const api = await startApi();
    const res = await api.patch("SO-1001", "L1", { quantity: 18 });
    expect(res.status).toBe(200);
    expect(res.body.lines[0].quantity).toBe(18);
    expect(res.body.totalCents).toBe(18 * 1500 + 20 * 400);
    expect(await api.getOrder("SO-1001")).toEqual(res.body);
  });

  it.each([
    ["unknown order", "SO-9999", "L1"],
    ["unknown line", "SO-1001", "L9"],
  ])("404 for %s", async (_name, orderId, lineId) => {
    const res = await (await startApi()).patch(orderId, lineId, { quantity: 6 });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "NOT_FOUND" });
  });

  it("409 when the order is not a draft (checked before the quantity)", async () => {
    const res = await (await startApi()).patch("SO-1002", "L1", { quantity: "bad" });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "ORDER_NOT_EDITABLE" });
  });

  it.each([{}, { quantity: "12" }, { quantity: 12.5 }, { quantity: 0 }, { quantity: 1000 }, { quantity: -6 }, { quantity: null }])(
    "422 INVALID_QUANTITY for %j",
    async (body) => {
      const res = await (await startApi()).patch("SO-1001", "L1", body);
      expect(res.status).toBe(422);
      expect(res.body).toEqual({ error: "INVALID_QUANTITY" });
    },
  );

  it("422 NOT_PACK_MULTIPLE when not a multiple of packSize", async () => {
    const res = await (await startApi()).patch("SO-1001", "L1", { quantity: 7 });
    expect(res.status).toBe(422);
    expect(res.body).toEqual({ error: "NOT_PACK_MULTIPLE" });
  });

  describe("successful updates", () => {
    it.each([
      ["L1 at the smallest pack", "L1", 6, 6 * 1500 + 20 * 400],
      ["L1 at the largest multiple of 6 under 999", "L1", 996, 996 * 1500 + 20 * 400],
      ["L1 at its current quantity", "L1", 12, 12 * 1500 + 20 * 400],
      ["L2 with its own pack size of 10", "L2", 30, 12 * 1500 + 30 * 400],
      ["L2 at the largest multiple of 10 under 999", "L2", 990, 12 * 1500 + 990 * 400],
    ])("200 for %s", async (_name, lineId, quantity, totalCents) => {
      const api = await startApi();
      const before = await api.getOrder("SO-1001");

      const res = await api.patch("SO-1001", lineId, { quantity });

      expect(res.status).toBe(200);
      // The whole order comes back: only this line's quantity and the total differ.
      expect(res.body).toEqual({
        ...before,
        totalCents,
        lines: before.lines.map((l: { id: string }) => (l.id === lineId ? { ...l, quantity } : l)),
      });
      expect(await api.getOrder("SO-1001")).toEqual(res.body);
    });

    it("successive updates build on each other", async () => {
      const api = await startApi();
      await api.patch("SO-1001", "L1", { quantity: 18 });
      const res = await api.patch("SO-1001", "L2", { quantity: 30 });

      expect(res.status).toBe(200);
      expect(res.body.lines.map((l: { quantity: number }) => l.quantity)).toEqual([18, 30]);
      expect(res.body.totalCents).toBe(18 * 1500 + 30 * 400);
    });

    it("does not touch other orders", async () => {
      const api = await startApi();
      const other = await api.getOrder("SO-1002");
      await api.patch("SO-1001", "L1", { quantity: 18 });
      expect(await api.getOrder("SO-1002")).toEqual(other);
    });
  });

  it("a rejected request leaves the order unchanged", async () => {
    const api = await startApi();
    const before = await api.getOrder("SO-1001");
    await api.patch("SO-1001", "L1", { quantity: 7 });
    await api.patch("SO-1001", "L1", { quantity: "12" });
    expect(await api.getOrder("SO-1001")).toEqual(before);
  });
});
