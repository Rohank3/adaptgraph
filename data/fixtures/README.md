# Sandbox fixtures

`presets.json` contains five optional synthetic learner profiles. Each profile maps all 20 DS concepts to fixed mastery probabilities. The profile IDs are `alice`, `bob`, `carol`, `balanced`, and `novice`.

- `sample_single_replay.json` and `sample_single_replay.csv` contain six events for one learner. The sequence includes a diagnostic skip, two practice misses, and two correct reassessments.
- `sample_cohort_replay.json` and `sample_cohort_replay.csv` contain eight interleaved events for two synthetic learners. The shared programming question and separate recursion and graph events exercise grouping by learner ID.

Paste the JSON or upload the CSV in Sandbox → Custom Attempt Log. The JSON payloads and equivalent CSV rows follow the [cohort replay schema](../../contracts/cohort-log.schema.json).
