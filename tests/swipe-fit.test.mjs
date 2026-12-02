// The app's copy of the swipe-fit features and score must match the Python model.
// Run: node --test tests/   (fixture made by ml/tests/test_user_models.py)
import { ok, strictEqual } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { jobFitFeatures, rankByModel, scorePair, similarityFromPct } from "../src/lib/swipeFit.ts";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/swipe_fit_parity.json", import.meta.url)));
const close = (a, b, msg) => ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

test("features match JobFitFeatures in ml/pipeline_def.py", () => {
  fixture.pairs.forEach((pair, i) => {
    const got = jobFitFeatures(pair, fixture.params.similarity_fill);
    for (const [name, want] of Object.entries(fixture.features[i])) {
      close(got[name], want, `pair ${i} ${name}`);
    }
  });
});

test("score matches the sklearn pipeline's decision_function", () => {
  fixture.pairs.forEach((pair, i) => close(scorePair(fixture.params, pair), fixture.scores[i], `pair ${i}`));
});

test("match % converts back to cosine similarity", () => {
  close(similarityFromPct(0), 0.8, "0%");
  close(similarityFromPct(50), 0.88, "50%");
  close(similarityFromPct("100"), 0.96, "100% (Postgres numeric arrives as a string)");
  strictEqual(similarityFromPct(null), null);
});

test("ranking sorts by score and keeps ties in their original order", () => {
  const params = { feature_names: ["is_remote"], similarity_fill: 0.88, mean: [0], scale: [1], coef: [1], intercept: 0 };
  const jobs = [
    { id: "a", remote: false }, { id: "b", remote: true }, { id: "c", remote: false }, { id: "d", remote: true },
  ];
  const ranked = rankByModel(jobs, (j) => ({ ...fixture.pairs[1], is_remote: j.remote }), params);
  strictEqual(ranked.map((j) => j.id).join(""), "bdac");
});
