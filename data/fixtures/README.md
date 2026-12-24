# Fixtures Directory (Lane M6)

Optional synthetic fixtures for Sandbox presets and replay testing live here:

- `presets.json`: Optional named learner profiles (for example Alice, Bob, Carol, balanced, novice) mapping all 20 `concept_id` keys to static `true_mastery` values in `[0.0, 1.0]`.
- `sample_single_replay.json`: Sample attempt log conforming to `contracts/cohort-log.schema.json`.
- `sample_cohort_replay.csv`: Sample multi-learner CSV upload (`learner_id,concept_id,difficulty,is_correct,skipped,mode,timestamp`).

These files never run as hardcoded UI/backend branches.
