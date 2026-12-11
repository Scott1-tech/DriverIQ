import type { CompanyId } from "./types";
/** Public carrier identifiers (FMCSA). Not secrets. */
export const CARRIERS: Record<CompanyId, { legalName: string; mc: string; dot: string }> = {
  PTG: { legalName: "PREMIER TRUCKING GROUP INC", mc: "1285564", dot: "3688109" },
  OSY: { legalName: "OSY GROUP INC", mc: "1413928", dot: "3866068" },
  CFT: { legalName: "CARGO FREIGHT TRUCKING INC", mc: "1106162", dot: "3421532" },
  RMR: { legalName: "RMR TRANSPORTATION LLC", mc: "1215872", dot: "3590337" },
  G1: { legalName: "GRAND ONE LLC", mc: "132153", dot: "3186961" },
};
