import { describe, expect, it } from "vitest";
import { escalations, isDigestHour, route, templates, type AlertLike, type Pref } from "./notify";

const p = (x: Partial<Pref>): Pref => ({ userId: "u1", company: "PTG", urgency: "act_now", inApp: true, email: false, sms: true, push: true, phoneTo: "+15550001", emailTo: "m@x.co", isManager: false, ...x });
const a = (x: Partial<AlertLike>): AlertLike => ({ id: "a1", companyId: "PTG", urgency: "act_now", title: "Preventable accident", big: "John", unit: "54 score", action: "Open review", href: "/drivers/1", createdAt: "2026-12-10T10:00:00Z", ...x });

describe("alert routing", () => {
  it("ACT NOW → in-app, push and SMS at once", () => {
    expect(route(a({}), [p({})]).map((d) => d.channel).sort()).toEqual(["in_app", "push", "sms"]);
  });
  it("THIS WEEK → in-app + push only (email via digest)", () => {
    expect(route(a({ urgency: "this_week" }), [p({ urgency: "this_week", email: true })]).map((d) => d.channel).sort()).toEqual(["in_app", "push"]);
  });
  it("other companies never receive it", () => expect(route(a({}), [p({ company: "OSY" })])).toHaveLength(0));
  it("escalates to manager after 24h without action", () => {
    const prefs = [p({ isManager: true, email: true })];
    expect(escalations(a({}), prefs, "2026-12-11T09:00:00Z")).toHaveLength(0);
    expect(escalations(a({}), prefs, "2026-12-11T10:30:00Z").map((d) => d.channel).sort()).toEqual(["email", "sms"]);
    expect(escalations(a({ doneAt: "2026-12-10T12:00:00Z" }), prefs, "2026-12-12T00:00:00Z")).toHaveLength(0);
  });
  it("digest hour respects timezone", () => {
    expect(isDigestHour(new Date("2026-12-11T13:00:00Z"), "America/Chicago")).toBe(true);
    expect(isDigestHour(new Date("2026-12-11T13:00:00Z"), "America/New_York")).toBe(false);
  });
  it("templates are fixed and escape HTML", () => {
    expect(templates.emailHtml(a({ title: "<b>x" }), "https://app")).toContain("&lt;b&gt;x");
    expect(templates.sms(a({}), "https://app")).toMatch(/^DriverIQ ACT NOW: Preventable accident/);
  });
});
