// Prompt material in the skill drawer. A Prompt source is not an installed Skill: its
// single prompts are listed here to copy one at a time, and the person can turn on a
// generated entry to call them from an AI tool by name. A source with no recognisable
// prompts (a link list, a software project) gets neither; its documents can still be
// copied as a whole under 整份资料.
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../icons";
import { getLang, t } from "../i18n";
import { copyTextToClipboard, hasTauriRuntime, messageFromError, showUiToast } from "../appShared";
import { ToggleSwitch } from "../components/ui";
import { fillPrompt } from "../promptFill";
import * as skillApi from "../skillApi";
import type { PromptInvocationCard, PromptItem, PromptSourceItems } from "../types";

const TASK_COPY = {
  zh: { task: "本次任务", placeholder: "说明目标、材料与输出要求…", preview: "查看将复制的完整内容" },
  en: { task: "Your task", placeholder: "Goal, inputs, and expected output…", preview: "Preview copied instructions" },
  ko: { task: "이번 작업", placeholder: "목표, 자료와 출력 요구사항…", preview: "복사할 내용 보기" }
};

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function PromptEntrySwitch({ source, onChanged }: { source: PromptSourceItems; onChanged: (enabled: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const enabled = source.entryEnabled;
  const example = `/${source.entryName} ${source.items[0]?.id ?? ""}`.trimEnd();
  const toggle = async () => {
    setBusy(true);
    try {
      await skillApi.setPromptEntry(source.sourceId, !enabled);
      onChanged(!enabled);
    } catch (reason) {
      showUiToast(messageFromError(reason), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="prompt-call" data-testid="prompt-entry">
      <div className="prompt-call-head">
        <div>
          <strong>{t("prompt.callTitle")}</strong>
          <small>{enabled ? t("prompt.callOn") : t("prompt.callOff")}</small>
        </div>
        <ToggleSwitch
          busy={busy}
          disabled={busy}
          enabled={enabled}
          label={t("prompt.callTitle")}
          onClick={() => void toggle()}
          showLabel={false}
          testId="prompt-entry-switch"
        />
      </div>
      {enabled && (
        <div className="prompt-call-usage">
          <code>{example}</code>
          <button
            className="icon-action"
            aria-label={t("prompt.copyCommand")}
            onClick={() => void copyTextToClipboard(`/${source.entryName}`, t("prompt.commandCopied"))}
            title={t("prompt.copyCommand")}
            type="button"
          >
            <Icon name="copy" />
          </button>
        </div>
      )}
      {source.needsReview && (
        <p className="prompt-call-held"><Icon name="shield" /> {t("prompt.callHeld")}</p>
      )}
    </section>
  );
}

function PromptItemRow({ item, sourceId, open, onToggle }: {
  item: PromptItem;
  sourceId: string;
  open: boolean;
  onToggle: () => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || text !== null) return;
    let cancelled = false;
    skillApi.readPromptItem(sourceId, item.id)
      .then(result => { if (!cancelled) setText(result); })
      .catch(reason => { if (!cancelled) setError(messageFromError(reason)); });
    return () => { cancelled = true; };
  }, [open, text, sourceId, item.id]);

  const copyNow = async () => {
    try {
      const current = await skillApi.readPromptItem(sourceId, item.id);
      await copyTextToClipboard(fillPrompt(current, input).text, t("prompt.copied", { title: item.title }));
    } catch (reason) {
      showUiToast(messageFromError(reason), "error");
    }
  };
  const filled = text === null ? null : fillPrompt(text, input);

  return (
    <li className={`prompt-item${open ? " is-open" : ""}`} data-testid={`prompt-item-${item.id}`}>
      <div className="prompt-item-row">
        <button aria-expanded={open} className="prompt-item-title" onClick={onToggle} type="button">
          <strong>{item.title}</strong>
          {!open && <small>{item.preview}</small>}
        </button>
        <button className="ghost-action small" data-testid={`prompt-copy-${item.id}`} onClick={() => void copyNow()} type="button">
          <Icon name="copy" /> {t("prompt.copy")}
        </button>
      </div>
      {open && (
        <div className="prompt-item-detail">
          <label>
            <span>{t("prompt.input")}</span>
            <textarea onChange={event => setInput(event.target.value)} placeholder={t("prompt.inputHint")} value={input} />
          </label>
          {error && <p className="drawer-notice problem">{error}</p>}
          {filled && <pre>{filled.text}</pre>}
        </div>
      )}
    </li>
  );
}

function PromptItems({ initialItem, source }: { initialItem: string; source: PromptSourceItems }) {
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState(initialItem);
  const list = useRef<HTMLUListElement | null>(null);
  useEffect(() => {
    const opened = list.current?.querySelector<HTMLElement>(".is-open");
    opened?.scrollIntoView({ block: "nearest" });
    opened?.querySelector<HTMLElement>(".prompt-item-title")?.focus({ preventScroll: true });
  }, []);
  const visible = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return source.items;
    return source.items.filter(item => {
      const haystack = `${item.title} ${item.id} ${item.preview}`.toLowerCase();
      return words.every(word => haystack.includes(word));
    });
  }, [query, source.items]);
  return (
    <section className="drawer-block prompt-items" data-testid="prompt-items">
      <input
        aria-label={t("prompt.search", { n: source.items.length })}
        onChange={event => setQuery(event.target.value)}
        placeholder={t("prompt.search", { n: source.items.length })}
        type="search"
        value={query}
      />
      {visible.length === 0 ? (
        <p className="muted">{t("prompt.noMatch")}</p>
      ) : (
        <ul ref={list}>
          {visible.map(item => (
            <PromptItemRow
              item={item}
              key={item.id}
              onToggle={() => setOpenId(current => (current === item.id ? "" : item.id))}
              open={openId === item.id}
              sourceId={source.sourceId}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function WholeMaterial({ sourceId }: { sourceId: string }) {
  const [card, setCard] = useState<PromptInvocationCard | null>(null);
  const [error, setError] = useState("");
  const [task, setTask] = useState("");
  const words = TASK_COPY[getLang()] ?? TASK_COPY.zh;

  useEffect(() => {
    let cancelled = false;
    setCard(null);
    setError("");
    invoke<PromptInvocationCard>("load_prompt_invocation", { sourceId })
      .then(result => { if (!cancelled) setCard(result); })
      .catch(reason => { if (!cancelled) setError(messageFromError(reason)); });
    return () => { cancelled = true; };
  }, [sourceId]);

  if (error) return <p className="drawer-notice problem">{t("lib.promptLoadFailed", { message: error })}</p>;
  if (!card) return <p className="muted">{t("lib.promptPreparing")}</p>;

  const invocationText = task.trim() ? `${card.copyText}\n\n## ${words.task}\n${task.trim()}` : card.copyText;
  const openFolder = async () => {
    try {
      await invoke("open_prompt_source_folder", { sourceId: card.sourceId });
      showUiToast(t("lib.promptOpened"), "ok");
    } catch (reason) {
      showUiToast(t("lib.promptOpenFailed", { message: messageFromError(reason) }), "error");
    }
  };

  return (
    <>
      <section className="drawer-notice">
        <Icon name="info" />
        <div><span>{t("lib.promptMethodBody")}</span></div>
      </section>
      <section className={`drawer-notice${card.workspaceComplete ? "" : " warn"}`}>
        <Icon name={card.workspaceComplete ? "shield" : "alert"} />
        <div>
          <strong>{card.workspaceComplete ? t("lib.promptWorkspaceComplete") : t("lib.promptWorkspaceIncomplete")}</strong>
          {!card.workspaceComplete && <span>{t("lib.promptReadd")}</span>}
        </div>
      </section>

      {card.hosts.length > 0 && (
        <section className="drawer-block">
          <h4>{t("lib.promptHosts")}</h4>
          <ul className="prompt-list">
            {card.hosts.map(host => (
              <li key={host.id}>
                <i className={`prompt-dot ${host.deliveryStatus === "copy-paste-ready" ? "ok" : "warn"}`} aria-hidden="true" />
                <strong>{host.name}</strong>
                <small>{host.deliveryStatus === "copy-paste-ready" ? t("lib.promptHostReady") : t("lib.promptHostNotReady")}</small>
              </li>
            ))}
          </ul>
        </section>
      )}

      {card.assets.length > 0 && (
        <section className="drawer-block">
          <h4>{t("lib.promptAssets")}</h4>
          <ul className="prompt-list">
            {card.assets.map(asset => (
              <li key={asset.relativePath}>
                <Icon name="list" />
                <strong title={asset.relativePath}>{asset.name}</strong>
                <small>{formatSize(asset.bytes)} · {asset.included ? t("lib.promptIncluded") : t("lib.promptReference")}</small>
              </li>
            ))}
          </ul>
        </section>
      )}

      {card.warnings.length > 0 && (
        <ul className="prompt-warnings">{card.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
      )}

      <section className="prompt-compose">
        <label htmlFor={`prompt-task-${card.sourceId}`}>{words.task}</label>
        <textarea id={`prompt-task-${card.sourceId}`} onChange={event => setTask(event.target.value)} placeholder={words.placeholder} value={task} />
        <details><summary>{words.preview}</summary><pre>{invocationText}</pre></details>
      </section>

      <div className="prompt-actions">
        <button className="primary-action" data-testid="prompt-copy" onClick={() => void copyTextToClipboard(invocationText, t("lib.promptCopied"))} type="button">
          <Icon name="copy" /> {t("lib.promptCopy")}
        </button>
        <button className="secondary-action" onClick={() => void openFolder()} type="button">
          <Icon name="folder" /> {t("lib.promptOpenFolder")}
        </button>
      </div>
    </>
  );
}

export function PromptPanel({ initialItem = "", sourceId }: { initialItem?: string; sourceId: string }) {
  const runtimeAvailable = hasTauriRuntime();
  const [source, setSource] = useState<PromptSourceItems | null | undefined>(undefined);

  useEffect(() => {
    if (!runtimeAvailable) return;
    let cancelled = false;
    setSource(undefined);
    skillApi.listPromptItems()
      .then(list => { if (!cancelled) setSource(list.find(item => item.sourceId === sourceId) ?? null); })
      .catch(() => { if (!cancelled) setSource(null); });
    return () => { cancelled = true; };
  }, [sourceId, runtimeAvailable]);

  if (!runtimeAvailable) {
    return (
      <section className="drawer-notice" data-testid="prompt-panel">
        <Icon name="info" />
        <div>
          <strong>{t("lib.promptNotSkill")}</strong>
          <span>{t("lib.promptMethodBody")}</span>
        </div>
      </section>
    );
  }
  if (source === undefined) return <p className="muted">{t("lib.promptPreparing")}</p>;

  const hasItems = Boolean(source && source.items.length > 0);
  return (
    <div className="prompt-panel" data-testid="prompt-panel">
      {source && hasItems ? (
        <>
          <PromptEntrySwitch
            onChanged={enabled => setSource(current => (current ? { ...current, entryEnabled: enabled } : current))}
            source={source}
          />
          <PromptItems initialItem={initialItem} source={source} />
          <details className="prompt-whole">
            <summary>{t("prompt.whole")}</summary>
            <WholeMaterial sourceId={sourceId} />
          </details>
        </>
      ) : (
        <>
          <section className="drawer-notice">
            <Icon name="info" />
            <div>
              <strong>{t("prompt.noneTitle")}</strong>
              <span>{t("prompt.none")}</span>
            </div>
          </section>
          <WholeMaterial sourceId={sourceId} />
        </>
      )}
    </div>
  );
}
