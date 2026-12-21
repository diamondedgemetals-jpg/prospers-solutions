// One file's name idea: "Idea: Photo 2026-11-30 (IMG_4021).jpg  [Use]", or after using it
// "Was: IMG_4021.jpg  [Undo]". Prospers never renames on its own.
import React from "react";
import type { FileOrganizationOperation } from "../types/files";
import { useI18n } from "../lib/i18n";

interface Props {
  op: FileOrganizationOperation;
  setOperations: React.Dispatch<React.SetStateAction<FileOrganizationOperation[]>>;
  /** Smaller, for the file chips in the Folders view */
  compact?: boolean;
}

export function NameIdea({ op, setOperations, compact }: Props) {
  const { t } = useI18n();
  if (!op.suggestedName || !op.originalName || op.suggestedName === op.originalName) return null;
  const using = op.newFileName === op.suggestedName;
  const set = (name: string) =>
    setOperations((prev) =>
      prev.map((o) => (o.fileId === op.fileId ? { ...o, newFileName: name, wasRenamed: name !== o.originalName } : o)),
    );
  return (
    <span
      className={`flex items-center gap-2 min-w-0 ${compact ? "mt-0.5 text-[11px]" : "mt-1 text-xs"} font-sans text-amber-800`}
    >
      <span className="min-w-0 truncate" title={using ? op.originalName : op.suggestedName}>
        {using ? t("fbWasPrefix") : t("fbIdeaPrefix")}
        <span className="font-mono">{using ? op.originalName : op.suggestedName}</span>
      </span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          set(using ? op.originalName! : op.suggestedName!);
        }}
        aria-label={using ? `Go back to ${op.originalName}` : `Use the name ${op.suggestedName}`}
        className="shrink-0 px-2 py-0.5 font-bold text-amber-800 bg-amber-100 hover:bg-amber-200 rounded-md cursor-pointer"
      >
        {using ? t("undo") : t("use")}
      </button>
    </span>
  );
}
