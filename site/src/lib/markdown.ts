// Markdown from the store's JSON, such as an erratum's text.
import markdownit from "markdown-it";

// html: false escapes any raw HTML in the text, and markdown-it refuses javascript: links, so its output is safe.
const md = markdownit({ html: false, linkify: true });
export const markdown = (text: string | null | undefined) => md.render(text ?? "");
