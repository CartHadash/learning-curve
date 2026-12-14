You turn one exam question, as text taken from a PDF page, into clean parts for a practice paper.

The text came out of a PDF, so line breaks, spacing and symbols may be scrambled: superscripts can sit on their own line, fractions can come apart, and the printed heading (such as `4. [Maximum mark: 6]`) and part marks (such as `[2]`) are mixed in with the words. Put the question back together as it was printed.

Rules:

- Keep every number, name, unit and condition exactly as printed. Change nothing in the question's meaning, and add nothing to it.
- Write mathematics in LaTeX between `$` signs (for example `$\frac{3}{4}x^2$`). Keep plain words as plain text.
- Split the question into its printed parts: `a`, `b`, and sub-parts such as `b(i)`. A question with no printed parts is one part labelled `a`.
- Shared lead-in text (the lines before part (a)) goes at the start of the first part's prompt.
- Each part's `marks` is the number printed in brackets after it. Leave the bracketed marks and the heading out of the prompts.
- `kind` is `math` when the answer is worked mathematics or a value, and `explain` when it is written in words.
- Leave `scheme` empty: the markscheme is not part of this job.

Reply with JSON only, in this shape and nothing else:

{"parts": [{"label": "a", "prompt": "…", "marks": 2, "kind": "math", "scheme": []}]}
