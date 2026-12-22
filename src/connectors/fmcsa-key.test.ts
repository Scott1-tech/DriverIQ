import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fmcsa, normalizeBasics } from "./fmcsa";

const answer = (body: unknown, status = 200) => vi.fn(async (..._: Parameters<typeof fetch>) => new Response(JSON.stringify(body), { status }));
beforeEach(() => { process.env.FMCSA_WEBKEY = ' "abc123"\n'; });
afterEach(() => { delete process.env.FMCSA_WEBKEY; vi.unstubAllGlobals(); });

describe("FMCSA web key", () => {
  it("ignores spaces and quotes copied with the key", async () => {
    const f = answer({ content: { carrier: { legalName: "PTG", dotNumber: 3688109 } } });
    await fmcsa.carrier("PTG", f);
    expect(String(f.mock.calls[0][0])).toMatch(/\/carriers\/3688109\?webKey=abc123$/);
  });
  it.each([[{ content: "Webkey not found" }, 200], [{}, 401], [{}, 403]])("a refused key is never shown as working (%j, %i)", async (body, status) => {
    vi.stubGlobal("fetch", answer(body, status));
    const h = await fmcsa.health();
    expect(h.ok).toBe(false);
    expect(h.detail).toMatch(/refused the key/);
    expect(h.detail).not.toContain("abc123");
  });
  it("an empty answer is not a working connection", async () => {
    vi.stubGlobal("fetch", answer({ content: null }));
    expect((await fmcsa.health()).ok).toBe(false);
  });
  it("a blank percentile is no data, not 0%", () => {
    const [b] = normalizeBasics("PTG", { content: [{ basic: { basicsType: { basicsShortDesc: "Unsafe Driving" }, basicsPercentile: "", basicsViolationThreshold: "65" } }] });
    expect([b.percentile, b.threshold, b.status]).toEqual([null, 65, "no_data"]);
  });
  it("after a failure, pages stop waiting for FMCSA for a while", async () => {
    const f = answer({}, 500);
    await expect(fmcsa.basics("PTG", f)).rejects.toThrow(/error 500/);
    await expect(fmcsa.basics("PTG", f)).rejects.toThrow(/moment ago/);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
