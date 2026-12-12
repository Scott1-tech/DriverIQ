import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { isAuthorizedCron, safeEqual } from "./secrets";

describe("secrets", () => {
  it("safeEqual", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
  it("cron auth needs CRON_SECRET to be set and to match exactly", () => {
    const req = (h?: string) => new Request("https://x/api", { headers: h ? { authorization: h } : {} });
    delete process.env.CRON_SECRET;
    expect(isAuthorizedCron(req("Bearer "))).toBe(false); // unset secret never authorizes
    process.env.CRON_SECRET = "s3cret-value";
    expect(isAuthorizedCron(req("Bearer s3cret-value"))).toBe(true);
    expect(isAuthorizedCron(req("Bearer s3cret-valuX"))).toBe(false);
    expect(isAuthorizedCron(req())).toBe(false);
    delete process.env.CRON_SECRET;
  });
});
