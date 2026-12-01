import { describe, expect, it } from "vitest";
import { analyzeHtml, badHrefReason } from "@/server/engine/html";

describe("badHrefReason", () => {
  it.each([
    ["", "Empty href"],
    ["   ", "Empty href"],
    ["javascript:void(0)", "javascript: link, not a real URL"],
    ["htps://edstellar.com", "Misspelt http/https"],
    ["htp://edstellar.com", "Misspelt http/https"],
    ["https//edstellar.com", "Missing ':' after http"],
    ["https:/edstellar.com", "Wrong number of slashes after http:"],
    ["https:///edstellar.com", "Wrong number of slashes after http:"],
    ["https://https://edstellar.com", "URL written twice (http://http://…)"],
    ["mailto:info", "Invalid email address in mailto:"],
    ["tel:", "No phone number in tel:"],
    ["/courses/project management", "Contains spaces"],
    ["www.edstellar.com/about", "Missing https:// (treated as a relative path)"],
    ["http://localhost:3000/x", "Points to a local or test address"],
    ["http://127.0.0.1/x", "Points to a local or test address"],
  ])("%j → %s", (href, reason) => {
    expect(badHrefReason(href)).toBe(reason);
  });

  it.each(["/", "#", "#top", "/courses?x=1", "https://edstellar.com/a", "mailto:info@edstellar.com", "tel:+91 80 1234 5678", "../up", "page.html", "https://site.test/x", "whatsapp://send?text=hi"])(
    "%j is fine",
    (href) => {
      expect(badHrefReason(href)).toBeNull();
    },
  );
});

describe("analyzeHtml markup", () => {
  const html = `<html><body>
    <img src="/a.png" alt="A">
    <img src="/b.png">
    <img src="/c.png" alt="">
    <img src="/d.png" role="presentation">
    <img src="/pixel.gif" width="1" height="1">
    <img data-src="/lazy.png">
    <a href="/one">one</a>
    <a href="https://www.site.test/two" rel="nofollow">two</a>
    <a href="https://other.example/x">ext</a>
    <a href="https://other.example/y" rel="noopener nofollow">ext nf</a>
    <a href="https://ads.example/z" rel="sponsored">ad</a>
    <a href="htps://broken">bad</a>
    <a href="">empty</a>
    <a>placeholder</a>
    <a href="#top">top</a>
  </body></html>`;
  const { markup, links } = analyzeHtml(html, "https://site.test/page");

  it("counts images and those without alt (not decorative, hidden or pixels)", () => {
    expect(markup.images).toBe(4);
    expect(markup.imagesMissingAlt).toBe(2);
    expect(markup.missingAltExamples).toEqual(["https://site.test/b.png", "https://site.test/lazy.png"]);
  });

  it("splits internal and external links and their nofollow", () => {
    expect(markup.internalLinks).toBe(2);
    expect(markup.internalNofollow).toBe(1);
    expect(markup.internalNofollowExamples).toEqual(["https://www.site.test/two"]);
    expect(markup.externalLinks).toBe(3);
    expect(markup.externalNofollow).toBe(2);
    expect(markup.externalDofollow).toBe(1);
  });

  it("reports bad hrefs and keeps them out of the crawl", () => {
    expect(markup.badHrefs).toBe(2);
    expect(markup.badHrefExamples).toEqual(["Misspelt http/https: htps://broken", 'Empty href: ""']);
    expect(links.some((l) => l.includes("broken"))).toBe(false);
  });
});
