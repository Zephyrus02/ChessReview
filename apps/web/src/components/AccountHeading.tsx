import type { useAccount } from "../lib/useAccount.ts";

export function AccountHeading({ title, accounts, account, choose }: { title: string } & ReturnType<typeof useAccount>) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="text-3xl font-bold">{title}</h1>
      {accounts.data && accounts.data.length > 1 ? (
        <select className="field ml-auto" value={account?.id} onChange={(e) => choose(e.target.value)} aria-label="Switch username">
          {accounts.data.map((a) => <option key={a.id} value={a.id}>{a.username}</option>)}
        </select>
      ) : (
        <span className="ml-auto text-muted">{account?.username}</span>
      )}
    </div>
  );
}
