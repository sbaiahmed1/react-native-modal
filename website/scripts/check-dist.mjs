// Checks the built site in dist/ for the rules a reader would notice. Exits 1 on any problem.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { docsChecks, landingChecks, llmsIssues, markdownIssues, pageChecks, run, searchUrlIssues } from './dist-checks.mjs';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const SKIP = ['pagefind/'];

function htmlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    const rel = relative(DIST, path);
    if (SKIP.some((s) => rel.startsWith(s))) return [];
    if (statSync(path).isDirectory()) return htmlFiles(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

function filmSizes() {
  const film = join(DIST, 'media/promo.mp4');
  if (!existsSync(film)) return ['no media/promo.mp4'];
  return statSync(film).size > 6 * 1024 * 1024 ? ['media/promo.mp4 is over 6 MB'] : [];
}

// Pagefind stores each indexed page as a gzipped JSON fragment behind a short signature.
function searchFragments() {
  const dir = join(DIST, 'pagefind/fragment');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).map((name) => {
    const text = gunzipSync(readFileSync(join(dir, name))).toString('utf8');
    return JSON.parse(text.slice(text.indexOf('{')));
  });
}

function searchChecks() {
  const issues = [];
  for (const file of ['pagefind/pagefind.js', 'pagefind/pagefind-component-ui.js']) {
    if (!existsSync(join(DIST, file))) issues.push(`no ${file}`);
  }
  const hit = searchFragments().find((f) => f.content?.includes('swipeThreshold'));
  if (!hit) issues.push('no indexed page mentions swipeThreshold');
  else issues.push(...searchUrlIssues(hit.url));
  return issues;
}

const problems = [];
problems.push(...searchChecks().map((issue) => `search: ${issue}`));
const landing = readFileSync(join(DIST, 'index.html'), 'utf8');
problems.push(...run(landingChecks, landing).map((issue) => `index.html: ${issue}`));
problems.push(...filmSizes());
for (const file of ['404.html', 'og.png', 'llms-full.txt']) {
  if (!existsSync(join(DIST, file))) problems.push(`no ${file}`);
}
const docsDir = join(DIST, 'docs');
const slugs = readdirSync(docsDir).filter((name) => statSync(join(docsDir, name)).isDirectory());
const llms = readFileSync(join(DIST, 'llms.txt'), 'utf8');
problems.push(...llmsIssues(llms, slugs, (path) => existsSync(join(DIST, path))).map((issue) => `llms.txt: ${issue}`));
for (const slug of slugs) {
  const copy = readFileSync(join(docsDir, `${slug}.md`), 'utf8');
  problems.push(...markdownIssues(copy).map((issue) => `docs/${slug}.md: ${issue}`));
  const html = readFileSync(join(docsDir, slug, 'index.html'), 'utf8');
  problems.push(...run(docsChecks, html, slug).map((issue) => `docs/${slug}: ${issue}`));
}
for (const file of htmlFiles(DIST)) {
  const html = readFileSync(file, 'utf8');
  problems.push(...run(pageChecks, html).map((issue) => `${relative(DIST, file)}: ${issue}`));
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problem(s)`);
  process.exit(1);
}
console.log('check-dist: all checks passed');
