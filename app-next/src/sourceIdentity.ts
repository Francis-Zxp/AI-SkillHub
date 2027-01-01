import type { SourceCard } from "./types";

/** Owner and name of the GitHub repository a pack came from; null for a local folder or another site. */
export function githubRepository(url: string) {
  const match = url.trim().match(/^(?:https?:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+)\/([^/#?]+)\/?(?:[?#].*)?$/i);
  return match && { owner: match[1], repo: match[2].replace(/\.git$/i, "") };
}

/** Keep a repository's identity separate from its storage directory and display name. */
export function sourcePresentation(source: Pick<SourceCard, "name" | "url">) {
  const repository = githubRepository(source.url);
  if (!repository) return { title: source.name, owner: "" };
  const { owner, repo } = repository;
  const storedName = source.name.toLowerCase();
  // Folder-derived names (bare repo, repo--owner, legacy owner--repo) are not
  // titles; a user's own alias, such as a Chinese name, is kept as the title.
  const generated = [repo, `${repo}--${owner}`, `${owner}--${repo}`, `${owner}/${repo}`]
    .some(name => name.toLowerCase() === storedName);
  return { title: generated ? repo : source.name, owner };
}
