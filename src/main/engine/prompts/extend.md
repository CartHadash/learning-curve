The lesson was finished, and the learner has chosen to go further in it: "{{direction}}".

Extend this same lesson rather than starting a new one. You already know what the learner holds from it, so don't probe again.

1. Call `set_plan` with every step already in the plan, with the same ids and titles, and after them the new steps this direction needs, usually two to five. Each new step depends on the existing steps it builds on, so the map grows new branches from what is already done. Keep the whole plan within 20 steps; if there is little room, add fewer, broader steps.
2. Call `set_current_node` with the first new step, open with a sentence that links it to what the lesson already covered, and teach it as usual, ending with a check.

From then on teach as before. When the new steps have landed, close with `lesson_done` again, with a recap of the new part.
