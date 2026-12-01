// The drag-and-click folder view on the review screen.
// Computer: drag any file into any folder. Phone: tap files to pick them, then tap a folder.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Folder, FolderPlus, Hand, Pencil, Plus, X } from "lucide-react";
import type { FileOrganizationOperation } from "../types/files";
import { LEFT_OUT, boardFolders, moveFiles, renameFolder } from "../lib/folderBoard";
import { NameIdea } from "./NameIdea";

interface Props {
  operations: FileOrganizationOperation[];
  setOperations: React.Dispatch<React.SetStateAction<FileOrganizationOperation[]>>;
  /** Most files that can be included at once (photo runs: 500) */
  maxApproved?: number;
  onMessage: (message: string) => void;
}

const showPath = (folder: string) => folder.split("/").join(" › ");

export function FolderBoard({ operations, setOperations, maxApproved = Infinity, onMessage }: Props) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [hoverFolder, setHoverFolder] = useState<string>("");
  const [newFolders, setNewFolders] = useState<string[]>([]);
  const [newName, setNewName] = useState<string>("");
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const dragIds = useRef<string[]>([]);

  // While dragging, scroll the page when the pointer nears the top or bottom edge, so far-away
  // folders can be reached (the Save bar covers the bottom, so that zone is taller).
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      if (dragIds.current.length === 0) return;
      if (e.clientY < 90) window.scrollBy(0, -20);
      else if (e.clientY > window.innerHeight - 160) window.scrollBy(0, 20);
    };
    window.addEventListener("dragover", onDragOver);
    return () => window.removeEventListener("dragover", onDragOver);
  }, []);

  const folders = useMemo(() => boardFolders(operations, newFolders), [operations, newFolders]);
  const leftOut = useMemo(() => operations.filter((o) => !o.approved), [operations]);

  const move = (ids: string[], destination: string) => {
    if (ids.length === 0) return;
    setOperations((prev) => {
      const { ops, blocked } = moveFiles(prev, ids, destination, maxApproved);
      if (blocked > 0) {
        onMessage(`You can save up to ${maxApproved} files at a time. ${blocked} stayed where they were.`);
      }
      return ops;
    });
    setPicked(new Set());
    dragIds.current = [];
  };

  const togglePick = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const addFolder = (moveIntoIt: string[] = []) => {
    const name = newName.trim() || "New Folder";
    let unique = name;
    let n = 2;
    const taken = new Set(folders.map((f) => f.folder.toLowerCase()));
    while (taken.has(unique.toLowerCase())) unique = `${name} (${n++})`;
    setNewFolders((prev) => [...prev, unique]);
    setNewName("");
    if (moveIntoIt.length) move(moveIntoIt, unique);
  };

  const saveRename = () => {
    if (!renaming) return;
    const { from, to } = renaming;
    setOperations((prev) => renameFolder(prev, from, to));
    setNewFolders((prev) => prev.map((f) => (f === from ? to.trim() || f : f)));
    setRenaming(null);
  };

  // Shared drop-target behaviour for folder cards, the New Folder card and the Left Out tray
  const dropTarget = (key: string, onDrop: (ids: string[]) => void) => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (hoverFolder !== key) setHoverFolder(key);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setHoverFolder("");
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setHoverFolder("");
      onDrop(dragIds.current);
    },
    onClick: () => {
      if (picked.size > 0) onDrop(Array.from(picked));
    },
  });

  const fileChip = (op: FileOrganizationOperation, inLeftOut = false) => {
    const isPicked = picked.has(op.fileId);
    return (
      <li
        key={op.fileId}
        draggable
        onDragStart={(e) => {
          dragIds.current = isPicked ? Array.from(picked) : [op.fileId];
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", op.newFileName);
        }}
        onDragEnd={() => {
          setHoverFolder("");
          dragIds.current = [];
        }}
        onClick={(e) => {
          e.stopPropagation();
          togglePick(op.fileId);
        }}
        title={`${op.originalPath}\n${op.reason}`}
        className={`group min-w-0 flex items-center gap-2 px-2.5 py-2 rounded-lg border text-sm cursor-grab active:cursor-grabbing select-none transition-colors ${
          isPicked
            ? "bg-blue-600 border-blue-600 text-white"
            : inLeftOut
              ? "bg-white border-slate-200 text-slate-400 line-through"
              : "bg-white border-slate-200 text-slate-900 hover:border-blue-400"
        }`}
      >
        <FileText className={`w-4 h-4 shrink-0 ${isPicked ? "text-white" : "text-slate-400"}`} />
        <span className="flex-1 min-w-0">
          <span className="block truncate font-mono text-xs">{op.newFileName}</span>
          {!inLeftOut && !isPicked && <NameIdea op={op} setOperations={setOperations} compact />}
        </span>
        {!isPicked && op.tag === "duplicate" && <span className="text-[11px] text-amber-700 shrink-0">Copy</span>}
        {!isPicked && op.tag === "similar" && <span className="text-[11px] text-amber-700 shrink-0">Look-alike</span>}
        {!isPicked && op.tag === "archive" && <span className="text-[11px] text-slate-500 shrink-0">Old</span>}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            move([op.fileId], inLeftOut ? op.targetFolder : LEFT_OUT);
          }}
          aria-label={inLeftOut ? `Put back ${op.newFileName}` : `Leave out ${op.newFileName}`}
          title={inLeftOut ? "Put it back" : "Don't save this file"}
          className={`shrink-0 p-1 rounded-md cursor-pointer ${
            isPicked ? "hover:bg-blue-500" : "text-slate-400 hover:text-slate-900 hover:bg-slate-100"
          }`}
        >
          {inLeftOut ? <Plus className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
        </button>
      </li>
    );
  };

  const cardClass = (key: string, base: string) =>
    `${base} ${hoverFolder === key ? "border-blue-600 bg-blue-50 ring-2 ring-blue-200" : ""} ${
      picked.size > 0 ? "cursor-pointer hover:border-blue-500" : ""
    }`;

  return (
    <div className="space-y-4 min-w-0">
      {/* What to do, in one line. Turns into a "move them" bar once files are picked. */}
      {picked.size === 0 ? (
        <p className="flex items-center gap-2 text-sm font-bold text-slate-700">
          <Hand className="w-4 h-4 text-blue-600 shrink-0" />
          <span>Drag any file into a folder. On a phone, tap files, then tap the folder.</span>
        </p>
      ) : (
        <div style={{ top: "calc(var(--hdr, 0px) + 8px)" }} className="sticky z-10 flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-blue-600 text-white rounded-xl shadow-lg">
          <span className="text-sm font-bold tabular-nums">
            {picked.size} {picked.size === 1 ? "file" : "files"} picked · Now tap a folder to move{" "}
            {picked.size === 1 ? "it" : "them"}
          </span>
          <button
            type="button"
            onClick={() => setPicked(new Set())}
            className="px-3 py-1.5 text-xs font-bold bg-white/15 hover:bg-white/25 rounded-lg cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
        {folders.map(({ folder, files }) => (
          <section
            key={folder}
            {...dropTarget(folder, (ids) => move(ids, folder))}
            className={cardClass(folder, "min-w-0 flex flex-col bg-slate-50 border border-slate-200 rounded-xl transition-colors")}
          >
            <header className="flex items-center gap-2 px-3 py-2.5 border-b border-slate-200">
              <Folder className="w-5 h-5 text-blue-600 shrink-0" fill="currentColor" fillOpacity={0.15} />
              {renaming?.from === folder ? (
                <input
                  autoFocus
                  value={renaming.to}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setRenaming({ from: folder, to: e.target.value })}
                  onBlur={saveRename}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") saveRename();
                    if (e.key === "Escape") setRenaming(null);
                  }}
                  className="flex-1 min-w-0 px-2 py-1 text-sm font-bold bg-white border border-blue-600 rounded-md focus:outline-none"
                />
              ) : (
                <h3 className="flex-1 min-w-0 truncate text-sm font-bold text-slate-900" title={folder}>
                  {showPath(folder)}
                </h3>
              )}
              <span className="text-xs font-bold text-slate-500 tabular-nums shrink-0">{files.length}</span>
              {renaming?.from !== folder && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRenaming({ from: folder, to: folder });
                  }}
                  aria-label={`Rename ${folder}`}
                  title="Rename folder"
                  className="p-1 text-slate-400 hover:text-slate-900 hover:bg-white rounded-md cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
            </header>
            {files.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs font-bold text-slate-400">Drop files here</p>
            ) : (
              <ul className="p-2 space-y-1.5 max-h-72 overflow-y-auto">{files.map((op) => fileChip(op))}</ul>
            )}
          </section>
        ))}

        {/* New folder: type a name, or just drop files on it */}
        <section
          {...dropTarget("__new__", (ids) => addFolder(ids))}
          className={cardClass(
            "__new__",
            "min-w-0 flex flex-col justify-center gap-3 p-4 border-2 border-dashed border-slate-300 rounded-xl transition-colors",
          )}
        >
          <div className="flex items-center gap-2 text-sm font-bold text-slate-700">
            <FolderPlus className="w-5 h-5 text-blue-600" />
            <span>Make a New Folder</span>
          </div>
          <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addFolder()}
              placeholder="Folder name"
              className="flex-1 min-w-0 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                addFolder(Array.from(picked));
              }}
              className="px-3 py-2 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
            >
              Add
            </button>
          </div>
          <p className="text-xs text-slate-500">Or drop files here to make one.</p>
        </section>
      </div>

      {/* Left Out tray: anything here is not saved */}
      <section
        {...dropTarget(LEFT_OUT, (ids) => move(ids, LEFT_OUT))}
        className={cardClass(LEFT_OUT, "border-2 border-dashed border-slate-300 rounded-xl transition-colors")}
      >
        <header className="flex items-center gap-2 px-4 py-3">
          <X className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-bold text-slate-700">Left Out · not saved</h3>
          <span className="text-xs font-bold text-slate-500 tabular-nums">{leftOut.length}</span>
        </header>
        {leftOut.length === 0 ? (
          <p className="px-4 pb-4 text-xs text-slate-500">Drop a file here to skip it. Nothing is deleted.</p>
        ) : (
          <ul className="px-2 pb-2 grid gap-1.5 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 max-h-60 overflow-y-auto">
            {leftOut.map((op) => fileChip(op, true))}
          </ul>
        )}
      </section>
    </div>
  );
}
