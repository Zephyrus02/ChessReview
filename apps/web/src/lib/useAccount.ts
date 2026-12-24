import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { api, type Account } from "./api.ts";

/** The Chess.com username the page is about, chosen with ?account=. */
export function useAccount() {
  const [params, setParams] = useSearchParams();
  const accounts = useQuery({ queryKey: ["accounts"], queryFn: () => api<Account[]>("/accounts") });
  const account = accounts.data?.find((a) => String(a.id) === params.get("account")) ?? accounts.data?.[0];
  return { accounts, account, choose: (id: string) => setParams({ account: id }) };
}
