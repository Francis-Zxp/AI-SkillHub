import { useEffect, useMemo, useState } from "react";
import { Dialog } from "../components/ui";
import { t } from "../i18n";
import { Icon } from "../icons";
import * as skillApi from "../skillApi";
import { normalizeSkillHubError, skillHubErrorText } from "../skillErrors";
import type { SecurityFinding, SecurityReviewItem, SkillHubError } from "../types";
import "./security-review.css";

/* The safety check's findings in words: which file, which line, and why it was noted. */

export function findingReason(finding: Pick<SecurityFinding, "ruleId" | "summary">): string {
  const key = `sec.rule.${finding.ruleId}`;
  const text = t(key);
  return text === key ? finding.summary : text;
}

export function SecurityFindingList({ findings, total }: { findings: SecurityFinding[]; total: number }) {
  if (findings.length === 0) {
    return <p className="dialog-text">{t("sec.noDetails")}</p>;
  }
  return (
    <>
      <ul className="sec-findings" data-testid="security-findings">
        {findings.map((finding, index) => (
          <li className="sec-finding" key={`${finding.relativePath}:${finding.ruleId}:${index}`}>
            <span className={`sec-level is-${finding.severity}`}>{t(`sec.level.${finding.severity}`)}</span>
            <div className="sec-finding-body">
              <code className="sec-path" title={finding.relativePath}>
                {finding.relativePath}
                {finding.line > 0 ? `:${finding.line}` : ""}
              </code>
              <span className="sec-reason">{findingReason(finding)}</span>
              {finding.evidence && finding.ruleId !== "symlink" && !finding.ruleId.startsWith("hidden") && (
                <code className="sec-evidence">{finding.evidence}</code>
              )}
            </div>
          </li>
        ))}
      </ul>
      {total > findings.length && <p className="dialog-text sec-more">{t("sec.more", { count: total - findings.length })}</p>}
    </>
  );
}

export function reviewSummary(item: SecurityReviewItem): string {
  if (item.status === "passed") return t("v33.securityPassed", { n: item.scannedFiles });
  if (item.status === "scan-failed") return t("sec.summaryFailed");
  if (item.status === "blocked") return t("sec.summaryBlocked");
  const count = item.highFindings + item.mediumFindings;
  if (count === 0) return t("sec.summaryUnscanned");
  return item.highFindings > 0
    ? t("sec.summaryHigh", { count, high: item.highFindings })
    : t("sec.summaryCount", { count });
}

function PackRow({
  busy,
  item,
  onConfirm,
  onRescan
}: {
  busy: boolean;
  item: SecurityReviewItem;
  onConfirm: (item: SecurityReviewItem) => void;
  onRescan: (item: SecurityReviewItem) => void;
}) {
  return (
    <details className="sec-pack" data-testid={`security-pack-${item.name}`} id={`sec-pack-${item.sourceId}`}>
      <summary>
        <Icon name="chevron" />
        <span className="sec-pack-name">{item.name}</span>
        <span className="sec-pack-count">{reviewSummary(item)}</span>
        {item.status === "review" || item.status === "noted" ? (
          <button
            className="secondary-action small"
            disabled={busy}
            onClick={event => {
              event.preventDefault();
              onConfirm(item);
            }}
            type="button"
          >
            {item.pendingUpdate ? t(item.pendingKind === "rollback" ? "sec.applyRollback" : "sec.applyUpdate") : item.inGrace || item.status === "noted" ? t("sec.confirmSeen") : t("sec.confirmUse")}
          </button>
        ) : (
          <button
            className="secondary-action small"
            disabled={busy}
            onClick={event => {
              event.preventDefault();
              onRescan(item);
            }}
            type="button"
          >
            {t("sec.rescan")}
          </button>
        )}
      </summary>
      <SecurityFindingList findings={item.findings} total={item.totalFindings} />
    </details>
  );
}

function PackGroup({
  busy,
  confirmAll,
  hint,
  items,
  onConfirm,
  onConfirmAll,
  onRescan,
  title
}: {
  busy: boolean;
  /** What confirming the whole group does; groups settled one by one have none. */
  confirmAll?: string;
  hint: string;
  items: SecurityReviewItem[];
  onConfirm: (item: SecurityReviewItem) => void;
  onConfirmAll?: (items: SecurityReviewItem[]) => void;
  onRescan: (item: SecurityReviewItem) => void;
  title: string;
}) {
  if (items.length === 0) return null;
  return (
    <section className="sec-group">
      <header>
        <strong>{title}</strong>
        <span>{hint}</span>
        {confirmAll && onConfirmAll && items.length > 1 && (
          <button className="secondary-action small" data-testid="security-confirm-group" disabled={busy} onClick={() => onConfirmAll(items)} type="button">{confirmAll}</button>
        )}
      </header>
      {items.map(item => (
        <PackRow busy={busy} item={item} key={item.sourceId} onConfirm={onConfirm} onRescan={onRescan} />
      ))}
    </section>
  );
}

/** One page for everything the safety check wants looked at, confirmed in one go. */
export function SecurityReviewCenter({
  focusId,
  items,
  onChanged,
  onClose
}: {
  /** Opened from one pack's row: that pack is unfolded and in view. */
  focusId: string;
  items: SecurityReviewItem[];
  onChanged: (items: SecurityReviewItem[]) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const groups = useMemo(
    () => ({
      updates: items.filter(item => item.pendingUpdate && item.pendingKind !== "rollback"),
      rollbacks: items.filter(item => item.pendingKind === "rollback"),
      held: items.filter(item => !item.pendingUpdate && item.status === "review" && !item.inGrace),
      refused: items.filter(item => item.status !== "review" && item.status !== "noted"),
      working: items.filter(item => item.status === "noted" || (item.status === "review" && item.inGrace))
    }),
    [items]
  );
  useEffect(() => {
    const pack = document.getElementById(`sec-pack-${focusId}`);
    if (!(pack instanceof HTMLDetailsElement)) return;
    pack.open = true;
    pack.scrollIntoView({ block: "start" });
    pack.querySelector("summary")?.focus();
  }, [focusId]);

  async function confirm(targets: SecurityReviewItem[]) {
    setBusy(true);
    setError("");
    try {
      const result = await skillApi.confirmSecurityReviews(targets.map(item => item.sourceId),
        Object.fromEntries(targets.filter(item => item.reviewToken).map(item => [item.sourceId, item.reviewToken])));
      onChanged(result.reviews);
    } catch (failure) {
      setError(skillHubErrorText(normalizeSkillHubError(failure), t));
      // An update can replace a report while this page is open: show what there is now.
      await skillApi.listSecurityReviews().then(onChanged, () => undefined);
    } finally {
      setBusy(false);
    }
  }

  async function rescan(item: SecurityReviewItem) {
    setBusy(true);
    setError("");
    try {
      await skillApi.rescanSourceSecurity(item.sourceId);
      onChanged(await skillApi.listSecurityReviews());
    } catch (failure) {
      setError(skillHubErrorText(normalizeSkillHubError(failure), t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      className="sec-center"
      footer={
        <button className="secondary-action" onClick={onClose} type="button">{t("common.close")}</button>
      }
      onClose={onClose}
      testId="security-center"
      title={t("sec.centerTitle")}
    >
      {items.length === 0 ? (
        <p className="dialog-text" data-testid="security-empty">{t("sec.empty")}</p>
      ) : (
        <p className="dialog-text">{t("sec.centerBody")}</p>
      )}
      {error && <p className="dialog-text sec-error" role="alert">{error}</p>}
      <PackGroup
        busy={busy}
        hint={t("sec.groupUpdatesHint")}
        confirmAll={t("sec.updateAll", { count: groups.updates.length })}
        items={groups.updates}
        onConfirm={item => void confirm([item])}
        onConfirmAll={all => void confirm(all)}
        onRescan={item => void rescan(item)}
        title={t("sec.groupUpdates", { count: groups.updates.length })}
      />
      <PackGroup
        busy={busy}
        hint={t("sec.groupRollbacksHint")}
        items={groups.rollbacks}
        onConfirm={item => void confirm([item])}
        onRescan={item => void rescan(item)}
        title={t("sec.groupRollbacks", { count: groups.rollbacks.length })}
      />
      <PackGroup
        busy={busy}
        hint={t("sec.groupHeldHint")}
        confirmAll={t("sec.useAll", { count: groups.held.length })}
        items={groups.held}
        onConfirm={item => void confirm([item])}
        onConfirmAll={all => void confirm(all)}
        onRescan={item => void rescan(item)}
        title={t("sec.groupHeld", { count: groups.held.length })}
      />
      <PackGroup
        busy={busy}
        hint={t("sec.groupRefusedHint")}
        items={groups.refused}
        onConfirm={item => void confirm([item])}
        onRescan={item => void rescan(item)}
        title={t("sec.groupRefused", { count: groups.refused.length })}
      />
      <PackGroup
        busy={busy}
        hint={t("sec.groupWorkingHint")}
        confirmAll={t("sec.seenAll", { count: groups.working.length })}
        items={groups.working}
        onConfirm={item => void confirm([item])}
        onConfirmAll={all => void confirm(all)}
        onRescan={item => void rescan(item)}
        title={t("sec.groupWorking", { count: groups.working.length })}
      />
    </Dialog>
  );
}

/** What the safety check found in one pack: the installed version, and whether another one waits. */
export function useSecurityReview(sourceId: string): {
  error: SkillHubError | null;
  item: SecurityReviewItem | null;
  loading: boolean;
  otherVersionWaits: boolean;
  reload: () => void;
} {
  const [loaded, setLoaded] = useState<{ error: SkillHubError | null; items: SecurityReviewItem[] } | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    setLoaded(null);
    skillApi
      .listSecurityReviews(sourceId)
      .then(items => {
        if (live) setLoaded({ error: null, items });
      })
      .catch(reason => {
        if (live) setLoaded({ error: normalizeSkillHubError(reason), items: [] });
      });
    return () => {
      live = false;
    };
  }, [sourceId, version]);
  return {
    error: loaded?.error ?? null,
    item: loaded?.items.find(item => !item.pendingUpdate) ?? null,
    loading: loaded === null,
    otherVersionWaits: loaded?.items.some(item => item.pendingUpdate) ?? false,
    reload: () => setVersion(current => current + 1)
  };
}
