import { fmcsa } from "./fmcsa";
import { datatruck } from "./datatruck";
import { sambasafety } from "./sambasafety";
import type { Connector, SourceId } from "./types";
export const CONNECTORS: Partial<Record<SourceId, Connector>> = { fmcsa, datatruck, sambasafety };
export { fmcsa, datatruck, sambasafety };
