import { expect, test } from "vitest";
import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import githubDark from "@shikijs/themes/github-dark";
import c from "@shikijs/langs/c";
import { SLICE_LINES, tokenize, type Token } from "./highlight";

// A C file well past one slice, with a block comment and a string-heavy macro straddling the first
// slice boundary: what decides whether resuming from the carried grammar state really colours the
// second slice as one pass over the whole file would.
function longC(): string {
  const lines: string[] = [];
  for (let i = 0; lines.length < SLICE_LINES - 2; i++) {
    lines.push(`static int f${i}(int x) { return x * ${i}; } // line ${i}`);
  }
  lines.push("/* a comment that opens before the boundary");
  lines.push("   and keeps going across it,");
  lines.push("   int not_code = 1; still comment */");
  lines.push('#define GREETING "hello, " \\');
  lines.push('  "world"');
  while (lines.length < SLICE_LINES * 3 + 17) {
    lines.push(`int g${lines.length}(void) { char *s = "str"; return ${lines.length}; }`);
  }
  return lines.join("\n");
}

const shape = (lines: Token[][]) => lines.map((l) => l.map((t) => `${t.content}|${t.color}`).join(" "));

test("tokenizing in slices colours a long file exactly as one pass does", async () => {
  const code = longC();
  const sliced = await tokenize(code, "c", "github-dark");
  expect(sliced).not.toBeNull();

  const hl = await createHighlighterCore({
    themes: [githubDark],
    langs: [c],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });
  const whole = hl.codeToTokens(code, { lang: "c", theme: "github-dark" }).tokens;

  expect(sliced!.length).toBe(code.split("\n").length);
  expect(shape(sliced!)).toEqual(shape(whole));
  // And the line inside the comment, past the boundary, is comment-coloured rather than code.
  const inComment = sliced![SLICE_LINES];
  expect(inComment.map((t) => t.content).join("")).toContain("int not_code");
  expect(new Set(inComment.map((t) => t.color)).size).toBe(1);
});

test("a cancelled tokenize stops between slices and yields nothing", async () => {
  let calls = 0;
  const out = await tokenize(longC(), "c", "github-dark", () => ++calls > 1);
  expect(out).toBeNull();
});
