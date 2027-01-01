// 技能 (Library) page — skills contract §6.3. One filter bar, one row of folder chips and a
// compact list: each row is the pack's entry (☐ · name · summary · N 个技能 · ★ · AI tool
// icons · ⋯). Long lists are windowed so only the rows on screen exist in the DOM.
// App owns all state and backend calls; never import from App.tsx here.
import { type CSSProperties, type PointerEvent as ReactPointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../icons";
import { getLang, t } from "../i18n";
import { countSkills, rowCallName, rowFilterState, rowInFolder, rowProblem, rowSkillsInFolder, type LibraryRow, type SkillCounts } from "../skillCounts";
import { orderTargetsForRow, targetIconView } from "../deliveryView";
import type { AgentId, LegacySnapshot, SkillAgent, SkillCard, SkillFolderCard, SkillTarget, SkillUsage, TargetChange, TargetMutationResult } from "../types";
import { copyTextToClipboard, libraryView, rowNote, rowSummary, skillInvocationName, skillSummary, stableSkillClientId } from "../appShared";
import { Dialog, MoreMenu, StarRating, ToggleSwitch, useConfirm } from "../components/ui";
import { AgentGlyph } from "../components/shell";
import { targetErrorText } from "../agentText";
import "./library.css";

type LibraryFilter = typeof libraryView.filter;
type LibrarySort = typeof libraryView.sort;
const FILTERS: LibraryFilter[] = ["all", "synced", "unsynced", "unused", "update", "problem"];
const FOLDER_COLORS = ["cyan", "violet", "magenta", "amber", "emerald", "blue", "coral", "slate"];
const ROW_HEIGHT = 64;
const CHILD_HEIGHT = 44;
const MORE_HEIGHT = 40;
const CHILD_PAGE = 40;
const MAX_ICONS = 6;
/** Below this many visible items everything renders; above it only the window around the viewport does. */
const WINDOW_THRESHOLD = 80;
const OVERSCAN_PX = 600;

type ListItem =
  | { type: "row"; key: string; row: LibraryRow }
  | { type: "child"; key: string; row: LibraryRow; skill: SkillCard }
  | { type: "more"; key: string; row: LibraryRow };

/** `rows` with "create": the new folder was asked for while moving these. */
type FolderDialogMode = { mode: "create"; rows?: LibraryRow[] } | { mode: "move"; rows: LibraryRow[] } | { mode: "rename"; id: string };

type DragState = { kind: "source" | "skill"; id: string; label: string; x: number; y: number; over: string | null };

export function Library({
  agents,
  busyAction,
  childBusy,
  counts,
  folderId,
  library,
  loading,
  metadataAnalyzing,
  mutationBusy,
  onAdd,
  onBatchTargets,
  onConsolidate,
  onCopySkill,
  onCreateFolder,
  onDeleteFolder,
  onMoveSkillToFolder,
  onMoveSourceToFolder,
  onOpenDetail,
  onOpenLibraryFolder,
  onOpenReviews,
  onReanalyze,
  onRepair,
  onSelectFolder,
  onSetChildEnabled,
  onSetLibraryEnabled,
  onSetSkillRating,
  onSetSourceRating,
  onTargetClick,
  onUpdateFolder,
  paused,
  reviewCount,
  rows,
  usage: claudeUsage
}: {
  agents: SkillAgent[];
  busyAction: string;
  childBusy: ReadonlySet<string>;
  counts: SkillCounts;
  folderId: string;
  library: LegacySnapshot | null;
  loading: boolean;
  metadataAnalyzing: boolean;
  mutationBusy: boolean;
  onAdd: () => void;
  onBatchTargets: (changes: TargetChange[]) => Promise<TargetMutationResult | null>;
  onConsolidate: () => void;
  onCopySkill: (skill: SkillCard) => void;
  onCreateFolder: (name: string, note: string, color: string) => Promise<LegacySnapshot | null>;
  onDeleteFolder: (folderId: string) => Promise<LegacySnapshot | null>;
  onMoveSkillToFolder: (skillId: string, folderId: string) => Promise<LegacySnapshot | null>;
  onMoveSourceToFolder: (sourceId: string, folderId: string) => Promise<LegacySnapshot | null>;
  onOpenDetail: (key: string, tab?: "overview" | "versions" | "settings") => void;
  onOpenLibraryFolder: () => void;
  /** The safety check results; with a source id, opened at that pack. */
  onOpenReviews: (sourceId?: string) => void;
  onReanalyze: () => void;
  onRepair: () => void;
  onSelectFolder: (folderId: string) => void;
  onSetChildEnabled: (skill: SkillCard, enabled: boolean) => Promise<boolean>;
  /** Turns a pack on in the library; a pending security review opens the review instead. */
  onSetLibraryEnabled: (source: NonNullable<LibraryRow["source"]>, enabled: boolean) => Promise<boolean>;
  onSetSkillRating: (skill: SkillCard, rating: number) => Promise<boolean>;
  onSetSourceRating: (source: NonNullable<LibraryRow["source"]>, rating: number) => Promise<boolean>;
  onTargetClick: (row: LibraryRow, target: SkillTarget) => void;
  onUpdateFolder: (folderId: string, name: string, note: string, color: string) => Promise<LegacySnapshot | null>;
  paused: boolean;
  reviewCount: number;
  rows: LibraryRow[];
  usage: SkillUsage | null;
}) {
  const [chosenFilter, setFilter] = useState(libraryView.filter);
  const [chosenSort, setSort] = useState(libraryView.sort);
  const [chosenTool, setTool] = useState(libraryView.tool);
  const [expanded, setExpanded] = useState(libraryView.expanded);
  const [showAllChildren, setShowAllChildren] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [folderDialog, setFolderDialog] = useState<FolderDialogMode | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [confirmNode, askConfirm] = useConfirm();
  const folders = library?.skillFolders ?? [];
  const managedAgents = agents.filter(agent => agent.installed && agent.takeover && agent.canDeliver);
  const scope = folderId === "all" ? "all" : folderId;
  // A tool that is no longer managed has no list of its own.
  const tool = managedAgents.some(agent => agent.id === chosenTool) ? chosenTool : "";
  // Only Claude Code records what it used: another tool's list doesn't filter or sort by it.
  const usage = tool && tool !== "claude" ? null : claudeUsage;
  const filter = chosenFilter === "unused" && !usage ? "all" : chosenFilter;
  const sort = chosenSort === "used" && !usage ? "name" : chosenSort;
  const folderCounts = useMemo(() => countSkills(library, { folderId: scope, agentId: tool }), [library, scope, tool]);
  // One count per chip, recomputed only when the library changes (not on every delivery event
  // that re-renders the page with the same snapshot).
  const chipCounts = useMemo(() => {
    const result = new Map<string, number>([["unfiled", countSkills(library, { folderId: "unfiled" }).skills]]);
    for (const folder of library?.skillFolders ?? []) result.set(folder.id, countSkills(library, { folderId: folder.id }).skills);
    return result;
  }, [library?.skills, library?.sources, library?.skillFolders]);

  // Where the user left the list: back from another page it looks the same.
  useEffect(() => {
    Object.assign(libraryView, { filter: chosenFilter, sort: chosenSort, tool: chosenTool, expanded });
  }, [chosenFilter, chosenSort, chosenTool, expanded]);
  useEffect(() => {
    const onScroll = () => { libraryView.scroll = window.scrollY; };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const visibleRows = useMemo(() => rows
    .filter(row => rowInFolder(row, scope) && (
      filter === "all" || (filter === "unused" ? rowUnused(row, usage) : rowFilterState(row, tool)[filter])
    ))
    .sort((a, b) => SORTS[sort](a, b, usage) || SORTS.name(a, b, usage)),
  [rows, scope, filter, sort, tool, usage]);
  const unusedRows = useMemo(
    () => (usage ? rows.filter(row => rowInFolder(row, scope) && rowUnused(row, usage)).length : 0),
    [rows, scope, usage]
  );

  // Selection covers only the current filter results.
  useEffect(() => {
    setSelected(current => {
      if (current.size === 0) return current;
      const visible = new Set(visibleRows.map(row => row.key));
      const next = new Set([...current].filter(key => visible.has(key)));
      return next.size === current.size ? current : next;
    });
  }, [visibleRows]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("[data-overlay]")) return;
      if (selected.size > 0) setSelected(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected.size]);

  const items = useMemo<ListItem[]>(() => {
    const list: ListItem[] = [];
    for (const row of visibleRows) {
      list.push({ type: "row", key: row.key, row });
      if (!expanded.has(row.key) || row.kind !== "pack" || row.skills.length < 2) continue;
      const all = showAllChildren.has(row.key);
      // In a folder, the pack's skills that are filed there.
      const filed = rowSkillsInFolder(row, scope);
      const children = all ? row.skills : (filed.length > 0 ? filed : row.skills).slice(0, CHILD_PAGE);
      for (const skill of children) list.push({ type: "child", key: `${row.key}::${skill.folderName}`, row, skill });
      if (children.length < row.skills.length) list.push({ type: "more", key: `${row.key}::more`, row });
    }
    return list;
  }, [visibleRows, expanded, showAllChildren, scope]);

  const listRef = useRef<HTMLDivElement | null>(null);
  const window_ = useWindow(items, listRef);

  function toggleSelected(row: LibraryRow, shift: boolean) {
    setSelected(current => {
      const next = new Set(current);
      if (shift && anchor) {
        const keys = visibleRows.map(item => item.key);
        const from = keys.indexOf(anchor);
        const to = keys.indexOf(row.key);
        if (from >= 0 && to >= 0) {
          const [start, end] = from < to ? [from, to] : [to, from];
          for (const key of keys.slice(start, end + 1)) next.add(key);
          return next;
        }
      }
      if (next.has(row.key)) next.delete(row.key);
      else next.add(row.key);
      return next;
    });
    setAnchor(row.key);
  }

  function toggleExpanded(key: string) {
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  /* ---------- pointer drag: grip → folder chip (dragDropEnabled disables HTML5 drag on Windows) ---------- */

  function startDrag(event: ReactPointerEvent, kind: DragState["kind"], id: string, label: string) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    let started = false;
    const move = (moveEvent: PointerEvent) => {
      if (!started && Math.abs(moveEvent.clientX - startX) + Math.abs(moveEvent.clientY - startY) < 5) return;
      started = true;
      const target = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY) as HTMLElement | null;
      const over = target?.closest<HTMLElement>("[data-folder-drop]")?.dataset.folderDrop ?? null;
      setDrag({ kind, id, label, x: moveEvent.clientX, y: moveEvent.clientY, over });
    };
    const up = (upEvent: PointerEvent) => {
      cancel();
      if (!started) return;
      const target = document.elementFromPoint(upEvent.clientX, upEvent.clientY) as HTMLElement | null;
      const over = target?.closest<HTMLElement>("[data-folder-drop]")?.dataset.folderDrop;
      if (over === undefined || over === "all") return;
      const destination = over === "unfiled" ? "" : over;
      if (kind === "source") void onMoveSourceToFolder(id, destination);
      else void onMoveSkillToFolder(id, destination);
    };
    const cancel = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", onKey, true);
      setDrag(null);
    };
    const onKey = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== "Escape") return;
      // Escape drops the drag and nothing else: releasing the button files nothing, the selection stays.
      keyEvent.stopPropagation();
      cancel();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", onKey, true);
  }

  /** One row or a whole selection. Stops at the first failure, so its reason stays on screen. */
  async function moveRows(moving: LibraryRow[], destination: string) {
    setFolderDialog(null);
    for (const row of moving) {
      const result = row.source
        ? await onMoveSourceToFolder(row.source.id, destination)
        : row.skill ? await onMoveSkillToFolder(stableSkillClientId(row.skill), destination) : null;
      if (!result) return;
    }
    const moved = new Set(moving.map(row => row.key));
    setSelected(current => new Set([...current].filter(key => !moved.has(key))));
  }

  /* ---------- selection bar ---------- */

  const selectedRows = visibleRows.filter(row => selected.has(row.key) && row.unit && row.kind !== "prompt");

  /** What could not be changed stays selected, to try again. */
  function keepRejected(result: TargetMutationResult | null) {
    if (result) setSelected(new Set(result.rejected.map(item => item.unitId)));
  }

  function batchFor(agentId: AgentId, enable: boolean): TargetChange[] {
    const changes: TargetChange[] = [];
    for (const row of selectedRows) {
      const target = row.targets.find(item => item.agentId === agentId);
      if (enable) {
        if (!row.unit?.libraryEnabled) continue;
        // A failed one counts as not done, so the batch tries it again.
        if (target?.desired && target.status !== "error") continue;
      } else if (!target?.desired) continue;
      changes.push({ unitId: row.unit!.unitId, agentId, enabled: enable });
    }
    return changes;
  }

  const empty = !loading && rows.length === 0;
  const maintenanceBusy = metadataAnalyzing || busyAction === "consolidate";

  return (
    <div className="view library-view lib-v33" data-testid="library-page">
      <header className="lib-head">
        <div>
          <h2>{t("nav.library")}</h2>
          <span className="lib-count" data-count={counts.skills} data-testid="library-count">
            {t("v33.libraryCount", { skills: counts.skills, packs: counts.packs })}
          </span>
        </div>
        <div className="lib-head-actions">
          {reviewCount > 0 && (
            <button className="secondary-action small" data-testid="library-reviews" onClick={() => onOpenReviews()} type="button">
              <Icon name="shield" /> {t("sec.entry", { count: reviewCount })}
            </button>
          )}
          <button className="primary-action small" onClick={onAdd} type="button"><Icon name="add" /> {t("v33.add")}</button>
          <MoreMenu
            items={[
              { key: "reanalyze", label: metadataAnalyzing ? t("v33.reanalyzing") : t("v33.reanalyze"), onSelect: onReanalyze, disabled: mutationBusy || maintenanceBusy, icon: "sparkle" },
              { key: "repair", label: t("v33.repair"), onSelect: onRepair, icon: "refresh" },
              { key: "consolidate", label: busyAction === "consolidate" ? t("v33.consolidating") : t("v33.consolidate"), onSelect: onConsolidate, disabled: mutationBusy || maintenanceBusy, icon: "list" },
              { key: "folder", label: t("v33.libraryFolder"), onSelect: onOpenLibraryFolder, icon: "folder" }
            ]}
            label={t("v33.moreActions")}
            testId="library-more"
          />
        </div>
      </header>

      <div className="lib-filters" role="toolbar" aria-label={t("v33.filterLabel")}>
        {FILTERS.filter(key => key !== "unused" || usage).map(key => {
          const value = key === "all" ? folderCounts.rows
            : key === "synced" ? folderCounts.syncedRows
              : key === "unsynced" ? folderCounts.unsyncedRows
              : key === "unused" ? unusedRows
                : key === "update" ? folderCounts.updateRows
                  : folderCounts.problemRows;
          return (
            <button
              aria-pressed={filter === key}
              className={`lib-filter${filter === key ? " active" : ""}${key === "problem" && value > 0 ? " has-problem" : ""}`}
              data-count={value}
              data-testid={`library-filter-${key}`}
              key={key}
              onClick={() => setFilter(key)}
              title={key === "unused" ? t("v34.unusedTip") : undefined}
              type="button"
            >
              {t(`v33.filter.${key}`)} <em>{value}</em>
            </button>
          );
        })}
        {paused && <span className="lib-paused-note"><Icon name="pause" /> {t("v33.pausedNote")}</span>}
        <div className="lib-view">
        {(managedAgents.length > 1 || tool) && (
          <label className="lib-sort">
            <span>{t("v34.toolLabel")}</span>
            <select data-testid="library-tool" onChange={event => setTool(event.target.value)} value={tool}>
              <option value="">{t("v34.allTools")}</option>
              {managedAgents.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
            </select>
          </label>
        )}
        <label className="lib-sort">
          <span>{t("v34.sortLabel")}</span>
          <select data-testid="library-sort" onChange={event => setSort(event.target.value as LibrarySort)} value={sort}>
            {(Object.keys(SORTS) as LibrarySort[]).filter(key => key !== "used" || usage).map(key => (
              <option key={key} value={key}>{t(`v34.sort.${key}`)}</option>
            ))}
          </select>
        </label>
        </div>
      </div>

      <div className={`lib-folders${drag ? " dragging" : ""}`} role="toolbar" aria-label={t("v33.foldersLabel")}>
        <div className="lib-folder-group">
        {folders.map(folder => (
          <FolderChip
            active={folderId === folder.id}
            color={folder.color}
            count={chipCounts.get(folder.id) ?? 0}
            dropId={folder.id}
            key={folder.id}
            label={folder.name}
            menu={folderId === folder.id ? (
              <MoreMenu
                items={[
                  { key: "rename", label: t("v33.folderRename"), onSelect: () => setFolderDialog({ mode: "rename", id: folder.id }) },
                  {
                    key: "delete",
                    label: t("v33.folderDelete"),
                    danger: true,
                    onSelect: () => {
                      void askConfirm({
                        title: t("v33.folderDelete"),
                        body: t("v33.folderDeleteConfirm", { name: folder.name }),
                        confirmLabel: t("v33.folderDelete"),
                        danger: true,
                        testId: "folder-delete-dialog"
                      }).then(ok => {
                        if (!ok) return;
                        void onDeleteFolder(folder.id).then(result => {
                          if (result) onSelectFolder("all");
                        });
                      });
                    }
                  }
                ]}
                label={t("v33.folderMenu")}
              />
            ) : null}
            onClick={() => onSelectFolder(folder.id)}
            over={drag?.over === folder.id}
            testId={`folder-chip-${folder.id}`}
          />
        ))}
        <button className="folder-chip add" data-testid="folder-chip-new" onClick={() => setFolderDialog({ mode: "create" })} type="button">
          <Icon name="add" /> {t("v33.folderNew")}
        </button>
        </div>
        <div className="lib-folder-group system" aria-label={t("v33.foldersSystem")}>
        <FolderChip
          active={folderId === "all"}
          count={counts.skills}
          dropId="all"
          label={t("v33.folderAll")}
          onClick={() => onSelectFolder("all")}
          over={drag?.over === "all"}
          testId="folder-chip-all"
        />
        <FolderChip
          active={folderId === "unfiled"}
          count={chipCounts.get("unfiled") ?? 0}
          dropId="unfiled"
          label={t("v33.folderUnfiled")}
          onClick={() => onSelectFolder("unfiled")}
          over={drag?.over === "unfiled"}
          testId="folder-chip-unfiled"
        />
        </div>
      </div>

      {selected.size > 0 && (
        <div className="lib-selection" data-testid="library-selection" role="toolbar">
          <strong>{t("v33.selected", { n: selected.size })}</strong>
          {selected.size > selectedRows.length && <small>{t("v34.batchSkips", { n: selected.size - selectedRows.length })}</small>}
          <BatchMenu
            agents={managedAgents}
            enable
            label={t("v33.syncTo")}
            onApply={changes => void onBatchTargets(changes).then(keepRejected)}
            plan={agentId => batchFor(agentId, true)}
            rows={selectedRows}
          />
          <BatchMenu
            agents={managedAgents}
            enable={false}
            label={t("v33.removeFrom")}
            onApply={changes => void onBatchTargets(changes).then(keepRejected)}
            plan={agentId => batchFor(agentId, false)}
            rows={selectedRows}
          />
          <button
            className="ghost-action small"
            data-testid="batch-move"
            onClick={() => setFolderDialog({ mode: "move", rows: visibleRows.filter(row => selected.has(row.key)) })}
            type="button"
          >
            {t("v33.moveToFolder")}
          </button>
          {selected.size < visibleRows.length && (
            <button className="ghost-action small" data-testid="select-all-shown" onClick={() => setSelected(new Set(visibleRows.map(row => row.key)))} type="button">
              {t("v33.selectAllShown", { n: visibleRows.length })}
            </button>
          )}
          <button className="ghost-action small" onClick={() => setSelected(new Set())} type="button">{t("v33.clearSelection")}</button>
        </div>
      )}

      {empty ? (
        <section className="lib-empty" data-testid="library-empty">
          <Icon name="library" />
          <strong>{t("v33.emptyLibraryTitle")}</strong>
          <span>{t("v33.emptyLibraryBody")}</span>
          <button className="primary-action" onClick={onAdd} type="button"><Icon name="add" /> {t("v33.add")}</button>
        </section>
      ) : visibleRows.length === 0 ? (
        <section className="lib-empty compact">
          <strong>{loading ? t("v33.loadingLibrary") : t("v33.noMatch")}</strong>
          {!loading && (
            <button className="ghost-action small" onClick={() => { setFilter("all"); setTool(""); onSelectFolder("all"); }} type="button">{t("v33.showAll")}</button>
          )}
        </section>
      ) : (
        <div className="lib-list" ref={listRef} role="list" style={{ height: window_.total } as CSSProperties}>
          <div style={{ height: window_.offsetTop }} aria-hidden="true" />
          {items.slice(window_.start, window_.end).map(item => {
            if (item.type === "row") {
              return (
                <LibraryRowView
                  agents={agents}
                  expanded={expanded.has(item.row.key)}
                  onReview={() => onOpenReviews(item.row.key)}
                  key={item.key}
                  onCopy={onCopySkill}
                  onDragStart={startDrag}
                  // A standalone skill has no pack: its own switch turns it back on.
                  onEnable={() => item.row.source
                    ? void onSetLibraryEnabled(item.row.source, true)
                    : item.row.skill ? void onSetChildEnabled(item.row.skill, true) : undefined}
                  onMove={() => setFolderDialog({ mode: "move", rows: [item.row] })}
                  onOpen={tab => onOpenDetail(item.row.key, tab)}
                  onRate={rating => item.row.source
                    ? void onSetSourceRating(item.row.source, rating)
                    : item.row.skill ? void onSetSkillRating(item.row.skill, rating) : undefined}
                  onSelect={shift => toggleSelected(item.row, shift)}
                  onTargetClick={target => onTargetClick(item.row, target)}
                  onToggleExpanded={() => toggleExpanded(item.row.key)}
                  row={item.row}
                  tool={tool}
                  use={usage?.[rowCallName(item.row)]}
                  selected={selected.has(item.row.key)}
                />
              );
            }
            if (item.type === "child") {
              return (
                <ChildRow
                  busy={childBusy.has(item.skill.folderName)}
                  key={item.key}
                  onCopy={() => onCopySkill(item.skill)}
                  onDragStart={event => startDrag(event, "skill", stableSkillClientId(item.skill), item.skill.name)}
                  onRate={rating => void onSetSkillRating(item.skill, rating)}
                  onToggle={() => void onSetChildEnabled(item.skill, !item.skill.enabled)}
                  libraryOff={item.row.unit ? !item.row.unit.libraryEnabled && item.row.unit.libraryOnlyReason !== "no-enabled-skills" : false}
                  skill={item.skill}
                />
              );
            }
            return (
              <div className="lib-more-row" key={item.key} role="listitem" style={{ height: MORE_HEIGHT }}>
                <button
                  className="ghost-action small"
                  onClick={() => setShowAllChildren(current => new Set(current).add(item.row.key))}
                  type="button"
                >
                  {t("v33.showAllChildren", { n: item.row.skills.length })}
                </button>
              </div>
            );
          })}
          <div style={{ height: window_.offsetBottom }} aria-hidden="true" />
        </div>
      )}

      {drag && (
        <div className="drag-ghost" style={{ left: drag.x + 14, top: drag.y + 10 } as CSSProperties} aria-hidden="true">
          <Icon name="folder" /> {drag.label}
        </div>
      )}

      {folderDialog && (
        <FolderDialog
          folders={folders}
          // A new mode is a new dialog: the name box gets the focus after "new folder" in the move list.
          key={folderDialog.mode}
          mode={folderDialog}
          onClose={() => setFolderDialog(null)}
          onCreate={(name, color, moving) => onCreateFolder(name, "", color).then(result => {
            if (!result) return;
            const created = result.skillFolders?.find(folder => !folders.some(known => known.id === folder.id));
            if (moving && created) void moveRows(moving, created.id);
            else setFolderDialog(null);
          })}
          onMove={(moving, destination) => void moveRows(moving, destination)}
          onNewFolder={rows => setFolderDialog({ mode: "create", rows })}
          onRename={(id, name, color) => {
            const folder = folders.find(item => item.id === id);
            void onUpdateFolder(id, name, folder?.note ?? "", color).then(result => {
              if (result) setFolderDialog(null);
            });
          }}
        />
      )}
      {confirmNode}
    </div>
  );
}

/* =============================================================
   Window over the flat list (rows + expanded children)
   ============================================================= */

function itemHeight(item: ListItem) {
  return item.type === "row" ? ROW_HEIGHT : item.type === "child" ? CHILD_HEIGHT : MORE_HEIGHT;
}

function useWindow(items: ListItem[], listRef: React.RefObject<HTMLDivElement | null>) {
  const offsets = useMemo(() => {
    const result = new Array<number>(items.length + 1);
    result[0] = 0;
    for (let index = 0; index < items.length; index += 1) result[index + 1] = result[index] + itemHeight(items[index]);
    return result;
  }, [items]);
  const total = offsets[items.length] ?? 0;
  const windowed = items.length > WINDOW_THRESHOLD;
  const [range, setRange] = useState({ start: 0, end: windowed ? Math.min(items.length, 30) : items.length });

  useLayoutEffect(() => {
    if (!windowed) {
      setRange({ start: 0, end: items.length });
      return;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      const host = listRef.current;
      if (!host) return;
      const top = host.getBoundingClientRect().top;
      const from = Math.max(0, -top - OVERSCAN_PX);
      const to = Math.max(0, -top + window.innerHeight + OVERSCAN_PX);
      const start = Math.max(0, upperBound(offsets, from) - 1);
      const end = Math.min(items.length, upperBound(offsets, to));
      setRange(current => (current.start === start && current.end === end ? current : { start, end }));
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [offsets, windowed, items.length, listRef]);

  const start = Math.min(range.start, items.length);
  const end = Math.min(Math.max(range.end, start), items.length);
  return { start, end, total, offsetTop: offsets[start] ?? 0, offsetBottom: total - (offsets[end] ?? total) };
}

function upperBound(offsets: number[], value: number) {
  let low = 0;
  let high = offsets.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (offsets[mid] <= value) low = mid + 1;
    else high = mid;
  }
  return low;
}

/* =============================================================
   Rows
   ============================================================= */

function ownerOf(row: LibraryRow) {
  const url = row.source?.url ?? "";
  const match = url.match(/github\.com[/:]([^/]+)\//i);
  if (match) return match[1];
  if (row.kind === "standalone") return t("v33.standalone");
  return url ? "" : t("v33.local");
}

export function rowName(row: LibraryRow) {
  return row.source?.name ?? row.skill?.name ?? row.key;
}

const SORTS: Record<LibrarySort, (a: LibraryRow, b: LibraryRow, usage: SkillUsage | null) => number> = {
  name: (a, b) => rowName(a).localeCompare(rowName(b), undefined, { numeric: true, sensitivity: "base" }),
  recent: (a, b) => Number(b.source?.createdAt || 0) - Number(a.source?.createdAt || 0),
  used: (a, b, usage) => (usage?.[rowCallName(b)]?.count ?? 0) - (usage?.[rowCallName(a)]?.count ?? 0),
  rating: (a, b) => (b.source?.rating ?? b.skill?.rating ?? 0) - (a.source?.rating ?? a.skill?.rating ?? 0)
};

/** Claude Code has it and never counted a use. Other tools keep no count, so nothing is said about them. */
function rowUnused(row: LibraryRow, usage: SkillUsage | null) {
  return Boolean(usage) && !usage?.[rowCallName(row)]
    && row.targets.some(target => target.agentId === "claude" && target.status === "synced");
}

function avatarHue(name: string) {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) hash = (hash * 31 + name.charCodeAt(index)) | 0;
  return Math.abs(hash) % 360;
}

function LibraryRowView({
  agents,
  onReview,
  expanded,
  onCopy,
  onDragStart,
  onEnable,
  onMove,
  onOpen,
  onRate,
  onSelect,
  onTargetClick,
  onToggleExpanded,
  row,
  selected,
  tool,
  use
}: {
  agents: SkillAgent[];
  onReview: () => void;
  expanded: boolean;
  onCopy: (skill: SkillCard) => void;
  onDragStart: (event: ReactPointerEvent, kind: DragState["kind"], id: string, label: string) => void;
  onEnable: () => void;
  onMove: () => void;
  onOpen: (tab?: "overview" | "versions" | "settings") => void;
  onRate: (rating: number) => void;
  onSelect: (shift: boolean) => void;
  onTargetClick: (target: SkillTarget) => void;
  onToggleExpanded: () => void;
  row: LibraryRow;
  selected: boolean;
  /** The AI tool the list is shown for; "" is all. */
  tool: string;
  use?: SkillUsage[string];
}) {
  const name = rowName(row);
  const state = rowFilterState(row, tool);
  const problem = rowProblem(row, tool);
  const note = rowNote(row);
  const callName = rowCallName(row);
  const targets = orderTargetsForRow(row.targets, agents);
  const shown = targets.slice(0, MAX_ICONS);
  const hidden = targets.length - shown.length;
  const rating = row.source?.rating ?? row.skill?.rating ?? 0;
  const expandable = row.kind === "pack" && row.skills.length > 1;
  const owner = ownerOf(row);
  // Packs are called `repo--owner`; the owner already stands beside it.
  const suffix = `--${owner}`.toLowerCase();
  const shortName = owner && name.toLowerCase().endsWith(suffix) ? name.slice(0, -suffix.length) : name;
  const dragKind: DragState["kind"] = row.source ? "source" : "skill";
  const dragId = row.source ? row.source.id : row.skill ? stableSkillClientId(row.skill) : row.key;
  return (
    <div
      className={`lib-row kind-${row.kind}${selected ? " selected" : ""}${state.problem ? " has-problem" : ""}`}
      data-testid={`library-row-${row.key}`}
      role="listitem"
      style={{ height: ROW_HEIGHT }}
    >
      <span className="lib-grip" onPointerDown={event => onDragStart(event, dragKind, dragId, name)} title={t("v33.dragToFolder")} aria-hidden="true">
        <Icon name="grip" />
      </span>
      <input
        aria-label={t("v33.selectRow", { name })}
        checked={selected}
        className="lib-check"
        onChange={() => undefined}
        onClick={event => onSelect(event.shiftKey)}
        type="checkbox"
      />
      <button
        aria-expanded={expandable ? expanded : undefined}
        aria-label={expandable ? (expanded ? t("v33.collapse") : t("v33.expand")) : undefined}
        className={`lib-chevron${expanded ? " open" : ""}`}
        disabled={!expandable}
        onClick={onToggleExpanded}
        type="button"
      >
        {expandable && <Icon name="chevron" />}
      </button>
      {/* Line 1: name, copy (right after the name, where the eye already is), owner.
          Line 2: the user's own note across the full width, then the description. */}
      <div
        aria-label={t("v33.openRow", { name })}
        className="lib-main"
        onClick={() => onOpen()}
        onKeyDown={event => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onOpen();
          }
        }}
        role="button"
        tabIndex={0}
      >
        <span className="lib-avatar" style={{ "--avatar-hue": avatarHue(name) } as CSSProperties} aria-hidden="true">
          {name.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 1).toUpperCase() || "?"}
        </span>
        <span className="lib-text">
          <span className="lib-line1">
            <strong title={name}>{shortName}</strong>
            {callName && (
              <button
                aria-label={t("v33.copyInvocationOf", { name: callName })}
                className="lib-copy"
                data-testid={`library-row-copy-${row.key}`}
                onClick={event => {
                  event.stopPropagation();
                  void copyTextToClipboard(callName, t("v33.copiedName", { name: callName }));
                }}
                title={`${t("v33.copyInvocation")} · ${callName}`}
                type="button"
              >
                <Icon name="copy" />
              </button>
            )}
            <small className="lib-owner">{owner}</small>
          </span>
          <span className="lib-line2">
            {note && <span className="lib-note" title={note}><Icon name="edit" />{note}</span>}
            <span className="lib-desc">{rowSummary(row)}</span>
          </span>
        </span>
      </div>
      <span className="lib-badges">
        {row.heldVersion && <button className="chip chip-action" data-testid={`library-row-review-${row.key}`} type="button" onClick={onReview}>{t(row.heldVersion === "rollback" ? "sec.pendingRollback" : "sec.pendingUpdate")}</button>}
        {row.kind === "prompt" ? (
          <button className="chip chip-prompt chip-action-prompt" data-testid={`library-row-prompt-${row.key}`} onClick={() => onOpen("overview")} title={t("lib.promptNotSkill")} type="button">{t("v33.promptChip")}</button>
        ) : row.kind === "empty" ? (
          <span className="chip chip-warn">{t("v33.noSkillsChip")}</span>
        ) : (
          <span className="chip">{t("v33.skillsInPack", { n: row.skills.length })}</span>
        )}
        {use && (
          <span className="chip" title={t("v34.usedTip", { n: use.count, date: new Date(use.lastUsedAt).toLocaleDateString(getLang()) })}>
            {t("v34.used", { n: use.count })}
          </span>
        )}
        {state.update && !row.heldVersion && <span className="chip chip-update">{t("v33.updateChip")}</span>}
        {/* One waiting for a look says so on the button below. */}
        {problem && problem !== "review" && <span className="chip chip-problem">{t(`v34.problem.${problem}`)}</span>}
        {/* Only packs a person can turn back on: reference-only (prompt-only) packs have nothing
            to enable, and a broken manifest is reported as a problem instead. */}
        {row.unit && !row.unit.libraryEnabled && (row.unit.libraryOnlyReason === "security-review" || row.unit.libraryOnlyReason === "disabled-by-user") && (
          <button
            className="chip chip-action"
            data-testid={`library-row-enable-${row.key}`}
            // 待确认安全 opens the risks first; 已停用 turns the pack back on here (the backend
            // scans a pack that has no recorded scan and asks for a review if it needs one).
            onClick={() => (row.unit?.libraryOnlyReason === "security-review" ? onOpen("overview") : onEnable())}
            title={row.unit.libraryOnlyReason === "security-review" ? t("v33.reviewAndEnable") : t(row.source ? "v33.packOffHint" : "v33.skillOffHint")}
            type="button"
          >
            {row.unit.libraryOnlyReason === "security-review" ? t("v33.packNeedsReview") : t("v33.packOff")}
          </button>
        )}
      </span>
      <StarRating compact label={t("v33.rating")} onChange={onRate} value={rating} />
      <span className="target-icons" aria-label={t("v33.syncedTo")}>
        {shown.map(target => {
          const agent = agents.find(item => item.id === target.agentId);
          const view = targetIconView(target, row.unit?.libraryOnlyReason ?? "");
          const shared = (target.agentId === "codex" || target.agentId === "coze") && shown.some(item => item.agentId === (target.agentId === "codex" ? "coze" : "codex"));
          const tip = t(view.tooltipKey, { tool: agent?.name ?? target.agentId, message: targetErrorText(target.error) }) + (shared ? ` · ${t("v33.sharedFolder")}` : "");
          return (
            <span className="target-icon-wrap" key={target.agentId}>
              <button
                aria-label={tip}
                className={`target-icon look-${view.look}`}
                data-status={target.status}
                data-testid={`target-icon-${row.key}-${target.agentId}`}
                disabled={view.disabled}
                onClick={event => {
                  event.stopPropagation();
                  onTargetClick(target);
                }}
                title={tip}
                type="button"
              >
                <AgentGlyph agentId={target.agentId} name={agent?.name} size="sm" />
                {(view.look === "spin") && <i className="target-spin" aria-hidden="true" />}
                {view.look === "paused" && <i className="target-badge pause" aria-hidden="true"><Icon name="pause" /></i>}
                {view.look === "red" && <i className="target-badge red" aria-hidden="true" />}
                {view.look === "blocked" && <i className="target-badge ban" aria-hidden="true"><Icon name="ban" /></i>}
              </button>
            </span>
          );
        })}
        {hidden > 0 && (
          <button className="target-more" onClick={() => onOpen("overview")} title={t("v33.moreTools", { n: hidden })} type="button">+{hidden}</button>
        )}
      </span>
      <MoreMenu
        items={[
          { key: "open", label: t("v33.details"), onSelect: () => onOpen("overview"), icon: "info" },
          { key: "move", label: t("v33.moveToFolder"), onSelect: onMove, icon: "folder" },
          { key: "settings", label: t("v33.editSettings"), onSelect: () => onOpen("settings"), icon: "edit" }
        ]}
        label={t("v33.rowMenu", { name })}
        testId={`library-row-menu-${row.key}`}
      />
    </div>
  );
}

function ChildRow({
  busy,
  libraryOff,
  onCopy,
  onDragStart,
  onRate,
  onToggle,
  skill
}: {
  busy: boolean;
  libraryOff: boolean;
  onCopy: () => void;
  onDragStart: (event: ReactPointerEvent) => void;
  onRate: (rating: number) => void;
  onToggle: () => void;
  skill: SkillCard;
}) {
  const summary = skillSummary(skill);
  const tags = Array.from(new Set((skill.tags ?? []).map(tag => tag.trim()).filter(tag => tag && tag !== skill.sourceId))).slice(0, 2);
  return (
    <div className={`lib-child${skill.enabled ? "" : " off"}`} data-testid={`library-child-${skill.folderName}`} role="listitem" style={{ height: CHILD_HEIGHT }}>
      <span className="lib-grip" onPointerDown={onDragStart} title={t("v33.dragToFolder")} aria-hidden="true"><Icon name="grip" /></span>
      <span className="lib-child-name">
        <strong>{skill.name}</strong>
        {skill.health === "error" && <span className="chip chip-problem">{t("v33.problemChip")}</span>}
      </span>
      <span className="lib-child-summary">{summary}{tags.length > 0 && <em>{tags.join(" · ")}</em>}</span>
      <span className="lib-child-stars"><StarRating compact label={t("v33.rating")} onChange={onRate} value={skill.rating} /></span>
      <button className="icon-action" onClick={() => void copyTextToClipboard(skillInvocationName(skill), t("v33.copiedName", { name: skillInvocationName(skill) }))} title={`${t("v33.copyInvocation")} · ${skillInvocationName(skill)}`} aria-label={t("v33.copyInvocationOf", { name: skillInvocationName(skill) })} type="button">
        <Icon name="copy" />
      </button>
      <ToggleSwitch
        busy={busy}
        disabled={busy || libraryOff}
        enabled={skill.enabled}
        label={skill.enabled ? t("v33.childOn", { name: skill.name }) : t("v33.childOff", { name: skill.name })}
        onClick={onToggle}
        showLabel={false}
        testId={`child-switch-${skill.folderName}`}
      />
    </div>
  );
}

function FolderChip({
  active,
  color,
  count,
  dropId,
  label,
  menu,
  onClick,
  over,
  testId
}: {
  active: boolean;
  color?: string;
  count: number;
  dropId: string;
  label: string;
  menu?: React.ReactNode;
  onClick: () => void;
  over: boolean;
  testId: string;
}) {
  return (
    <span className={`folder-chip-wrap${active ? " active" : ""}${over ? " drop-over" : ""}`} data-folder-drop={dropId}>
      <button aria-pressed={active} className="folder-chip" data-count={count} data-testid={testId} onClick={onClick} type="button">
        {color && <i className={`folder-dot color-${color}`} aria-hidden="true" />}
        <span>{label}</span>
        <em>{count}</em>
      </button>
      {menu}
    </span>
  );
}

function BatchMenu({
  agents,
  enable,
  label,
  onApply,
  plan,
  rows
}: {
  agents: SkillAgent[];
  enable: boolean;
  label: string;
  onApply: (changes: TargetChange[]) => void;
  plan: (agentId: AgentId) => TargetChange[];
  rows: LibraryRow[];
}) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!host.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  return (
    <div className={`batch-menu${open ? " open" : ""}`} ref={host}>
      <button aria-expanded={open} className="ghost-action small" data-testid={enable ? "batch-sync-to" : "batch-remove-from"} onClick={() => setOpen(value => !value)} type="button">
        {label} <Icon name="chevron" className="rotate-90" />
      </button>
      {open && (
        <div className="more-list" role="menu">
          {agents.length === 0 && <span className="more-empty">{t("v33.noManagedTools")}</span>}
          {agents.map(agent => {
            const changes = plan(agent.id);
            const synced = rows.filter(row => row.targets.some(target => target.agentId === agent.id && target.status === "synced")).length;
            return (
              <button
                disabled={changes.length === 0}
                key={agent.id}
                onClick={() => {
                  setOpen(false);
                  onApply(changes);
                }}
                role="menuitem"
                type="button"
              >
                <AgentGlyph agentId={agent.id} name={agent.name} size="sm" />
                <span>{agent.name}</span>
                <small>{t("v33.batchCoverage", { x: synced, n: rows.length })}</small>
                <b>{changes.length > 0 ? t(enable ? "v33.batchSyncN" : "v33.batchRemoveN", { n: changes.length }) : t("v33.batchNothing")}</b>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function FolderDialog({
  folders,
  mode,
  onClose,
  onCreate,
  onMove,
  onNewFolder,
  onRename
}: {
  folders: SkillFolderCard[];
  mode: FolderDialogMode;
  onClose: () => void;
  onCreate: (name: string, color: string, rows?: LibraryRow[]) => Promise<void>;
  onMove: (rows: LibraryRow[], folderId: string) => void;
  onNewFolder: (rows: LibraryRow[]) => void;
  onRename: (id: string, name: string, color: string) => void;
}) {
  const existing = mode.mode === "rename" ? folders.find(folder => folder.id === mode.id) : null;
  const [name, setName] = useState(existing?.name ?? "");
  const [color, setColor] = useState(existing?.color ?? FOLDER_COLORS[folders.length % FOLDER_COLORS.length]);
  if (mode.mode === "move") {
    const { rows } = mode;
    const current = rows.every(row => row.folderId === rows[0].folderId) ? rows[0].folderId : null;
    return (
      <Dialog
        onClose={onClose}
        title={rows.length === 1 ? t("v33.moveToFolderOf", { name: rowName(rows[0]) }) : t("v33.moveManyTo", { n: rows.length })}
        testId="move-folder-dialog"
      >
        <div className="folder-pick-list">
          <button className={current === "" ? "active" : ""} data-autofocus="" onClick={() => onMove(rows, "")} type="button">{t("v33.folderUnfiled")}</button>
          {folders.map(folder => (
            <button className={current === folder.id ? "active" : ""} key={folder.id} onClick={() => onMove(rows, folder.id)} type="button">
              <i className={`folder-dot color-${folder.color}`} aria-hidden="true" /> {folder.name}
            </button>
          ))}
          <button data-testid="move-new-folder" onClick={() => onNewFolder(rows)} type="button">{t("v33.folderNewOption")}</button>
        </div>
      </Dialog>
    );
  }
  const valid = name.trim().length > 0 && name.trim().length <= 48;
  return (
    <Dialog
      footer={
        <>
          <button className="secondary-action" onClick={onClose} type="button">{t("common.cancel")}</button>
          <button
            className="primary-action"
            disabled={!valid}
            onClick={() => (mode.mode === "create" ? void onCreate(name.trim(), color, mode.rows) : onRename(mode.id, name.trim(), color))}
            type="button"
          >
            {mode.mode !== "create" ? t("common.save") : mode.rows ? t("v33.folderCreateAndMove") : t("v33.folderCreate")}
          </button>
        </>
      }
      onClose={onClose}
      testId="folder-dialog"
      title={mode.mode === "create" ? t("v33.folderNew") : t("v33.folderRename")}
    >
      <label className="field">
        <span>{t("v33.folderName")}</span>
        <input data-autofocus="" maxLength={48} onChange={event => setName(event.target.value)} value={name} />
      </label>
      <div className="folder-colors" role="radiogroup" aria-label={t("v33.folderColor")}>
        {FOLDER_COLORS.map(value => (
          <button aria-checked={color === value} className={`folder-dot color-${value}${color === value ? " active" : ""}`} key={value} onClick={() => setColor(value)} role="radio" title={value} type="button" />
        ))}
      </div>
    </Dialog>
  );
}

