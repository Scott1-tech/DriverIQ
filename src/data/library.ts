import { BUILT_IN_LIBRARY, type CodeLibrary } from "@/domain/codes";

/**
 * Server-wide cache of the active code library (FMCSA Appendix A + crash types).
 * Lives in the data layer on purpose: domain functions stay pure and receive the library as an argument.
 * Same for every user, so sharing it across requests is safe; it refreshes from the DB every 5 minutes.
 */
let cached: CodeLibrary = BUILT_IN_LIBRARY;
export const currentLibrary = (): CodeLibrary => cached;
export function replaceLibrary(next: Partial<CodeLibrary> & { version: number }) {
  cached = { version: next.version, codes: next.codes?.length ? next.codes : cached.codes, crashTypes: next.crashTypes?.length ? next.crashTypes : cached.crashTypes };
}
