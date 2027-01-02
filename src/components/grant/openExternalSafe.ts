import { openExternal } from "../../lib/platform";

export const openExternalSafe = (u: string) => void openExternal(u).catch(() => {});
