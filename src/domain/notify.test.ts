import { describe, expect, it } from "vitest";
import { escalations, isOverdue, route, type AlertLike, type Recipient } from "./notify";

const p = (x: Partial<Recipient>): Recipient => ({ userId: "u1", company: "PTG", role: "safety_manager", isManager: false, ...x });
const a = (x: Partial<AlertLike>): AlertLike => ({ id: "a1", companyId: "PTG", urgency: "act_now", title: "Preventable accident", big: "John", unit: "54 score", action: "Open review", href: "/drivers/1", createdAt: "2026-12-10T10:00:00Z", ...x });

describe("in-app alert routing", () => {
  it("every member of the company gets it in-app; other companies never", () => {
    const ds = route(a({}), [p({}), p({ userId: "u2" }), p({ userId: "u3", company: "OSY" })]);
    expect(ds.map((d) => d.recipient)).toEqual(["u1", "u2"]);
    expect(ds.every((d) => d.channel === "in_app")).toBe(true);
  });
  it("ACT NOW untouched 24 h escalates to managers only", () => {
    const people = [p({ isManager: true }), p({ userId: "u2" })];
    expect(escalations(a({}), people, "2026-12-11T09:00:00Z")).toHaveLength(0);
    expect(escalations(a({}), people, "2026-12-11T10:30:00Z").map((d) => d.recipient)).toEqual(["u1"]);
    expect(escalations(a({ doneAt: "2026-12-10T12:00:00Z" }), people, "2026-12-12T00:00:00Z")).toHaveLength(0);
    expect(isOverdue(a({ urgency: "this_week" }), "2027-01-01T00:00:00Z")).toBe(false);
  });
});
