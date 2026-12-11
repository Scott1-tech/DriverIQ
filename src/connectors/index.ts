import { fmcsa } from "./fmcsa";
import { datatruck } from "./datatruck";
import { sambasafety } from "./sambasafety";
import { samsara } from "./samsara";
import type { Connector, SourceId } from "./types";
export const CONNECTORS: Partial<Record<SourceId, Connector>> = { fmcsa, datatruck, sambasafety, samsara };
export { fmcsa, datatruck, sambasafety, samsara };
