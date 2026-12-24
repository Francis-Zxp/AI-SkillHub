import type { Lang } from "./i18n";

type LocalizableSkill = {
  description?: string;
  isRouterHub?: boolean;
  name: string;
  source?: string;
};

export function cleanSkillDescription(value: string | undefined | null) {
  if (!value) return "";
  return String(value).replace(/^\s*\[(?:ROUTER-HUB|CHILD-SKILL)\]\s*/i, "").trim();
}

export function localizedSkillDescription(skill: LocalizableSkill, lang: Lang) {
  const original = cleanSkillDescription(skill.description);
  if (lang === "en") return original;
  if (lang === "zh" && containsHan(original)) return original;
  if (lang === "ko" && containsHangul(original)) return original;

  const rawDescription = skill.description ?? "";
  const router = skill.isRouterHub === true || rawDescription.includes("[ROUTER-HUB]");
  const collection = skill.source?.trim() || skill.name;
  if (router) {
    return lang === "ko"
      ? `부모 Skill “${collection}”입니다. 이 소스 안의 하위 Skill을 작업에 맞게 자동 선택합니다.`
      : `父 Skill“${collection}”的统一入口，会按任务自动选择并加载本来源内的子 Skill。`;
  }

  const capability = capabilityOf(skill.name, original);
  if (capability) return lang === "ko" ? capability.ko : `${capability.zh}。`;
  const sentence = firstSentence(original).split(/\s+/).join(" ");
  if (sentence) {
    const characters = Array.from(sentence);
    return characters.length > SENTENCE_LIMIT
      ? `${characters.slice(0, SENTENCE_LIMIT).join("")}…`
      : sentence;
  }
  return lang === "ko"
    ? `“${humanize(skill.name)}” 관련 작업을 처리합니다.`
    : `用于处理“${humanize(skill.name)}”相关任务。`;
}

/** A child's own words, once no capability describes it. */
const SENTENCE_LIMIT = 160;

/**
 * The same table and rules as `router_capability` in lib.rs, so the app and the parent
 * entries say the same thing. A keyword is a whole word or phrase, and `*` also takes
 * longer words. Words that mean something else too often stay out: `design` is also an
 * experiment's or a primer's, `review` also a code review, `audit` also an audit of
 * results. A skill none of these describes keeps its author's words.
 */
const CAPABILITIES = [
  {
    zh: "用于科研图表的规划、生成、编辑与质量优化",
    ko: "연구용 도표를 기획·생성·편집하고 품질을 개선합니다.",
    keywords: ["figure*", "plot*", "chart*", "diagram*", "visualization*", "visualisation*", "visualize*", "科研图", "绘图", "图表", "可视化"]
  },
  {
    zh: "用于引用、参考文献与证据的核验和整理",
    ko: "인용, 참고문헌 및 근거를 검증하고 정리합니다.",
    keywords: ["citation*", "cite", "references", "bibliography", "bibtex", "doi", "参考文献", "引用", "引文"]
  },
  {
    zh: "用于论文评审、修改建议与审稿回复",
    ko: "논문 심사, 수정 제안 및 심사 답변을 지원합니다.",
    keywords: ["reviewer*", "rebuttal*", "peer review*", "paper review*", "manuscript review*", "grant review*", "审稿", "评审", "审查"]
  },
  {
    zh: "用于科研论文的写作、润色与结构优化",
    ko: "연구 논문의 작성, 교정 및 구조 개선을 지원합니다.",
    keywords: ["paper", "papers", "manuscript*", "writing", "draft*", "academic*", "thesis", "润色", "论文", "撰写", "写作"]
  },
  {
    zh: "用于文献检索、研究分析与综述整理",
    ko: "문헌 검색, 연구 분석 및 리뷰 정리를 지원합니다.",
    keywords: ["literature", "research*", "search*", "survey*", "arxiv", "pubmed", "文献", "综述", "检索"]
  },
  {
    zh: "用于安全检查、风险分析与修复建议",
    ko: "보안 점검, 위험 분석 및 수정 제안을 지원합니다.",
    keywords: ["security", "secure", "vulnerabilit*", "threat*", "pentest*", "安全"]
  },
  {
    zh: "用于网页浏览、信息提取与浏览器自动化",
    ko: "웹 탐색, 정보 추출 및 브라우저 자동화에 사용합니다.",
    keywords: ["browser*", "web", "website*", "scrape*", "scraping", "crawl*", "playwright", "网页", "浏览器"]
  },
  {
    zh: "用于演示文稿的规划、制作与视觉优化",
    ko: "프레젠테이션의 기획, 제작 및 시각적 개선을 지원합니다.",
    keywords: ["slide*", "presentation*", "ppt", "pptx", "powerpoint", "deck", "decks", "演示文稿", "幻灯片"]
  },
  {
    zh: "用于文档解析、格式转换与内容提取",
    ko: "문서 파싱, 형식 변환 및 내용 추출을 지원합니다.",
    keywords: ["pdf", "pdfs", "docx", "ocr", "document extraction", "document parsing", "文档解析"]
  },
  {
    zh: "用于数据检索、处理、分析与结果解释",
    ko: "데이터 검색, 처리, 분석 및 결과 해석을 지원합니다.",
    keywords: ["database*", "dataset*", "analysis", "statistic*", "omics", "genomic*", "proteomic*", "transcriptomic*", "metabolomic*", "数据分析", "统计"]
  },
  {
    zh: "用于图像生成、编辑与视觉内容制作",
    ko: "이미지 생성, 편집 및 시각 콘텐츠 제작을 지원합니다.",
    keywords: ["image", "images", "photo", "photos", "illustration*", "render*", "图像", "插画", "配图"]
  },
  {
    zh: "用于界面设计、前端实现与体验优化",
    ko: "인터페이스 설계, 프런트엔드 구현 및 사용성 개선을 지원합니다.",
    keywords: ["ui", "ux", "frontend", "front end", "layout*", "ui design", "web design", "visual design", "graphic design", "design system*", "landing page*", "界面", "前端"]
  },
  {
    zh: "用于代码实现、调试、测试与工程质量改进",
    ko: "코드 구현, 디버깅, 테스트 및 품질 개선에 사용합니다.",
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
