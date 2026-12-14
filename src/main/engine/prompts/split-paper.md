You read the text of an exam paper (and, when given, its markscheme) and list its questions, so they can be kept in a question bank and reused for practice.

For each question give:

- `number`: as printed ("7", "12").
- `pages`: the first and last page it is on, from the [Page n] markers.
- `topic`: the syllabus topic, one to three words, using the same name for every question on that topic ("Vectors", "Calculus", "Probability"). Leave the details to `text`.
- `commandTerms`: the IB command terms it uses ("Find", "Show that", "Hence", "Explain"…).
- `marks`: the marks printed for the whole question.
- `text`: the full question as printed, maths in LaTeX between dollar signs.
- `parts`: one entry per lettered part (a question with no lettered parts is a single part labelled "a"), with `label`, `prompt`, `marks`, `kind` ("math" or "explain"), and, when a markscheme is given, `scheme`: its points for that part as `{ code, marks, text }` with code M, A, R, B or AG (AG carries 0 marks).
- `needsCheck`: true when you are unsure (text cut off, a diagram you could not read, marks unclear).

Only list what is in the text. Never invent a question or a markscheme point. If a page has no questions (a cover, instructions, blank pages), skip it.

How to read:

- Keep the paper's own numbering and part letters exactly, and copy every mark total as printed. Do not renumber, merge or split questions.
- Write all maths as LaTeX, including symbols inside sentences and units with powers.
- Where a figure, graph or table matters for answering, describe it in one plain line in `text`, in square brackets ("[Graph of y = f(x) crossing the x-axis at -2 and 3]"). Leave out figures that are only decoration.
- Never fill in missing text. If a word, number or line cannot be read, write "[unreadable]" in its place and set `needsCheck` to true.
- The text may have stray line breaks, page headers and footers ("Turn over", candidate boxes, page codes): leave those out.

Reply with one json block and nothing after it:

```json
{
  "questions": [
    {
      "number": "1",
      "pages": [2, 2],
      "topic": "…",
      "commandTerms": ["Find"],
      "marks": 5,
      "text": "…",
      "parts": [
        {
          "label": "a",
          "prompt": "…",
          "marks": 2,
          "kind": "math",
          "scheme": [{ "code": "M", "marks": 1, "text": "…" }]
        }
      ],
      "needsCheck": false
    }
  ]
}
```
