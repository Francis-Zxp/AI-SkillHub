import type { Lang } from "./i18n";

type LocalizableSkill = {
  description?: string;
  isRouterHub?: boolean;
  metadataOrigin?: string;
  folderName?: string;
  name: string;
  relativePath?: string;
  source?: string;
};

/**
 * One plain sentence for each skill of the packs people install most, and under "" for the pack
 * itself. Only the shown language is loaded; English lists only what its author wrote in
 * another language.
 * shortcut: written by hand from the packs as of 2027-01. A skill that is not listed shows its
 * author's own words, so add packs here only when many users have them.
 */
type Summaries = Record<string, Record<string, string>>;
const SUMMARY_FILES: Record<Lang, () => Promise<{ default: Summaries }>> = {
  zh: () => import("./skillSummaries/zh.json"),
  ko: () => import("./skillSummaries/ko.json"),
  en: () => import("./skillSummaries/en.json")
};
let summaries: Summaries = {};

/** Call before showing `lang`. Without the file every skill still has its author's words. */
export async function loadSkillSummaries(lang: Lang) {
  summaries = await SUMMARY_FILES[lang]().then(file => file.default, () => ({}));
}

/** Packs are named `repo--owner`; a renamed one is found by its address. */
export function packSummary(pack: { name: string; url?: string }) {
  const [, owner, repo] = (pack.url ?? "").match(/github\.com[/:]([^/]+)\/([^/?#]+)/i) ?? [];
  const key = repo ? `${repo.replace(/\.git$/i, "")}--${owner}` : pack.name;
  return summaries[key.toLowerCase()]?.[""] ?? "";
}

export function cleanSkillDescription(value: string | undefined | null) {
  if (!value) return "";
  return String(value).replace(/^\s*\[(?:ROUTER-HUB|CHILD-SKILL)\]\s*/i, "").trim();
}

export function localizedSkillDescription(skill: LocalizableSkill, lang: Lang) {
  const original = cleanSkillDescription(skill.description);
  // What the user wrote themselves comes before everything.
  if (skill.metadataOrigin?.startsWith("manual+description")) return original;
  // The folder keeps the pack's and the skill's own names when the user renames them.
  const folder = skill.relativePath?.match(/^(?:github_)?sources[\\/]([^\\/]+)/i)?.[1] ?? skill.source ?? "";
  const pack = summaries[folder.trim().toLowerCase()];
  const known = pack?.[skill.name] ?? pack?.[skill.folderName ?? ""];
  if (known) return known;
  if (lang === "en") return original;
  if (lang === "zh" && containsHan(original)) return original;
  if (lang === "ko" && containsHangul(original)) return original;

  const rawDescription = skill.description ?? "";
  const router = skill.isRouterHub === true || rawDescription.includes("[ROUTER-HUB]");
  const collection = skill.source?.trim() || skill.name;
  if (router) {
    const summary = packSummary({ name: collection });
    if (summary) return summary;
    return lang === "ko"
      ? `부모 Skill “${collection}”입니다. 이 소스 안의 하위 Skill을 작업에 맞게 자동 선택합니다.`
      : `父 Skill“${collection}”的统一入口，会按任务自动选择并加载本来源内的子 Skill。`;
  }

  // The kind of work in the user's language, then what the author says about it.
  const kind = capabilityOf(skill.name, original)?.[lang];
  const characters = Array.from(firstSentence(original).split(/\s+/).join(" "));
  const sentence =
    characters.length > SENTENCE_LIMIT
      ? `${characters.slice(0, SENTENCE_LIMIT).join("")}…`
      : characters.join("");
  if (kind || sentence) return [kind, sentence].filter(Boolean).join(lang === "zh" ? "：" : ": ");
  return lang === "ko"
    ? `“${humanize(skill.name)}” 관련 작업을 처리합니다.`
    : `用于处理“${humanize(skill.name)}”相关任务。`;
}

const SENTENCE_LIMIT = 160;

/**
 * The same table and rules as `router_capability` in lib.rs, so the app and the parent
 * entries name the same kinds of work. A keyword is a whole word or phrase, and `*` also takes
 * longer words. Words that mean something else too often stay out: `design` is also an
 * experiment's or a primer's, `review` also a code review, `audit` also an audit of
 * results. A skill none of these describes has no kind.
 */
const CAPABILITIES = [
  {
    zh: "科研绘图",
    ko: "연구 도표",
    keywords: ["figure*", "plot*", "chart*", "diagram*", "visualization*", "visualisation*", "visualize*", "科研图", "绘图", "图表", "可视化"]
  },
  {
    zh: "参考文献",
    ko: "참고문헌",
    keywords: ["citation*", "cite", "references", "bibliography", "bibtex", "doi", "参考文献", "引用", "引文"]
  },
  {
    zh: "论文审查",
    ko: "논문 심사",
    keywords: ["reviewer*", "rebuttal*", "peer review*", "paper review*", "manuscript review*", "grant review*", "审稿", "评审", "审查"]
  },
  {
    zh: "论文撰写与润色",
    ko: "논문 작성·교정",
    keywords: ["paper", "papers", "manuscript*", "writing", "draft*", "academic*", "thesis", "润色", "论文", "撰写", "写作"]
  },
  {
    zh: "文献检索与综述",
    ko: "문헌 검색·리뷰",
    keywords: ["literature", "research*", "search*", "survey*", "arxiv", "pubmed", "文献", "综述", "检索"]
  },
  {
    zh: "安全审计",
    ko: "보안 점검",
    keywords: ["security", "secure", "vulnerabilit*", "threat*", "pentest*", "安全"]
  },
  {
    zh: "网页与浏览器自动化",
    ko: "웹·브라우저 자동화",
    keywords: ["browser*", "web", "website*", "scrape*", "scraping", "crawl*", "playwright", "网页", "浏览器"]
  },
  {
    zh: "演示文稿",
    ko: "프레젠테이션",
    keywords: ["slide*", "presentation*", "ppt", "pptx", "powerpoint", "deck", "decks", "演示文稿", "幻灯片"]
  },
  {
    zh: "文档处理",
    ko: "문서 처리",
    keywords: ["pdf", "pdfs", "docx", "ocr", "document extraction", "document parsing", "文档解析"]
  },
  {
    zh: "数据分析",
    ko: "데이터 분석",
    keywords: ["database*", "dataset*", "analysis", "statistic*", "omics", "genomic*", "proteomic*", "transcriptomic*", "metabolomic*", "数据分析", "统计"]
  },
  {
    zh: "图像设计",
    ko: "이미지 디자인",
    keywords: ["image", "images", "photo", "photos", "illustration*", "render*", "图像", "插画", "配图"]
  },
  {
    zh: "界面设计",
    ko: "인터페이스 디자인",
    keywords: ["ui", "ux", "frontend", "front end", "layout*", "ui design", "web design", "visual design", "graphic design", "design system*", "landing page*", "界面", "前端"]
  },
  {
    zh: "代码工程",
    ko: "코드 엔지니어링",
    keywords: ["code", "codes", "coding", "codebase*", "debug*", "test", "tests", "testing", "developer*", "android", "ios", "kotlin", "代码", "调试"]
  }
];

type Capability = (typeof CAPABILITIES)[number];
type CapabilityHit = { start: number; end: number; capability: Capability };

function capabilityHits(value: string) {
  // Lower case with each ASCII mark a single space, so `peer-review` and `Peer Review` read alike.
  const text = value
    .toLowerCase()
    .split(/[\x00-\x2f\x3a-\x60\x7b-\x7f]+/)
    .filter(Boolean)
    .join(" ");
  const inWord = (character: string | undefined) => character !== undefined && /[a-z0-9]/.test(character);
  const hits: CapabilityHit[] = [];
  for (const capability of CAPABILITIES) {
    for (const keyword of capability.keywords) {
      const word = keyword.replace(/\*$/, "");
      const ascii = /^[\x00-\x7f]+$/.test(word);
      for (let start = text.indexOf(word); start !== -1; start = text.indexOf(word, start + 1)) {
        const end = start + word.length;
        if (!ascii || (!inWord(text[start - 1]) && (keyword.endsWith("*") || !inWord(text[end])))) {
          hits.push({ start, end, capability });
        }
      }
    }
  }
  return hits;
}

/** Where a description stops saying what the skill does. What follows lists triggers and examples. */
function firstSentence(description: string) {
  const text = description.trim();
  let position = 0;
  let count = 0;
  for (const character of text) {
    const head = text.slice(0, position);
    let ends = character === "。" || character === "！" || character === "？";
    if (character === "." || character === "!" || character === "?") {
      // `CSV.` ends a sentence. `U.S.`, `e.g.` and a few abbreviations do not.
      const after = text[position + 1];
      const word = head.split(/[\s.]/).pop() ?? "";
      ends =
        (after === undefined || /\s/.test(after)) &&
        (Array.from(word).length > 1 || /\d$/.test(word)) &&
        !/^(?:vs|figs?|cf)$/i.test(word);
    }
    if (ends || count === 240) return head;
    position += character.length;
    count += 1;
  }
  return text;
}

function capabilityOf(name: string, description: string) {
  // A name ends with what it is: `paper-search` searches and `paper-figure` draws.
  const inName = capabilityHits(name);
  if (inName.length > 0) {
    return inName.reduce((best, hit) => (hit.end >= best.end ? hit : best)).capability;
  }
  const inSentence = capabilityHits(firstSentence(description));
  if (inSentence.length === 0) return null;
  return inSentence.reduce((best, hit) =>
    hit.start < best.start || (hit.start === best.start && hit.end > best.end) ? hit : best
  ).capability;
}

function humanize(value: string) {
  return value.replace(/[-_]+/g, " ").trim() || value;
}

function containsHan(value: string) {
  return /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u.test(value);
}

function containsHangul(value: string) {
  return /[\uac00-\ud7af]/u.test(value);
}
