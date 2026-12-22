import { currentUser } from "@/data/session";
import { ROLE_LABEL } from "@/data/state";
import { Card } from "@/components/ui";
import { adminCompanies, canManageTeam, ROLE_CAN, ROLES } from "@/domain/team";
import { InviteForm, Member } from "./Forms";

export default async function Team() {
  const { user, live } = await currentUser();
  if (!canManageTeam(user)) return <div className="card p-10 text-center text-slate-600">Only an admin manages the team</div>;
  const companies = adminCompanies(user), roles = ROLES.map((r) => ({ id: r, label: ROLE_LABEL[r] }));
  const people = live ? await (await import("@/db/team")).listTeam(user) : [];
  return (
    <div className="fade mx-auto max-w-4xl space-y-5">
      <h1 className="text-2xl font-bold">Team</h1>
      {live ? <InviteForm companies={companies} roles={roles} /> : <div className="rounded-xl bg-amber-50 px-4 py-2 text-sm text-[var(--watch-text)]">Sample data has no team. Sign in to your own database to invite people.</div>}
      {live && <Card title={`People · ${people.length}`}><div className="divide-y divide-slate-100">{people.map((p) => <Member key={`${p.id}${JSON.stringify(p.roles)}`} p={p} companies={companies} roles={roles} />)}</div></Card>}
      <Card title="What each role can do"><dl className="space-y-2 text-sm">{ROLES.map((r) => <div key={r} className="sm:flex sm:gap-3"><dt className="w-36 shrink-0 font-semibold">{ROLE_LABEL[r]}</dt><dd className="text-slate-600">{ROLE_CAN[r]}</dd></div>)}</dl></Card>
    </div>
  );
}
