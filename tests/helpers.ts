import { normalizeGrant } from "../src/lib/vault";

export const normalizeGrantForTest = (raw: Record<string, unknown>) => normalizeGrant(raw, "x");
