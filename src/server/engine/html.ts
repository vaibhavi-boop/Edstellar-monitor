import { Parser } from "htmlparser2";

/**
 * One streaming pass over a page collects everything phases 2 and 3 need:
 * navigable links, the canonical URL, and the SEO facts (title, meta
 * description, headings, robots meta, Open Graph, Twitter card, JSON-LD).
 */

export interface Heading {
  level: number;
  text: string;
}

export interface JsonLdBlock {
  valid: boolean;
  error?: string;
  /** @type values found at the top level and inside @graph. */
  types: string[];
  /** Required properties missing, per type, e.g. { Course: ["provider"] }. */
  missing: Record<string, string[]>;
}

/** Images and anchors on the page, for the alt-text, href and nofollow checks. */
export interface PageMarkup {
  images: number;
  /** <img> without an alt attribute (alt="" is a valid choice for decorative images). */
  imagesMissingAlt: number;
  /** First few image URLs without alt. */
  missingAltExamples: string[];
  internalLinks: number;
  externalLinks: number;
  /** <a rel="nofollow|ugc|sponsored"> to the same site: wastes link equity. */
  internalNofollow: number;
  internalNofollowExamples: string[];
  externalNofollow: number;
  /** External links without nofollow/ugc/sponsored. */
  externalDofollow: number;
  /** hrefs that cannot work: empty, javascript:, typos in the scheme, spaces, localhost. */
  badHrefs: number;
  /** "reason: href" for the first few. */
  badHrefExamples: string[];
}

/** A <form> on the page. */
export interface FormInfo {
  /** aria-label, name, id or title of the form; null when it has none. */
  name: string | null;
  /** SEARCH: a site search box; LEAD: anything else (enquiry, download, sign-up…). */
  kind: "LEAD" | "SEARCH";
  method: string;
  /** Resolved action URL; null when the form has none (submitted by JavaScript). */
  action: string | null;
  /** Names of the fields a visitor fills in (hidden fields and honeypots left out). */
  fields: string[];
  hasSubmit: boolean;
  /** Where a successful submission sends the visitor, when the page reveals it. */
  thankYouUrl: string | null;
  thankYouSource: "hidden-field" | "page-data" | null;
}

export interface PageAnalysis {
  links: string[];
  markup: PageMarkup;
  forms: FormInfo[];
  canonical: string | null;
  canonicalCount: number;
  /** null = no <title> element; "" = present but empty. */
  title: string | null;
  metaDescription: string | null;
  headings: Heading[];
  robotsMeta: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  twitterCard: string | null;
  jsonLd: JsonLdBlock[];
}

/**
 * Properties checked per schema.org type: Google's required properties where
 * it defines them, otherwise the properties without which the markup is useless.
 */
export const SCHEMA_REQUIRED: Record<string, string[]> = {
  Organization: ["name", "url"],
  EducationalOrganization: ["name", "url"],
  LocalBusiness: ["name", "address"],
  WebSite: ["name", "url"],
  BreadcrumbList: ["itemListElement"],
  Article: ["headline"],
  NewsArticle: ["headline"],
  BlogPosting: ["headline"],
  Course: ["name", "description", "provider"],
  Product: ["name"],
  Event: ["name", "startDate", "location"],
  FAQPage: ["mainEntity"],
  VideoObject: ["name", "thumbnailUrl", "uploadDate"],
};

function resolve(href: string | undefined, base: URL): string | null {
  if (!href) return null;
  const value = href.trim();
  if (!value || value.startsWith("#") || /^(javascript|mailto|tel|data|sms|ftp):/i.test(value)) return null;
  try {
    return new URL(value, base).href;
  } catch {
    return null;
  }
}

/**
 * Copies a string out of the parser's buffer. Attribute values and text are
 * V8 "sliced strings" that keep the whole page (~0.5–1 MB) alive; a run keeps
 * every page's analysis until the end, so without copying, memory grows by the
 * full HTML of every page and a 2,500-page crawl exhausts the heap.
 */
export function detach(value: string): string {
  return Buffer.from(value, "utf8").toString("utf8");
}
const detachOrNull = (value: string | null) => (value == null ? null : detach(value));

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

function isEmptyValue(v: unknown): boolean {
  return v == null || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0);
}

export function analyzeJsonLd(source: string): JsonLdBlock {
  let data: unknown;
  try {
    data = JSON.parse(source);
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : "Not valid JSON", types: [], missing: {} };
  }
  const nodes: Array<Record<string, unknown>> = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (value && typeof value === "object") {
      const obj = value as Record<string, unknown>;
      if (Array.isArray(obj["@graph"])) obj["@graph"].forEach(visit);
      if ("@type" in obj) nodes.push(obj);
    }
  };
  visit(data);
  if (nodes.length === 0 && !(data && typeof data === "object")) {
    return { valid: false, error: "JSON-LD must be an object or an array of objects", types: [], missing: {} };
  }

  const types: string[] = [];
  const missing: Record<string, string[]> = {};
  for (const node of nodes) {
    const raw = node["@type"];
    const nodeTypes = (Array.isArray(raw) ? raw : [raw]).filter((t): t is string => typeof t === "string");
    for (const type of nodeTypes) {
      types.push(type);
      const required = SCHEMA_REQUIRED[type];
      if (!required) continue;
      const absent = required.filter((p) => isEmptyValue(node[p]));
      if (absent.length) missing[type] = [...new Set([...(missing[type] ?? []), ...absent])];
    }
  }
  return { valid: true, types: [...new Set(types)], missing };
}

const MAX_EXAMPLES = 20;
const NOFOLLOW_RELS = ["nofollow", "ugc", "sponsored"];
const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\]|[^.]+\.local)$/i;

/** Why an <a href> value cannot work, or null when it is fine. "#" and "#section" are fine. */
export function badHrefReason(raw: string): string | null {
  const href = raw.trim();
  if (href === "") return "Empty href";
  if (/^javascript:/i.test(href)) return "javascript: link, not a real URL";
  if (/^(htp|htps|htt|htts|httpp|httpss|ttp|ttps|hhttps?|htttps?)s?:/i.test(href)) return "Misspelt http/https";
  if (/^https?\/\//i.test(href)) return "Missing ':' after http";
  if (/^https?:\/?[^/]/i.test(href) || /^https?:\/{3,}/i.test(href)) return "Wrong number of slashes after http:";
  if (/^https?:\/\/(www\.)?https?[:/]/i.test(href)) return "URL written twice (http://http://…)";
  if (/^mailto:/i.test(href)) return /^mailto:[^@\s]+@[^@\s]+\.[^@\s]+/i.test(href) ? null : "Invalid email address in mailto:";
  if (/^tel:/i.test(href)) return /\d{3,}/.test(href) ? null : "No phone number in tel:";
  if (/\s/.test(href) && !/^(data|sms):/i.test(href)) return "Contains spaces";
  if (/^www\.[a-z0-9-]+\./i.test(href)) return "Missing https:// (treated as a relative path)";
  try {
    const u = new URL(href, "https://example.invalid/");
    if ((u.protocol === "http:" || u.protocol === "https:") && LOCAL_HOST.test(u.hostname)) return "Points to a local or test address";
  } catch {
    return "Not a valid URL";
  }
  return null;
}

const bareHost = (host: string) => host.toLowerCase().replace(/^www\./, "");

/** Hidden fields that tell a form handler where to send the visitor afterwards. */
const REDIRECT_FIELD = /^(_?next|_?redirect(_?(url|to))?|return_?(url|to)|success_?(url|page)|thank_?you(_?(url|page))?|retURL)$/i;
const SEARCH_FIELD = /^(q|s|query|search|keywords?|term)$/i;
/**
 * Thank-you targets in the page's serialised component data, e.g. Next.js
 * flight data `\"thankYou\":\"course\"`. A bare key means /thank-you/<key>
 * (Edstellar's convention: the form calls router.push("/thank-you/" + key)).
 */
const THANK_YOU_DATA = /\\?"thank_?you(?:url|page|path|slug)?\\?"\s*:\s*\\?"([^"\\]{1,300})/gi;

export function resolveThankYou(value: string, base: URL): string | null {
  const v = value.trim();
  if (!v || v.startsWith("$")) return null; // "$undefined" and other serialiser placeholders
  try {
    if (/^(https?:)?\/\//i.test(v) || v.startsWith("/")) return new URL(v, base).href;
    if (/^[\w-]+$/.test(v)) return new URL(`/thank-you/${v}`, base).href;
  } catch {
    // not a URL
  }
  return null;
}

/** Thank-you targets found in the page data, in document order, without repeats. */
function thankYouTargets(html: string, base: URL): string[] {
  if (!/thank_?you/i.test(html)) return [];
  const out: string[] = [];
  for (const m of html.matchAll(THANK_YOU_DATA)) {
    const url = resolveThankYou(m[1]!, base);
    if (url && !out.includes(url)) out.push(url);
  }
  return out;
}

export function analyzeHtml(html: string, pageUrl: string): PageAnalysis {
  let base = new URL(pageUrl);
  let baseSet = false;
  const links = new Set<string>();
  const pageHost = bareHost(base.hostname);
  const markup: PageMarkup = {
    images: 0,
    imagesMissingAlt: 0,
    missingAltExamples: [],
    internalLinks: 0,
    externalLinks: 0,
    internalNofollow: 0,
    internalNofollowExamples: [],
    externalNofollow: 0,
    externalDofollow: 0,
    badHrefs: 0,
    badHrefExamples: [],
  };
  const result: Omit<PageAnalysis, "links" | "forms"> = {
    markup,
    canonical: null,
    canonicalCount: 0,
    title: null,
    metaDescription: null,
    headings: [],
    robotsMeta: null,
    ogTitle: null,
    ogDescription: null,
    ogImage: null,
    twitterCard: null,
    jsonLd: [],
  };
  const robots: string[] = [];
  const forms: Array<FormInfo & { searchInput: boolean }> = [];
  let form: (FormInfo & { searchInput: boolean }) | null = null;
  let formDepth = 0;

  let svgDepth = 0;
  let titleBuffer: string | null = null;
  let heading: { level: number; text: string } | null = null;
  let jsonLdBuffer: string | null = null;

  const parser = new Parser(
    {
      onopentag(name, attrs) {
        if (name === "svg") svgDepth++;
        if (svgDepth > 0) return;
        if (name === "form") {
          if (form) {
            formDepth++; // nested <form> is invalid HTML; browsers ignore it
            return;
          }
          const method = (attrs.method ?? "get").trim().toUpperCase() || "GET";
          form = {
            name: collapse(attrs["aria-label"] ?? attrs.name ?? attrs.id ?? attrs.title ?? "") || null,
            kind: attrs.role === "search" ? "SEARCH" : "LEAD",
            method,
            action: attrs.action !== undefined && attrs.action.trim() ? resolve(attrs.action, base) : null,
            fields: [],
            hasSubmit: false,
            thankYouUrl: null,
            thankYouSource: null,
            searchInput: false,
          };
          formDepth = 1;
          return;
        }
        if (form && (name === "input" || name === "select" || name === "textarea" || name === "button")) {
          const type = (attrs.type ?? (name === "button" ? "submit" : name === "input" ? "text" : name)).toLowerCase();
          if (type === "submit" || type === "image") form.hasSubmit = true;
          if (name === "input" && type === "hidden") {
            if (attrs.name && REDIRECT_FIELD.test(attrs.name) && attrs.value && !form.thankYouUrl) {
              form.thankYouUrl = resolve(attrs.value, base);
              if (form.thankYouUrl) form.thankYouSource = "hidden-field";
            }
          } else if (name !== "button" && !["submit", "image", "reset", "button"].includes(type)) {
            // Honeypots are hidden from people: aria-hidden or taken out of the tab order.
            const honeypot = attrs["aria-hidden"] === "true" || attrs.tabindex === "-1";
            const label = attrs.name ?? attrs.id ?? attrs["aria-label"];
            if (!honeypot && label && !form.fields.includes(label) && form.fields.length < 40) form.fields.push(label);
            if (type === "search") form.searchInput = true;
          }
        }
        switch (name) {
          case "base":
            if (!baseSet && attrs.href) {
              try {
                base = new URL(attrs.href, base);
                baseSet = true;
              } catch {
                // ignore an invalid <base>
              }
            }
            break;
          case "a":
          case "area": {
            if (attrs.href === undefined) break; // <a> without href is a placeholder, not a link
            const bad = badHrefReason(attrs.href);
            if (bad) {
              markup.badHrefs++;
              if (markup.badHrefExamples.length < MAX_EXAMPLES) markup.badHrefExamples.push(`${bad}: ${attrs.href.trim() || '""'}`);
              break;
            }
            const href = resolve(attrs.href, base);
            if (!href) break;
            links.add(href);
            const u = new URL(href);
            if (u.protocol !== "http:" && u.protocol !== "https:") break;
            const nofollow = (attrs.rel ?? "").toLowerCase().split(/\s+/).some((r) => NOFOLLOW_RELS.includes(r));
            if (bareHost(u.hostname) === pageHost) {
              markup.internalLinks++;
              if (nofollow) {
                markup.internalNofollow++;
                if (markup.internalNofollowExamples.length < MAX_EXAMPLES) markup.internalNofollowExamples.push(href);
              }
            } else {
              markup.externalLinks++;
              if (nofollow) markup.externalNofollow++;
              else markup.externalDofollow++;
            }
            break;
          }
          case "img": {
            // Decorative or hidden images and 1×1 tracking pixels need no alt text.
            if (attrs.role === "presentation" || attrs.role === "none" || attrs["aria-hidden"] === "true") break;
            if (attrs.width === "1" && attrs.height === "1") break;
            markup.images++;
            if (attrs.alt === undefined) {
              markup.imagesMissingAlt++;
              const src = resolve(attrs.src ?? attrs["data-src"], base) ?? (attrs.src ?? "(no src)");
              if (markup.missingAltExamples.length < MAX_EXAMPLES && !markup.missingAltExamples.includes(src)) markup.missingAltExamples.push(src);
            }
            break;
          }
          case "link":
            if ((attrs.rel ?? "").toLowerCase().split(/\s+/).includes("canonical")) {
              result.canonicalCount++;
              result.canonical ??= resolve(attrs.href, base);
            }
            break;
          case "title":
            if (result.title === null) titleBuffer = "";
            break;
          case "meta": {
            const key = (attrs.name ?? attrs.property ?? "").toLowerCase().trim();
            const content = attrs.content ?? "";
            if (key === "description") result.metaDescription ??= collapse(content);
            else if (key === "robots" || key === "googlebot") robots.push(collapse(content).toLowerCase());
            else if (key === "og:title") result.ogTitle ??= collapse(content);
            else if (key === "og:description") result.ogDescription ??= collapse(content);
            else if (key === "og:image") result.ogImage ??= content.trim();
            else if (key === "twitter:card") result.twitterCard ??= content.trim();
            break;
          }
          case "script":
            if ((attrs.type ?? "").toLowerCase().trim() === "application/ld+json") jsonLdBuffer = "";
            break;
          default:
            if (/^h[1-6]$/.test(name)) heading = { level: Number(name[1]), text: "" };
        }
      },
      ontext(text) {
        if (svgDepth > 0) return;
        if (titleBuffer !== null) titleBuffer += text;
        if (heading) heading.text += text;
        if (jsonLdBuffer !== null) jsonLdBuffer += text;
      },
      onclosetag(name) {
        if (name === "form" && form && --formDepth === 0) {
          forms.push(form);
          form = null;
        }
        if (name === "svg") {
          svgDepth = Math.max(0, svgDepth - 1);
          return;
        }
        if (svgDepth > 0) return;
        if (name === "title" && titleBuffer !== null) {
          result.title = collapse(titleBuffer);
          titleBuffer = null;
        } else if (heading && name === `h${heading.level}`) {
          result.headings.push({ level: heading.level, text: collapse(heading.text) });
          heading = null;
        } else if (name === "script" && jsonLdBuffer !== null) {
          result.jsonLd.push(analyzeJsonLd(jsonLdBuffer));
          jsonLdBuffer = null;
        }
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  parser.write(html);
  parser.end();
  if (form) forms.push(form); // unclosed <form>

  for (const f of forms) {
    const onlySearchFields = f.fields.length > 0 && f.fields.every((x) => SEARCH_FIELD.test(x));
    if (f.method === "GET" && (f.searchInput || onlySearchFields)) f.kind = "SEARCH";
  }
  // Pair page-data thank-you targets with the forms that do not name one: only when
  // the counts match, otherwise it is a guess (e.g. dialog forms rendered later).
  const lead = forms.filter((f) => f.kind === "LEAD" && !f.thankYouUrl);
  if (lead.length) {
    const targets = thankYouTargets(html, base);
    if (targets.length === lead.length) {
      lead.forEach((f, i) => {
        f.thankYouUrl = targets[i]!;
        f.thankYouSource = "page-data";
      });
    }
  }

  result.robotsMeta = robots.length ? robots.join(", ") : null;
  return {
    links: [...links],
    ...result,
    canonical: detachOrNull(result.canonical),
    title: detachOrNull(result.title),
    metaDescription: detachOrNull(result.metaDescription),
    robotsMeta: detachOrNull(result.robotsMeta),
    ogTitle: detachOrNull(result.ogTitle),
    ogDescription: detachOrNull(result.ogDescription),
    ogImage: detachOrNull(result.ogImage),
    twitterCard: detachOrNull(result.twitterCard),
    headings: result.headings.map((h) => ({ level: h.level, text: detach(h.text) })),
    jsonLd: result.jsonLd.map((b) => ({ ...b, error: b.error === undefined ? undefined : detach(b.error) })),
    forms: forms.map(({ searchInput: _s, ...f }) => ({
      ...f,
      name: f.name == null ? null : clip(f.name),
      method: detach(f.method),
      action: detachOrNull(f.action),
      fields: f.fields.map(clip),
      thankYouUrl: f.thankYouUrl == null ? null : clip(f.thankYouUrl),
    })),
    markup: {
      ...markup,
      missingAltExamples: markup.missingAltExamples.map(clip),
      internalNofollowExamples: markup.internalNofollowExamples.map(clip),
      badHrefExamples: markup.badHrefExamples.map(clip),
    },
  };
}

/** Detached copy, at most 300 characters (a data: URI image can be huge). */
const clip = (s: string) => detach(s.length > 300 ? `${s.slice(0, 297)}…` : s);
