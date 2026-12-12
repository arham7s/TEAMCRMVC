import { createContext, useContext } from "react";

/** Signed-in account on the web deployment (null in claude.ai / local mode). */
export interface Account { email: string; name?: string; signOut: () => void }
export const AccountCtx = createContext<Account | null>(null);
export const useAccount = () => useContext(AccountCtx);
