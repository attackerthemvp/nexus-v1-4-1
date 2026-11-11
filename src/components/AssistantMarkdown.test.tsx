import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AssistantMarkdown } from "./AssistantMarkdown";

describe("AssistantMarkdown", () => {
  it("renders GFM tables and preserves actual newline-separated rows", () => {
    const html = renderToStaticMarkup(
      <AssistantMarkdown content={"| Name | Score |\n| --- | ---: |\n| Ada | 10 |\n| Lin | 9 |"} />,
    );

    expect(html.match(/<tr>/g)).toHaveLength(3);
    expect(html).toContain("<th>Name</th>");
    expect(html).toContain("<td>Lin</td>");
  });

  it("renders formatted text, safe links, and highlighted fenced code", () => {
    const html = renderToStaticMarkup(
      <AssistantMarkdown
        content={'## Summary\n\n**Bold** and *italic* with `inline`.\n\n1. First\n2. Second\n\n> Note\n\n---\n\n[Docs](https://example.com)\n\n```js\nconst answer = 42;\n```'}
      />,
    );

    expect(html).toContain("<h2>Summary</h2>");
    expect(html).toContain("<strong>Bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<ol>");
    expect(html).toContain("<blockquote>");
    expect(html).toContain("<hr");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('class="hljs-keyword"');
  });

  it("does not render untrusted raw HTML or unsafe link protocols", () => {
    const html = renderToStaticMarkup(
      <AssistantMarkdown content={'<img src=x onerror="alert(1)">\n\n[unsafe](javascript:alert(1))'} />,
    );

    expect(html).not.toContain("<img");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("javascript:");
  });

  it("renders incomplete streamed Markdown as ordinary text without losing content", () => {
    const html = renderToStaticMarkup(<AssistantMarkdown content="A **partial answer" />);

    expect(html).toContain("A **partial answer");
  });
});