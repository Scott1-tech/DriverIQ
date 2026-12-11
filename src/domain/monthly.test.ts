import { describe, expect, it } from "vitest";
import { DEFAULT_RULESET as RS } from "./rules";
import { bandMatrix, explainMove, whyText } from "./monthly";
import type { FleetEvent } from "./types";

const ev = (p: Partial<FleetEvent>): FleetEvent => ({ id: Math.random().toString(36), companyId: "PTG", type: "violation", source: "fmcsa", externalRef: "R", occurredAt: "2026-11-15T00:00:00Z", status: "verified", driverId: "d", attributes: { severity: 5, title: "Lamp" }, ...p });

describe("monthly movement", () => {
  it("new preventable accident in the month is a drop with its reason", () => {
    const m = explainMove([ev({ type: "accident", attributes: { fault: "preventable", injury: true, title: "Rear-end collision" } })], RS, { from: "2026-11-01T00:00:00Z", to: "2026-12-01T00:00:00Z" });
    expect(m[0]).toMatchObject({ delta: -30, reason: "preventable_accident" });
    expect(whyText(m)[0]).toBe("Rear-end collision −30");
  });
  it("a violation stepping 3→2 is a gain labelled aged out", () => {
    const m = explainMove([ev({ occurredAt: "2026-05-20T00:00:00Z" })], RS, { from: "2026-11-01T00:00:00Z", to: "2026-12-01T00:00:00Z" });
    expect(m[0]).toMatchObject({ delta: 5, reason: "aged_out" });
    expect(whyText(m)[0]).toBe("1 violation aged out +5");
  });
  it("band matrix diagonal = stayed", () => {
    expect(bandMatrix([{ from: "good", to: "good" }, { from: "watch", to: "act" }])).toEqual([[1, 0, 0], [0, 0, 1], [0, 0, 0]]);
  });
});
