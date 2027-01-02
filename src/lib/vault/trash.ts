import { isSafeRelPath, type VaultFS } from "../fs/types";

/** Nothing is hard-deleted: move into .manyapply/trash/. */
export async function trash(fs: VaultFS, path: string): Promise<string> {
  if (!isSafeRelPath(path)) throw new Error("Refusing to move an unsafe path to the trash");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const dest = `.manyapply/trash/${stamp}__${path.replace(/\//g, "__")}`;
  await fs.rename(path, dest);
  return dest;
}
