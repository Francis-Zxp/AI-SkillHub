// Home page (skills contract §6.2): four clickable numbers, the first-run or "new tool"
// card, the 添加 box, and the islands / star map as an optional visual layer.
// App owns the state; never import from App.tsx here.
import {
  type CSSProperties,
  Suspense,
  type PointerEvent,
  lazy,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { Icon } from "../icons";
import { CountUp, ParticleField } from "../effects";
import { getLang, t } from "../i18n";
import { localizedSkillDescription } from "../localizedDescriptions";
import { deliveryJobBusy } from "../deliveryView";
import { buildLibraryRows, rowSkillsInFolder, type SkillCounts } from "../skillCounts";
import type { LegacySnapshot, LegacySummary, SkillAgent, SkillCard, SkillDeliveryState, SourceCard } from "../types";
import {
  type ThemeName,
  type SkyPhase,
  isAtlasTheme,
  atlasThemeVisual,
  normalizeLookup,
  isRouterHubSkill,
  inferCategoryIds,
  displayCategoryName
} from "../appShared";
import { SegmentedToggle, Metric } from "../components/ui";
import { AgentGlyph } from "../components/shell";
import "./home.css";

const SkillArchipelago = lazy(() => import("../SkillArchipelago").then(module => ({ default: module.SkillArchipelago })));
const SkillUniverse = lazy(() => import("../SkillUniverse").then(module => ({ default: module.SkillUniverse })));

type HomeVisual = "islands" | "universe" | "summary";

const ATLAS_INTRO_VISIBILITY_KEY = "ai-skillhub-atlas-intro-visible";

/* =============================================================
   Home
   ============================================================= */

export function Dashboard({
  problems,
  counts,
  delivery,
  dismissedAgentIds,
  homeVisual,
  immersive,
  loading,
  mcpCount,
  onAdd,
  onChangeHomeVisual,
  onCopySkill,
  onOpenAgents,
  onOpenFolder,
  onOpenLibrary,
  onOpenMcp,
  onOpenOnboarding,
  onOpenProblems,
  onOpenSkill,
  onOpenSource,
  onTakeover,
  onToggleImmersive,
  sceneSuspended,
  snapshot,
  summary,
  theme
}: {
  counts: SkillCounts;
  delivery: SkillDeliveryState | null;
  /** Tools the "发现 {tool}" tile no longer offers (不再提示, or takeover turned off on purpose). */
  dismissedAgentIds: readonly string[];
  homeVisual: HomeVisual;
  immersive: boolean;
  loading: boolean;
  mcpCount: number | null;
  /** Opens the + 添加 sheet, pre-filled with text typed or pasted into the home box. */
  onAdd: (text?: string) => void;
  onChangeHomeVisual: (value: HomeVisual) => void;
  onCopySkill: (skill: SkillCard) => void;
  onOpenAgents: () => void;
  onOpenFolder: (folderId: string) => void;
  onOpenLibrary: () => void;
  onOpenMcp: () => void;
  onOpenOnboarding: () => void;
  onOpenProblems: () => void;
  /** Packs with something to settle that the sync itself does not report. */
  problems: number;
  onOpenSkill: (skill: SkillCard) => void;
  onOpenSource: (source: SourceCard) => void;
  /** The "发现 {tool}" tile: App asks first (folder, experimental warning, 不再提示). */
  onTakeover: (agent: SkillAgent) => void;
  onToggleImmersive: () => void;
  /** The window has been hidden for a while: the 3D scene unmounts to release GPU memory. */
  sceneSuspended: boolean;
  snapshot: LegacySnapshot | null;
  summary: LegacySummary;
  theme: ThemeName;
}) {
  const [atlasIntroVisible, setAtlasIntroVisible] = useState(() => {
    try {
      return window.localStorage.getItem(ATLAS_INTRO_VISIBILITY_KEY) !== "false";
    } catch {
      return true;
    }
  });
  const viewRef = useRef<HTMLDivElement | null>(null);
  const touchbarRef = useRef<HTMLElement | null>(null);
  useTouchbarReserve(viewRef, touchbarRef);
  const agents = delivery?.agents ?? [];
  const installedDeliverable = agents.filter(agent => agent.installed && agent.canDeliver);
  const taken = installedDeliverable.filter(agent => agent.takeover).length;
  const syncing = deliveryJobBusy(delivery);
  const discovered = agents.filter(agent => agent.statusWord === "available" && !dismissedAgentIds.includes(agent.id));
  const onboardingPending = delivery?.onboarding === "pending";
  const atlasMode = isAtlasTheme(theme);
  const atlasVisual = atlasThemeVisual(theme);
  const sceneVisual: HomeVisual | "none" = atlasMode && !sceneSuspended ? homeVisual : "none";
  const toggleAtlasIntro = () => {
    const next = !atlasIntroVisible;
    setAtlasIntroVisible(next);
    try {
      window.localStorage.setItem(ATLAS_INTRO_VISIBILITY_KEY, String(next));
    } catch {
      // The visual preference can remain session-only when storage is unavailable.
    }
  };

  const sceneSwitch = (
    <div className="home-visual-switch" aria-label={t("v33.homeScene")}>
      <SegmentedToggle
        label={t("v33.homeScene")}
        onChange={onChangeHomeVisual}
        options={[
          { value: "islands", label: t("v33.sceneIslands") },
          { value: "universe", label: t("v33.sceneStars") },
          { value: "summary", label: t("v33.sceneSummary") }
        ]}
        value={homeVisual}
      />
    </div>
  );

  // 3.2.x layout: the scene fills the page and the four numbers sit in the bar along the bottom,
  // so nothing covers the islands, the star map or the summary on any window shape.
  return (
    <div className="view dashboard-view home-v33" ref={viewRef}>
      <section className={`dashboard-hero glow-card${sceneVisual === "summary" ? " summary-home" : ""}${atlasMode && (!atlasIntroVisible || sceneVisual !== "universe") ? " intro-collapsed" : ""}${sceneVisual === "islands" ? " islands-home" : " universe-home"}`}>
        {sceneVisual === "islands" && (
          <Suspense fallback={<p role="status">{t("dash.loadingIndex")}</p>}>
            <SkillArchipelago visible centered lightTheme={isLightTheme(theme)} phase={theme.startsWith("sky-") ? (theme.slice(4) as SkyPhase) : isLightTheme(theme) ? "noon" : "night"} tone="mist" onOpenSkill={onOpenSkill} onOpenSource={onOpenSource} onOpenFolder={onOpenFolder} onAdd={() => onAdd()} snapshot={snapshot} />
          </Suspense>
        )}
        {sceneVisual === "universe" && (
          <Suspense fallback={<p role="status">{t("dash.loadingIndex")}</p>}>
            <SkillUniverse
              visible
              centered={!atlasIntroVisible}
              lightTheme={isLightTheme(theme)}
              onOpenSkill={onOpenSkill}
              onOpenSource={onOpenSource}
              snapshot={snapshot}
              tone={
                theme.startsWith("sky-")
                  ? "sky"
                  : theme === "nocturne"
                  ? "prism"
                  : theme === "parchment"
                    ? "parchment"
                    : theme === "atlas-light" || theme === "atlas-legacy-light"
                      ? "mist"
                      : "biolume"
              }
            />
          </Suspense>
        )}
        {sceneVisual === "summary" && (
          <div className="home-summary-scene" data-testid="home-summary">
            <SkillShowcase loading={loading} onCopySkill={onCopySkill} onOpenLibrary={onOpenLibrary} snapshot={snapshot} />
          </div>
        )}
        {!atlasMode && (
          <ParticleField
            accent={atlasVisual.accent}
            mode="ambient"
            palette={atlasVisual.palette}
            sourceCount={summary.sources}
            skillCount={summary.skills}
          />
        )}
        {atlasMode && sceneSwitch}
        {atlasMode && sceneVisual !== "summary" && (
          <button
            aria-pressed={immersive}
            className="atlas-immersive-toggle"
            onClick={onToggleImmersive}
            title={immersive ? t("atlas.exitImmersive") : t("atlas.enterImmersive")}
            type="button"
          >
            <Icon name={immersive ? "exitFullscreen" : "fullscreen"} />
            <span>{immersive ? t("atlas.exitImmersive") : t("atlas.enterImmersive")}</span>
          </button>
        )}
        {atlasMode && sceneVisual === "universe" && (
          <button
            aria-pressed={!atlasIntroVisible}
            className="atlas-intro-toggle"
            onClick={toggleAtlasIntro}
            title={atlasIntroVisible ? t("atlas.hideIntro") : t("atlas.showIntro")}
            type="button"
          >
            <Icon name="info" />
            <span>{atlasIntroVisible ? t("atlas.hideIntro") : t("atlas.showIntro")}</span>
          </button>
        )}
        <div aria-hidden={atlasMode && (!atlasIntroVisible || sceneVisual !== "universe")} className="dashboard-hero-inner">
          <div className="atlas-hero-copy">
            <h2>{atlasMode ? t("atlas.heroTitle") : t("dash.title")}</h2>
            <p>{atlasMode ? t("v33.heroSubtitle", { skills: counts.skills, packs: counts.packs }) : t("dash.subtitle")}</p>
          </div>
        </div>
      </section>

      <section className={`metric-grid${atlasMode ? " atlas-touchbar" : ""}`} aria-label={t("v33.homeMetrics")} data-testid="home-touchbar" ref={touchbarRef}>
        <Metric
          icon="agent"
          label={t("v33.metricAgents")}
          onClick={onOpenAgents}
          suffix={`/${installedDeliverable.length}`}
          testId="home-metric-agents"
          tone="amber"
          trend={installedDeliverable.length === 0 ? t("v33.metricAgentsNone") : t("v33.metricAgentsTrend")}
          value={taken}
        />
        <Metric
          icon="sparkle"
          label={t("v33.metricSkills")}
          onClick={onOpenLibrary}
          testId="home-metric-skills"
          tone="violet"
          trend={counts.updateRows > 0 ? t("v33.metricSkillsUpdates", { n: counts.updateRows }) : t("v33.metricSkillsPacks", { n: counts.packs })}
          value={counts.skills}
        />
        <Metric
          icon="plug"
          label={t("v33.metricMcp")}
          onClick={onOpenMcp}
          testId="home-metric-mcp"
          tone="indigo"
          trend={mcpCount === null ? t("v33.metricMcpOpen") : t("v33.metricMcpTrend")}
          value={mcpCount ?? 0}
        />
        <Metric
          icon="alert"
          label={t("v33.metricProblems")}
          onClick={onOpenProblems}
          testId="home-metric-problems"
          tone={problems > 0 && !syncing ? "rose metric-alert" : "rose"}
          trend={syncing ? t("sync.busy") : problems > 0 ? t("v33.metricProblemsTrend") : t("v33.metricProblemsNone")}
          value={problems}
        />
        {atlasMode && (
          <div className="atlas-touchbar-actions">
            {onboardingPending ? (
              <button data-testid="home-first-run-card" onClick={onOpenOnboarding} title={t("v33.firstRunBody")} type="button">
                <Icon name="sparkle" />
                <span>{t("v33.firstRunAction")}</span>
              </button>
            ) : discovered.length > 0 ? (
              <button
                data-testid="home-discover-card"
                onClick={() => onTakeover(discovered[0])}
                title={discovered[0].experimental ? t("v33.experimentalShort") : t("v33.discoverBody")}
                type="button"
              >
                <AgentGlyph agentId={discovered[0].id} name={discovered[0].name} size="sm" />
                <span>{t("v33.discoverOne", { name: discovered[0].name })}</span>
              </button>
            ) : null}
            <button data-testid="home-add-button" onClick={() => onAdd()} title={t("v33.addPlaceholder")} type="button">
              <Icon name="add" />
              <span>{t("v33.add")}</span>
            </button>
          </div>
        )}
      </section>

      {!atlasMode && (
        <SkillShowcase
          loading={loading}
          onCopySkill={onCopySkill}
          onOpenLibrary={onOpenLibrary}
          snapshot={snapshot}
        />
      )}
    </div>
  );
}

/**
 * The bottom bar wraps onto two rows in narrow windows (and grows with the text size), so the
 * scene's own bottom elements (the islands' caption and credits, category navigation, the
 * summary card) are placed from its measured height, published as --touchbar-reserve.
 */
function useTouchbarReserve(viewRef: React.RefObject<HTMLDivElement | null>, barRef: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const view = viewRef.current;
    const bar = barRef.current;
    if (!view || !bar) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const reserve = Math.round(view.getBoundingClientRect().bottom - bar.getBoundingClientRect().top);
      if (reserve > 0) view.style.setProperty("--touchbar-reserve", `${reserve}px`);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };
    measure();
    const observer = new ResizeObserver(schedule);
    observer.observe(bar);
    observer.observe(view);
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [viewRef, barRef]);
}

/* =============================================================
   Skill showcase — the "wow" surface for installed skills
   ============================================================= */

function SkillShowcase({
  loading,
  onCopySkill,
  onOpenLibrary,
  snapshot
}: {
  loading: boolean;
  onCopySkill: (skill: SkillCard) => void;
  onOpenLibrary: () => void;
  snapshot: LegacySnapshot | null;
}) {
  // The same skills the library and the bottom bar count: a pack's generated entry is not one.
  const skills = useMemo(() => buildLibraryRows(snapshot).flatMap(row => rowSkillsInFolder(row, undefined)), [snapshot]);
  const sources = snapshot?.sources ?? [];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const graphRef = useRef<SkillGraphRuntime | null>(null);
  // The language is a dependency: category names in the legend and canvas are translated (bug #3).
  const lang = getLang();
  const graphData = useMemo(() => buildSkillGraphData(skills, sources), [skills, sources, lang]);
  const categoryLegend = useMemo(() => buildConstellationLegend(skills, sources), [skills, sources, lang]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;

    const context = canvas.getContext("2d");
    if (!context) return;

    const runtime: SkillGraphRuntime = {
      dragStartX: 0,
      dragStartY: 0,
      dragged: false,
      dragging: false,
      hitNodes: [],
      hoverId: "",
      panX: 0,
      panY: 0,
      pointerX: 0,
      pointerY: 0,
      requestDraw: () => undefined
    };
    graphRef.current = runtime;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let frameTimer = 0;
    let lastDrawAt = 0;
    let ambientUntil = performance.now() + 2400;
    let disposed = false;
    let pageVisible = !document.hidden;
    let focused = document.hasFocus();
    let intersecting = host.getClientRects().length > 0;

    const cancelScheduledDraw = () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(frameTimer);
      frame = 0;
      frameTimer = 0;
    };

    const canRender = () => !disposed && pageVisible && intersecting;

    const scheduleDraw = (urgent = false) => {
      if (!canRender() || frame || (!focused && !urgent)) return;
      if (!urgent && performance.now() >= ambientUntil) return;
      if (frameTimer) {
        if (!urgent) return;
        window.clearTimeout(frameTimer);
        frameTimer = 0;
      }
      const wait = urgent ? 0 : Math.max(0, 160 - (performance.now() - lastDrawAt));
      if (wait <= 1) {
        frame = window.requestAnimationFrame(draw);
        return;
      }
      frameTimer = window.setTimeout(() => {
        frameTimer = 0;
        if (canRender() && focused) frame = window.requestAnimationFrame(draw);
      }, wait);
    };

    const resizeCanvas = () => {
      const rect = host.getBoundingClientRect();
      const pixelBudgetScale = Math.sqrt(1_700_000 / Math.max(1, rect.width * rect.height));
      const ratio = Math.min(window.devicePixelRatio || 1, 2, pixelBudgetScale);
      canvas.width = Math.max(1, Math.floor(rect.width * ratio));
      canvas.height = Math.max(1, Math.floor(rect.height * ratio));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      scheduleDraw(true);
    };

    const draw = (time: number) => {
      frame = 0;
      if (!canRender()) return;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      context.clearRect(0, 0, width, height);
      drawSkillGraph(context, graphData, runtime, width, height, reducedMotion || !focused ? 0 : time);
      lastDrawAt = time;
      if (!reducedMotion && focused) scheduleDraw();
    };
    runtime.requestDraw = () => scheduleDraw(true);

    const onVisibility = () => {
      pageVisible = !document.hidden;
      cancelScheduledDraw();
      if (pageVisible) scheduleDraw(true);
    };

    const onFocus = () => {
      focused = true;
      ambientUntil = performance.now() + 800;
      lastDrawAt = 0;
      scheduleDraw(true);
    };

    const onBlur = () => {
      focused = false;
      cancelScheduledDraw();
    };

    const observer = new ResizeObserver(resizeCanvas);
    observer.observe(host);
    const intersectionObserver = new IntersectionObserver(entries => {
      intersecting = entries.some(entry => entry.isIntersecting);
      cancelScheduledDraw();
      if (intersecting) scheduleDraw(true);
    });
    intersectionObserver.observe(host);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    resizeCanvas();
    scheduleDraw(true);

    return () => {
      disposed = true;
      observer.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      cancelScheduledDraw();
      if (graphRef.current === runtime) graphRef.current = null;
    };
  }, [graphData]);

  const updateGraphHover = (event: PointerEvent<HTMLCanvasElement>) => {
    const runtime = graphRef.current;
    const canvas = canvasRef.current;
    if (!runtime || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    runtime.pointerX = event.clientX - rect.left;
    runtime.pointerY = event.clientY - rect.top;
    if (runtime.dragging) {
      runtime.panX += event.movementX;
      runtime.panY += event.movementY;
      if (Math.abs(runtime.pointerX - runtime.dragStartX) + Math.abs(runtime.pointerY - runtime.dragStartY) > 4) {
        runtime.dragged = true;
      }
      canvas.style.cursor = "grabbing";
      runtime.requestDraw();
      return;
    }
    const hovered = findGraphHit(runtime, runtime.pointerX, runtime.pointerY);
    runtime.hoverId = hovered?.id ?? "";
    canvas.style.cursor = hovered?.skill ? "copy" : hovered?.kind === "source" ? "pointer" : "grab";
    runtime.requestDraw();
  };

  const startGraphDrag = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    const runtime = graphRef.current;
    const canvas = canvasRef.current;
    if (!runtime || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    runtime.pointerX = event.clientX - rect.left;
    runtime.pointerY = event.clientY - rect.top;
    runtime.dragStartX = runtime.pointerX;
    runtime.dragStartY = runtime.pointerY;
    runtime.dragged = false;
    runtime.dragging = true;
    canvas.style.cursor = "grabbing";
    runtime.requestDraw();
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const endGraphDrag = (event: PointerEvent<HTMLCanvasElement>) => {
    const runtime = graphRef.current;
    const canvas = canvasRef.current;
    if (!runtime || !canvas) return;
    const hovered = findGraphHit(runtime, runtime.pointerX, runtime.pointerY);
    const wasDragged = runtime.dragged;
    runtime.dragging = false;
    runtime.dragged = false;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    canvas.style.cursor = hovered?.skill ? "copy" : hovered?.kind === "source" ? "pointer" : "grab";
    runtime.requestDraw();
    if (wasDragged || !hovered) return;
    if (hovered.skill) onCopySkill(hovered.skill);
    else if (hovered.kind === "source") onOpenLibrary();
  };

  return (
    <section className="skill-showcase glow-card">
      <header className="panel-head">
        <div>
          <span className="eyebrow"><Icon name="sparkle" /> {t("showcase.eyebrow")}</span>
          <h3>{t("showcase.title")}</h3>
          <p>{t("showcase.subtitle", { n: skills.length })}</p>
        </div>
        <button className="ghost-action" onClick={onOpenLibrary} type="button">
          <Icon name="library" /> <CountUp value={skills.length} />
        </button>
      </header>
      {loading && skills.length === 0 ? (
        <p className="skill-showcase-empty">{t("showcase.empty")}</p>
      ) : (
        <div className="skill-graph">
          <canvas
            aria-label={t("showcase.subtitle", { n: skills.length })}
            className="skill-graph-canvas"
            onPointerCancel={endGraphDrag}
            onPointerDown={startGraphDrag}
            onPointerLeave={updateGraphHover}
            onPointerMove={updateGraphHover}
            onPointerUp={endGraphDrag}
            ref={canvasRef}
            role="img"
          />
          <div className="skill-graph-meta" aria-hidden="true">
            <strong><CountUp value={skills.length} /></strong>
            <span>{t("showcase.nodes")}</span>
          </div>
          <div className="skill-graph-legend" aria-label={t("showcase.legend")}>
            {categoryLegend.map(item => (
              <span key={item.category} style={{ "--node-hue": `${item.hue}` } as CSSProperties}>
                <i />
                {item.label}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function isLightTheme(theme: ThemeName): boolean {
  return (
    theme === "sky-dawn" ||
    theme === "sky-noon" ||
    theme === "sky-golden" ||
    theme === "parchment" ||
    theme === "atlas-light" ||
    theme === "atlas-legacy-light"
  );
}

function clampNumber(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function skillVisualCategory(skill: SkillCard) {
  const raw = normalizeLookup(skill.category || "");
  if (raw && !["auto", "general", "local"].includes(raw)) return raw;
  const inferred = inferCategoryIds(
    [skill.name, skill.source, skill.description, skill.tags.join(" ")].filter(Boolean).join(" ")
  );
  return inferred[0] ?? "general";
}

type SkillGraphNodeKind = "source" | "skill";
type SkillGraphNode = {
  category: string;
  enabled: boolean;
  groupIndex: number;
  hue: number;
  id: string;
  itemCount: number;
  itemIndex: number;
  kind: SkillGraphNodeKind;
  label: string;
  parentIndex: number;
  router: boolean;
  seed: number;
  skill?: SkillCard;
  source?: SourceCard;
};
type SkillGraphEdge = { hue: number; sourceIndex: number; targetIndex: number };
type SkillGraphData = { edges: SkillGraphEdge[]; nodes: SkillGraphNode[]; sourceCount: number };
type SkillGraphHitNode = SkillGraphNode & { radius: number; screenX: number; screenY: number };
type SkillGraphRuntime = {
  dragged: boolean;
  dragging: boolean;
  dragStartX: number;
  dragStartY: number;
  hitNodes: SkillGraphHitNode[];
  hoverId: string;
  panX: number;
  panY: number;
  pointerX: number;
  pointerY: number;
  requestDraw: () => void;
};

function buildSkillGraphData(skills: SkillCard[], sources: SourceCard[]): SkillGraphData {
  const sourceCategories = buildSourceCategoryLookup(sources);
  const groups = new Map<string, SkillCard[]>();
  for (const skill of skills) {
    const category = skillGraphCategory(skill, sourceCategories);
    groups.set(category, [...(groups.get(category) ?? []), skill]);
  }

  const orderedGroups = [...groups.entries()]
    .map(([category, bucket]) => ({
      category,
      id: `category-${normalizeLookup(category)}`,
      label: displayCategoryName(category),
      skills: bucket.sort((left, right) => left.name.localeCompare(right.name))
    }))
    .sort((left, right) => right.skills.length - left.skills.length || left.label.localeCompare(right.label));

  const nodes: SkillGraphNode[] = [];
  orderedGroups.forEach((group, groupIndex) => {
    const category = group.category || "general";
    const sourceIndex = nodes.length;
    nodes.push({
      category,
      enabled: true,
      groupIndex,
      hue: skillCategoryHue(category),
      id: `source-${group.id}`,
      itemCount: group.skills.length,
      itemIndex: groupIndex,
      kind: "source",
      label: group.label,
      parentIndex: -1,
      router: false,
      seed: stableSkillHash(group.id)
    });
    group.skills.forEach((skill, itemIndex) => {
      const skillCategory = skillVisualCategory(skill);
      nodes.push({
        category: skillCategory,
        enabled: skill.enabled,
        groupIndex,
        hue: skillCategoryHue(skillCategory),
        id: `skill-${skillGraphSkillId(skill)}`,
        itemCount: group.skills.length,
        itemIndex,
        kind: "skill",
        label: skill.name,
        parentIndex: sourceIndex,
        router: isRouterHubSkill(skill),
        seed: stableSkillHash(`${skill.folderName}:${skill.relativePath}:${itemIndex}`),
        skill
      });
    });
  });

  return { edges: [], nodes, sourceCount: orderedGroups.length };
}

function skillGraphSkillId(skill: SkillCard) {
  return `${skill.folderName}::${skill.relativePath || skill.name}`;
}

function buildSourceCategoryLookup(sources: SourceCard[]) {
  const sourceCategories = new Map<string, string>();
  for (const source of sources) {
    const category = source.categoryId || "general";
    sourceCategories.set(normalizeLookup(source.name), category);
    const sourceUrlName = normalizeLookup((source.url.split("/").pop() ?? "").replace(/\.git$/i, ""));
    if (sourceUrlName) sourceCategories.set(sourceUrlName, category);
  }
  return sourceCategories;
}

function skillGraphCategory(skill: SkillCard, sourceCategories: Map<string, string>) {
  const sourceCategory = sourceCategories.get(normalizeLookup(skill.source));
  return sourceCategory && sourceCategory !== "auto" ? sourceCategory : skillVisualCategory(skill);
}

function drawSkillGraph(
  context: CanvasRenderingContext2D,
  graph: SkillGraphData,
  runtime: SkillGraphRuntime,
  width: number,
  height: number,
  time: number
) {
  const styles = getComputedStyle(context.canvas);
  const textColor = styles.getPropertyValue("--text").trim() || "#191426";
  const mutedColor = styles.getPropertyValue("--text-muted").trim() || "rgba(110, 102, 130, .76)";
  const surfaceColor = styles.getPropertyValue("--surface").trim() || "rgba(255, 255, 255, .9)";
  const clusterNodes = graph.nodes.filter(node => node.kind === "source");
  const sourcePositions = new Map<number, { radius: number; x: number; y: number }>();
  const nodePositions = new Map<number, SkillGraphHitNode>();
  runtime.hitNodes = [];

  context.save();

  const paddingX = 26;
  // Clear of the total at the top left and the legend at the bottom.
  const plotTop = 84;
  const plotBottom = 84;
  const plotWidth = Math.max(1, width - paddingX * 2);
  const plotHeight = Math.max(1, height - plotTop - plotBottom);
  const columns = skillGraphColumns(clusterNodes.length, plotWidth, plotHeight);
  const rows = Math.max(1, Math.ceil(clusterNodes.length / columns));
  const cellWidth = plotWidth / columns;
  const cellHeight = plotHeight / rows;

  graph.nodes.forEach((node, index) => {
    if (node.kind !== "source") return;
    const column = node.itemIndex % columns;
    const row = Math.floor(node.itemIndex / columns);
    const drift = Math.sin(time * 0.00016 + node.seed * 0.01) * 3.5;
    const inRow = row === rows - 1 ? clusterNodes.length - row * columns : columns;
    const x = paddingX + cellWidth * (column + 0.5 + (columns - inRow) / 2) + runtime.panX * 0.28 + drift;
    const y = plotTop + cellHeight * (row + 0.5) + GRAPH_LABEL / 2 + runtime.panY * 0.28 + drift * 0.35;
    const radius = clampNumber(Math.min(cellWidth, cellHeight - GRAPH_LABEL) / 2 - 14, 18, 92);
    const highlighted = runtime.hoverId === node.id;
    const haloRadius = radius + (highlighted ? 14 : 10);

    context.beginPath();
    context.arc(x, y, haloRadius, 0, Math.PI * 2);
    context.fillStyle = `hsla(${node.hue}, 84%, 60%, ${highlighted ? 0.16 : 0.075})`;
    context.fill();
    context.strokeStyle = `hsla(${node.hue}, 80%, 56%, ${highlighted ? 0.42 : 0.22})`;
    context.lineWidth = highlighted ? 1.6 : 1;
    context.stroke();

    const countLabel = `${node.label} · ${node.itemCount}`;
    drawGraphText(context, countLabel, x - radius, y - haloRadius - 12, textColor, cellWidth - 8);

    const hitNode = { ...node, radius: haloRadius, screenX: x, screenY: y };
    sourcePositions.set(index, { radius, x, y });
    nodePositions.set(index, hitNode);
  });

  graph.nodes.forEach((node, index) => {
    if (node.kind !== "skill") return;
    const parent = sourcePositions.get(node.parentIndex) ?? { radius: 48, x: width / 2, y: height / 2 };
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const normalized = (node.itemIndex + 0.5) / Math.max(1, node.itemCount);
    const angle =
      node.itemIndex * goldenAngle +
      (node.seed % 360) * (Math.PI / 180) +
      Math.sin(time * 0.00012 + node.seed) * 0.045;
    const spread = Math.sqrt(normalized) * parent.radius * 0.88;
    const x = parent.x + Math.cos(angle) * spread;
    const y = parent.y + Math.sin(angle) * spread * 0.82;
    const dotSize = node.itemCount > 120 ? 2.1 : node.itemCount > 80 ? 2.5 : node.itemCount > 45 ? 3 : 3.7;
    const radius = node.router ? dotSize + 1.4 : dotSize + (node.seed % 3) * 0.18;
    const hitNode = { ...node, radius: radius + 6, screenX: x, screenY: y };
    nodePositions.set(index, hitNode);
  });

  // The last hit wins: a skill's dot lies on top of its category.
  for (const node of nodePositions.values()) {
    if (node.kind === "source") runtime.hitNodes.push(node);
  }
  for (const [index, node] of nodePositions) {
    if (node.kind === "source") continue;
    const highlighted = runtime.hoverId === node.id;
    const clusterHighlighted = runtime.hoverId === graph.nodes[node.parentIndex]?.id;
    const alpha = node.enabled ? (highlighted ? 1 : clusterHighlighted ? 0.92 : 0.72) : 0.3;
    context.beginPath();
    context.arc(node.screenX, node.screenY, node.radius - 6, 0, Math.PI * 2);
    context.fillStyle = `hsla(${node.hue}, 86%, 60%, ${alpha})`;
    context.shadowBlur = highlighted ? 16 : node.router ? 10 : 4;
    context.shadowColor = `hsla(${node.hue}, 86%, 58%, .48)`;
    context.fill();
    context.shadowBlur = 0;
    if (node.router) {
      context.beginPath();
      context.arc(node.screenX, node.screenY, node.radius - 2, 0, Math.PI * 2);
      context.strokeStyle = `hsla(${node.hue}, 86%, 72%, .34)`;
      context.lineWidth = 1;
      context.stroke();
    }
    runtime.hitNodes.push(node);
    nodePositions.set(index, node);
  }

  const hovered = runtime.hoverId
    ? runtime.hitNodes.find(node => node.id === runtime.hoverId)
    : undefined;
  if (hovered) {
    drawGraphTooltip(context, hovered, textColor, mutedColor, surfaceColor, width, height);
  }
  context.restore();
}

/** Height of a category's label above its circle. */
const GRAPH_LABEL = 24;

/** The split that leaves each category, label included, the most room. */
function skillGraphColumns(count: number, width: number, height: number) {
  let best = 1;
  let room = 0;
  for (let columns = 1; columns <= count; columns++) {
    const cell = Math.min(width / columns, height / Math.ceil(count / columns) - GRAPH_LABEL);
    if (cell > room) {
      best = columns;
      room = cell;
    }
  }
  return best;
}

function drawGraphText(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  maxWidth: number
) {
  context.save();
  context.font = "700 11px Inter, system-ui, sans-serif";
  context.fillStyle = color;
  context.textBaseline = "middle";
  context.fillText(truncateCanvasText(context, text, maxWidth), x, y);
  context.restore();
}

function drawGraphTooltip(
  context: CanvasRenderingContext2D,
  node: SkillGraphHitNode,
  textColor: string,
  mutedColor: string,
  surfaceColor: string,
  width: number,
  height: number
) {
  const title = node.label;
  const subtitle = node.skill
    ? localizedSkillDescription(node.skill, getLang()) || displayCategoryName(node.category)
    : t("lib.skillsTotal", { n: node.itemCount });
  context.save();
  context.font = "800 12px Inter, system-ui, sans-serif";
  const titleWidth = context.measureText(title).width;
  context.font = "600 10.5px Inter, system-ui, sans-serif";
  const subtitleWidth = context.measureText(subtitle).width;
  const boxWidth = clampNumber(Math.max(titleWidth, subtitleWidth) + 24, 120, Math.min(260, width - 24));
  const boxHeight = 54;
  const x = clampNumber(node.screenX + 16, 12, width - boxWidth - 12);
  const y = clampNumber(node.screenY - boxHeight - 14, 12, height - boxHeight - 12);
  context.fillStyle = surfaceColor;
  context.strokeStyle = `hsla(${node.hue}, 76%, 62%, .32)`;
  context.lineWidth = 1;
  roundedCanvasRect(context, x, y, boxWidth, boxHeight, 12);
  context.fill();
  context.stroke();
  context.fillStyle = textColor;
  context.font = "800 12px Inter, system-ui, sans-serif";
  context.fillText(truncateCanvasText(context, title, boxWidth - 24), x + 12, y + 20);
  context.fillStyle = mutedColor;
  context.font = "600 10.5px Inter, system-ui, sans-serif";
  context.fillText(truncateCanvasText(context, subtitle, boxWidth - 24), x + 12, y + 38);
  context.restore();
}

function roundedCanvasRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}

function truncateCanvasText(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
  if (context.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 4 && context.measureText(`${clipped}...`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}...`;
}

function findGraphHit(runtime: SkillGraphRuntime, x: number, y: number) {
  for (let index = runtime.hitNodes.length - 1; index >= 0; index -= 1) {
    const node = runtime.hitNodes[index];
    const distance = Math.hypot(node.screenX - x, node.screenY - y);
    if (distance <= node.radius) return node;
  }
  return null;
}

function buildConstellationLegend(skills: SkillCard[], sources: SourceCard[]) {
  const sourceCategories = buildSourceCategoryLookup(sources);
  const counts = new Map<string, number>();
  for (const skill of skills) {
    const category = skillGraphCategory(skill, sourceCategories);
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([leftCategory, leftCount], [rightCategory, rightCount]) => {
      return rightCount - leftCount || displayCategoryName(leftCategory).localeCompare(displayCategoryName(rightCategory));
    })
    .slice(0, 7)
    .map(([category, count]) => ({
      category,
      count,
      hue: skillCategoryHue(category),
      label: `${displayCategoryName(category)} · ${count}`
    }));
}

function skillCategoryHue(category: string) {
  const id = normalizeLookup(category);
  const fixedHue = CATEGORY_HUES[id];
  if (typeof fixedHue === "number") return fixedHue;
  const hash = stableSkillHash(id || category);
  return (hash * 47 + 162) % 360;
}

const CATEGORY_HUES: Record<string, number> = {
  "academic-writing": 214,
  "agent-tools": 248,
  "browser-automation": 268,
  "clinical-medical": 358,
  "data-analysis": 190,
  "development": 226,
  "document-tools": 18,
  "finance-economics": 58,
  "general": 72,
  "image-generation": 326,
  "knowledge-retrieval": 136,
  "life-sciences": 108,
  "literature-research": 174,
  "presentation": 28,
  "presentations": 28,
  "prompt-polishing": 346,
  "scientific-figures": 46,
  "security": 8,
  "security-audit": 8,
  "ui-design": 292
};

function stableSkillHash(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}
