import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { basename } from "../lib/fs/types";
import { errorText } from "../lib/platform";
import { TextFile } from "../lib/textFile";
import { debounce } from "../lib/util";
import { useStore } from "../store";

/**
 * Open a vault file for editing (see TextFile). `onText` gets its text, or null if there's no file yet: when it
 * opens, and again if it changes outside the app, unless `follow` is false. Edits are saved after a pause and on
 * the way out. An empty `path` opens nothing.
 */
export function useTextFile(path: string, what: string, onText: (text: string | null) => void, follow = true) {
  const fs = useStore((s) => s.fs!);
  // The vault reloads, making this a new object, when something changed outside the app.
  const data = useStore((s) => s.data);
  const toast = useStore((s) => s.toast);
  const file = useMemo(() => (path ? new TextFile(fs, path) : null), [fs, path]);
  const [saved, setSaved] = useState(true);
  const [error, setError] = useState("");

  const loaded = useEffectEvent((from: TextFile, text: string | null | undefined) => {
    if (from !== file) return;
    setError("");
    if (text !== undefined) onText(text);
  });
  const failed = useEffectEvent((from: TextFile, e: unknown) => {
    if (from === file) setError(errorText(e));
  });
  const version = follow ? data : null;
  useEffect(() => {
    if (file) file.load().then((t) => loaded(file, t), (e) => failed(file, e));
  }, [file, version]);

  /** Save now. False if it couldn't be saved. */
  const flush = useCallback(async () => {
    if (!file) return false;
    try {
      const kept = await file.save();
      setSaved(!file.dirty);
      if (kept) toast(`This ${what} was also changed outside Many Apply. That version is kept in the same folder as ${basename(kept)}.`, "warn");
      return true;
    } catch (e) {
      toast(`Couldn't save the ${what}: ${errorText(e)}`, "error");
      return false;
    }
  }, [file, toast, what]);
  const saveSoon = useMemo(() => debounce(() => void flush(), 600), [flush]);

  const edit = (text: string) => {
    if (!file) return;
    file.edit(text);
    setSaved(false);
    saveSoon();
  };

  useEffect(
    () => () => {
      void flush().then(() => {
        if (file?.wrote) void useStore.getState().reload();
      });
    },
    [file, flush],
  );

  return { edit, flush, saved, error: error && `Couldn't open this ${what}: ${error}. The file hasn't been changed.` };
}
