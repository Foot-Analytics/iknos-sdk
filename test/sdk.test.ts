import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  ApiError,
  MissingInPeriodError,
  client,
  getLocalInstant,
  getZoneInstant,
} from "../src/index.js";

type Call = { url: string; headers: Headers };
let calls: Call[] = [];

function mock(status: number, body: string | null, headers: Record<string, string> = {}) {
  calls = [];
  const fetchMock = async (input: Request | string | URL) => {
    const req = input as Request;
    calls.push({ url: req.url, headers: req.headers });
    return new Response(body, { status, headers });
  };
  client.setConfig({ fetch: fetchMock as typeof fetch, auth: () => "test-key", throwOnError: true });
}

describe("requests", () => {
  beforeEach(() => mock(200, JSON.stringify({ values: null, meta: { period: [] } }), {
    "content-type": "application/json",
  }));

  it("calls a local endpoint with a bearer token", async () => {
    await getLocalInstant({ path: { localId: 42 } });
    assert.equal(calls[0]!.url, "https://api-pre.iknos.bi/summary-pre/api/v2/realtime/locals/42/instant");
    assert.equal(calls[0]!.headers.get("authorization"), "Bearer test-key");
  });

  it("fills several path params", async () => {
    await getZoneInstant({ path: { localId: 42, zone: "lobby" } });
    assert.equal(
      calls[0]!.url,
      "https://api-pre.iknos.bi/summary-pre/api/v2/realtime/locals/42/zones/lobby/instant",
    );
  });

  it("returns values: null as data", async () => {
    const { data } = await getLocalInstant({ path: { localId: 42 } });
    assert.equal(data.values, null);
    assert.deepEqual(data.meta.period, []);
  });
});

describe("errors", () => {
  it("throws MissingInPeriodError on 404 MISSING_IN_PERIOD", async () => {
    mock(
      404,
      JSON.stringify({ status: 404, code: "MISSING_IN_PERIOD", title: "Missing in period", requestId: "r1", missing: [42] }),
      { "content-type": "application/problem+json" },
    );
    await assert.rejects(getLocalInstant({ path: { localId: 42 } }), (err: unknown) => {
      assert.ok(err instanceof MissingInPeriodError);
      assert.ok(err instanceof ApiError);
      assert.deepEqual(err.missing, [42]);
      assert.equal(err.status, 404);
      assert.equal(err.requestId, "r1");
      return true;
    });
  });

  it("throws ApiError with retryAfter on 429 RATE_LIMITED", async () => {
    mock(429, JSON.stringify({ status: 429, code: "RATE_LIMITED", title: "Too many requests" }), {
      "content-type": "application/problem+json",
      "retry-after": "17",
    });
    await assert.rejects(getLocalInstant({ path: { localId: 42 } }), (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.ok(!(err instanceof MissingInPeriodError));
      assert.equal(err.code, "RATE_LIMITED");
      assert.equal(err.retryAfter, 17);
      return true;
    });
  });

  it("throws ApiError with code UNKNOWN on a non-JSON error body", async () => {
    mock(502, "<html>bad gateway</html>", { "content-type": "text/html" });
    await assert.rejects(getLocalInstant({ path: { localId: 42 } }), (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 502);
      assert.equal(err.code, "UNKNOWN");
      return true;
    });
  });

  it("throws ApiError on an empty error body", async () => {
    mock(500, null);
    await assert.rejects(getLocalInstant({ path: { localId: 42 } }), (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 500);
      return true;
    });
  });

  it("returns the same error object as `error` without throwOnError", async () => {
    mock(404, JSON.stringify({ code: "MISSING_IN_PERIOD", missing: ["a"] }), {
      "content-type": "application/json",
    });
    const res = await getLocalInstant({ path: { localId: 42 }, throwOnError: false });
    assert.ok(res.error instanceof MissingInPeriodError);
  });
});
