// Ctrl+Shift+P: every single prompt in the library, a few keystrokes from the clipboard.
// Copies only the chosen prompt, read again from its source at that moment.
import { isImeComposing } from "../keyboard";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import { copyTextToClipboard, messageFromError, showUiToast } from "../appShared";
import { Dialog } from "../components/ui";
import * as skillApi from "../skillApi";
import "./library.css";
import type { PromptItem, PromptSourceItems } from "../types";

type Row = { source: PromptSourceItems; item: PromptItem; haystack: string };

export function PromptPalette({ onClose, onOpenSource }: {
  onClose: () => void;
  onOpenSource: (sourceId: string, itemId: string) => void;
}) {
  const [sources, setSources] = useState<PromptSourceItems[] | null>(null);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const listRef = useRef<HTMLUListElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    skillApi.listPromptItems()
      .then(list => { if (!cancelled) setSources(list); })
      .catch(reason => {
        if (cancelled) return;
        setSources([]);
        showUiToast(messageFromError(reason), "error");
      });
    return () => { cancelled = true; };
  }, []);

  const rows = useMemo<Row[]>(() => {
    const all = (sources ?? []).flatMap(source => source.items.map(item => ({
      source,
      item,
      haystack: `${item.title} ${item.id} ${source.sourceName} ${item.preview}`.toLowerCase()
    })));
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return words.length === 0 ? all : all.filter(row => words.every(word => row.haystack.includes(word)));
  }, [sources, query]);

  useEffect(() => { setCursor(0); }, [query]);
  useEffect(() => {
    listRef.current?.querySelector(".is-current")?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const copy = async (row: Row | undefined) => {
    if (!row) return;
    try {
      const text = await skillApi.readPromptItem(row.source.sourceId, row.item.id);
      await copyTextToClipboard(text, t("prompt.copied", { title: row.item.title }));
      onClose();
    } catch (reason) {
      showUiToast(messageFromError(reason), "error");
    }
  };

  return (
    <Dialog
      className="prompt-palette"
      footer={<small className="prompt-palette-hint">{t("prompt.palette.hint")}</small>}
      onClose={onClose}
      testId="prompt-palette"
      title={t("prompt.palette.title")}
    >
      <input
        aria-label={t("prompt.palette.placeholder")}
        data-autofocus=""
        data-testid="prompt-palette-input"
        onChange={event => setQuery(event.target.value)}
        onKeyDown={event => {
          if (isImeComposing(event.nativeEvent)) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setCursor(value => Math.min(value + 1, rows.length - 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setCursor(value => Math.max(value - 1, 0));
          } else if (event.key === "Enter") {
            event.preventDefault();
            void copy(rows[cursor]);
          }
        }}
        placeholder={t("prompt.palette.placeholder")}
        type="search"
        value={query}
      />
      {sources === null ? (
        <p className="muted">{t("lib.promptPreparing")}</p>
      ) : rows.length === 0 ? (
        <p className="muted">{sources.some(source => source.items.length > 0) ? t("prompt.noMatch") : t("prompt.palette.none")}</p>
      ) : (
        <ul ref={listRef}>
          {rows.map((row, index) => (
            <li className={index === cursor ? "is-current" : ""} key={`${row.source.sourceId}:${row.item.id}`}>
              <button
                className="prompt-palette-row"
                data-testid={`prompt-palette-row-${row.item.id}`}
                onClick={() => void copy(row)}
                onMouseMove={() => setCursor(index)}
                type="button"
              >
                <span>
                  <strong>{row.item.title}</strong>
                  <small>{row.source.sourceName}</small>
                </span>
                <em>{row.item.preview}</em>
                {row.source.needsReview && <i className="chip chip-warn">{t("prompt.palette.held")}</i>}
              </button>
              <button
                aria-label={`${t("prompt.palette.open")} · ${row.item.title}`}
                className="icon-action"
                onClick={() => { onOpenSource(row.source.sourceId, row.item.id); onClose(); }}
                title={t("prompt.palette.open")}
                type="button"
              >
                <Icon name="chevron" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
