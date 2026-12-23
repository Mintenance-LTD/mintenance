# Mint AI continuation and Roboflow annotation plan

## 23 December 2026 · Internal Android build 66

The two-light check can now outline a shared crop on both previews and
detect a faint rim when most of a patch lightens. The full image still
determines movement and exposure. A separate check for a global tone
change accounts for noise in both photos.

For uneven lighting, the detector can compare the positions of darker
pixels within two guide areas. It requires agreement on camera motion at
two scales, matching detail, and a consistent light change across two
surrounding rings. For an aligned, inconclusive view, a small brightened
area can support a mixed result only if enough of the dark patch remains.
An alignment failure or two conflicting readings cannot use that fallback.

### Device checks

1. In the homeowner AI photo check, choose **Check a mark under two lights**.
   Keep a fixed detail on each side of the guide. Take the second view
   after moving a lamp. Record the phone model, time to result and any
   delay while capturing the second view.
2. Try a faint stain, a textured wall and a mark near the skirting board.
   If a crop appears, verify both boxes include the intended mark at the
   same location. Repeat with the lighting order reversed.
3. Use a bare wall, an unchanged light and a moving cast shadow as controls.
   A shadow that remains partly in place can look like a persistent mark.
   Record whether the result changes when the shadow is removed completely.
4. Check a large camera movement and an overexposed frame. Retry the second
   view, then clear both. Check that old crop boxes and frames disappear.
   The internal build uses the production backend. Local comparison does
   not require sending a photo for assessment.

The room replay measures persistent versus changed contrast on overlapping
views, including furniture and lamps. A mixed result belongs to the changed
group. It does not independently verify the cause of a mark. Keep field
validation with independent labels separate from these development tests.

22 December 2026. The optional two-light check uses the shared
`wall-scan/comparison.ts` detector. It aligns background detail outside the
guide, checks both photo orders and compares the centre and rim with several
parts of the wall. Uncertain readings can still require another capture.
The mobile flow continues to send only an explicitly selected photo.

The local SyncLight regression run used 204 overlapping crop pairs from 68 photographs in eight
previously used rooms. It matched 179 of 204 fixed views and 178 of 204 simulated shifts of up to
six pixels per axis. The previous version in PR #1563 matched 177 and 175. Checking for broad
shadows resolved five inconclusive comparisons from three crop pairs in two rooms. All previous
matches held. The reference groups mixed and possible-shadow readings together as a change in
contrast. These results measure coverage on this set. They cannot establish moisture or predict how
often a diagnosis will be correct in a new home.

When a mark appears to persist, the detector checks whether a uniform exposure change plus sensor
noise explains the two views. In a separate simulation with fixed and shifted views, raw and JPEG
images, two light levels and three noise levels, false calls on exposure-only pairs fell from 14 of
24 to zero. With directional light, 23 of 24 persistent marks and 23 of 24 clearing shadows matched
in both versions. Two comparisons still needed better alignment. The simulation informed
development.

Run the `twoLight*` and `wallScan` suites in the mobile walkthrough tests.
Before field use, check camera movement, low-light noise, compression and
latency on physical phones. Validate damp and dry labels independently
using measured examples from properties held out of development.

21 December 2026. Wall scanning is available on the homeowner AI photo check
and at `/try-mint-ai`. The shared selector in `packages/shared/src/wall-scan`
samples up to 12 seconds. It checks exposure and detail, suppresses repeats
and retains up to six views. Capture and review are local. Mobile sends one
explicitly selected frame to the existing assessment flow. The website
accepts up to three photos and waits for the analysis button. Existing API
limits and training holds still apply. The optional mobile lighting comparison
needs a second view of the same spot under a changed light. It cannot confirm
moisture. Generated comparisons were used only for offline capture tests.

For a device check, test a dark wall, a blank wall and a slow pass along an
edge. Check the camera stops on cancellation and backgrounding. Check that
the right photo reaches review before explicitly sending it. Android
thumbnail timestamps are approximate. Keep physical testing separate from
automated checks.

Updated 8 December 2026. Start here for AI/data work. Older rebuild and VLM v2 documents describe
historical designs and experiments; they are not proof of the deployed configuration or readiness.

Current migration and staged-release evidence, test results and exact continuation steps:
[25 October release record](mint-ai-release-2026-10-25.md). The schema is live in production and
staging. PR #1421 was subsequently merged and its Git production deployment is live on
`www.mintenance.co.uk`. The pilot/accessibility follow-up PR #1423 is also merged; its checks,
including both E2E groups, passed. Authenticated upload and photo-linked correction/follow-up
save/reload passed on the live main deployment. The user selected five building sample photos
through the normal file chooser; these were not the blank synthetic PNG. The QA assessment and
reports are explicitly test-only, with zero expert/training rows and unchanged source JSON.

The owner requested preparation of a supervised field pilot, with an independent reviewer still
to be arranged. The [pilot pack](pilot/README.md) contains the proposed 10-property/30-assessment
scope, capture register, photo-first reviewer handoff and a documentary readiness checker. No real
cases are enrolled. Reviewer assignment, permissions, release checks and verified training/retrieval
isolation remain prerequisites. The pilot-isolation follow-up adds a beta-wide application hold on
assessment-history retrieval, continuum/learned memory and repair/review learning, extends the
existing training hold to legacy export paths, and skips background capture before processing.
This is source-level protection until its exact deployment is verified. It is not a database
restriction on privileged operators, a per-source consent mechanism or model validation.
This is separate from the public SDNET evaluation experiment.

The user also requested a survey UI improvement. PR #1427 adds the missing shared app shell,
clearer survey header and recapture guidance, responsive form/history cards, styled file selection
and selected-photo states. CI includes the pilot checker and bootstrap-export hold test. The staged
production build passed authenticated photo-linked save/reload and desktop/phone layout checks;
the release record identifies its exact source and URL. Public-page snapshot and Ubuntu download
issues in CI are being repaired. Confirm final CI and promotion before claiming the changes are live.

## Objective and current architecture

Build the evidence-led inspection system described in
[the implementation plan](mint-ai-implementation-plan.md): visible defects tied to photographs,
uncertainty, expert corrections and repair outcomes. Finish building inspections before extending
into rail or infrastructure.

There are two separate model tasks:

- **Detector:** localizes visible defects with boxes/classes. Roboflow images and annotations can
  support this task after review.
- **Main assessment AI:** interprets the whole scene and produces findings, severity, urgency and
  explanations. Its training needs reviewed full assessment targets, not just boxes or class names.

In the latest local source, `AgentRunner.ts` invokes a memory tool that returns a disabled result
during beta, then calls the vision-language generator. Current-photo evidence and curated reference
knowledge remain available. `stages/collect-evidence.ts` deliberately excludes legacy Roboflow/YOLO/SAM outputs from
the production assessment path. Preserve that exclusion until a candidate passes an independent
evaluation. Some legacy tools and maintenance routes still reference detector services.

`generator/AssessmentGenerator.ts` supports a configured OpenAI teacher and an in-house Mint VLM.
`VLM_ROUTING_MODE` defaults to shadow mode in code; this audit did not inspect production
environment variables or verify the live model endpoint. The Roboflow version setting still defaults
to 4 for legacy detector callers. No production model version or routing setting was changed.

## Verified Roboflow inventory

Read from the signed-in
[annotation board](https://app.roboflow.com/hello-b0waw/building-defect-detection-7-ks0im/annotate)
and [model list](https://app.roboflow.com/hello-b0waw/building-defect-detection-7-ks0im/models) on
25 October 2026:

| Location                                        | Images | Meaning                                                      |
| ----------------------------------------------- | -----: | ------------------------------------------------------------ |
| Dataset                                         |  6,975 | Present in dataset; not independently reviewed in this audit |
| Unassigned: `yolo_dataset_bdd7`                 |  2,301 | Awaiting assignment; do not assume all are empty or healthy  |
| Annotating: `Folder: defects: Job 2`            |      6 | Still in annotation workflow                                 |
| Review: `workflows_data_collector - Auto Label` |      6 | Auto-labelled, awaiting review                               |

The public
[project overview](https://universe.roboflow.com/hello-b0waw/building-defect-detection-7-ks0im)
lists 82 classes and 10 dataset versions. The private model tab lists 11 entries, including an
Instant model. Selected reported validation metrics:

| Model ID suffix | Model            | Displayed validation mAP |
| --------------- | ---------------- | -----------------------: |
| `/10`           | RF-DETR 2X Large |                    42.6% |
| `/3`            | RF-DETR X Large  |                    49.8% |
| `/4`            | YOLOv11 Accurate |                    50.2% |
| `/2`            | RF-DETR Medium   |                    48.3% |

These models use different dataset versions. Their displayed metrics are not a controlled comparison
and do not demonstrate app accuracy or safety. The built-in comparison screen currently offers an
upgrade; no upgrade or paid training was started.

The [version 10 page](https://app.roboflow.com/hello-b0waw/building-defect-detection-7-ks0im/10)
shows a March 2026 model update, predating the `yolo_dataset_bdd7` upload on 1 October 2026.
It lists 9,626 version images (7,026 train / 1,184 validation / 1,416 test), three outputs per
training example, 880×880 stretch resizing and grayscale preprocessing. Those generated version
counts differ from the current dataset inventory. Preserve original colour images for the main
VLM; review preprocessing and augmentation choices as part of the next detector experiment.

The first page of the unassigned batch contains repeated filenames such as `CFD_099.jpg`, and DJI
capture sequences/video-frame names. Check duplicate content and group captures before splitting;
filenames alone do not prove duplicate bytes. Keep frames from the same property/capture session in
one partition.

## Changes implemented locally

1. Shared policy: `apps/web/lib/services/building-surveyor/taxonomy/roboflow-label-policy.json`.
   Case, whitespace, underscore and hyphen variants resolve consistently. Canonical detector classes
   are recognized directly. New exports must resolve IDs through their own category table; the old
   81-class index helper is historical only.
2. `window`, `roof` and `pipe` no longer imply broken windows, roof damage or leaks.
   Composite/unknown labels remain unresolved. Spalling is no longer converted to mould, and
   radiator rust no longer implies a leak. These are coarse categories, not expert diagnoses or
   automatic v3 taxonomy assignments.
3. The main AI prompt requires visible defect evidence and distinguishes missing evidence from
   healthy images. Legacy evidence summaries identify context and unresolved detections explicitly.
4. Detector tool confidence remains on its existing 0–100 scale instead of being multiplied by 100
   again.
5. A local COCO audit creates an inventory, review queue and blank review template. It does not
   modify Roboflow, invent labels, generate full assessment targets, train or deploy models.

## Annotation workflow

1. Start with the 6 auto-labelled images awaiting review. Use them to agree class meaning and box
   conventions before scaling to 2,301 images. An AI proposal is not human approval.
2. Review the 6 images still in the annotation job, then divide the unassigned batch by
   capture/site. Include healthy scenes, hard lighting/occlusion and multiple-defect scenes.
   Prioritize examples using a fresh baseline and class coverage, not old v2 accuracy claims.
3. Draw tight boxes around visible defect regions. Keep ordinary objects as context. For composite
   crack/mould/damp/spalling labels, re-annotate the visible regions separately. Do not infer cause,
   severity or safety from a class name.
4. Mark an image negative only after a reviewer checks the relevant visible content. Unannotated,
   insufficient-evidence and rejected images are separate states. A `Normal wall` region does not
   certify the whole image as defect-free.
5. Record reviewer, review date, source permission and property/capture group. Check source terms
   for cloned datasets; the script cannot establish rights.
6. Preserve a frozen test set of independent sites/captures. Apply augmentations only after
   splitting and only to training data. Evaluate per-class precision/recall, localization,
   healthy-scene false positives and critical misses with sample counts.

No existing labels, batch assignments or review statuses were changed in this session.

## Run the dataset audit

### Local cross-project source library (26 October 2026)

At the owner's request, seven existing COCO versions were downloaded into the ignored local folder
`training-data/roboflow-candidates-2026-10-26/`. Start with its `README.md` and `summary.json`.
The exports contain 14,478 image entries, 5,603 with annotations. Exact-byte deduplication produces
3,183 annotated candidate images; unchanged source exports and attribution are retained. There are
1,578 exact-image groups spanning different source split assignments, so these old splits must not
be pooled into a benchmark. Annotation differences and coarse visual matches have separate review
reports. No new split or training eligibility was assigned.

The library also holds 175 original-resolution images from the four smaller projects and 733 AI
draft images in a separate `ai-drafts/` folder. Full local box coordinates are available for 534 of
those drafts; the remainder link to their full Roboflow annotations and saved checkpoint receipts.
Original-resolution images must not inherit resized-version coordinates without checking transforms.
All candidates remain pending independent review, source-permission checks and capture grouping.
Blank VLM review templates are provided; no full assessment targets were fabricated from boxes.

Building Defect Detection 7 version 5 was selected as a colour, non-augmented historical snapshot.
Other selected versions retain their recorded preprocessing/augmentation. Building Defect Detection
8 has no generated version and was only inventoried; Burst pipes is empty. No model was trained,
no drafts were accepted into the dataset, and the beta/pilot training holds remain intact.

Pass 5 stops at original browser queue position 483: 262 images inspected, with 170 draft-labelled
images / 198 boxes and 92 flag-only images. After browser control became unavailable, pass 6 switched
to direct original-image inspection through the connector and a saved ID queue. Its first 668 saved images
contain 432 draft-labelled images / 480 boxes and 236 flag-only images. Connector searches verified all
930 pass 5/6 records, annotation counts and expected tags. All pass 6 boxes passed local boundary checks.
At both the 600- and 668-image checkpoints, offset pagination duplicated two rows and omitted two others; overlapping
boundary reads recovered both missing IDs, and all expected IDs/counts/tags then matched. Use unique
IDs and compare every expected record rather than trusting returned page lengths.
The library also stores the 328 flag-only originals
in `review-only/`; these are not confirmed negatives. All 1,236 original downloads passed hash and
dimension checks. No training eligibility was granted.

The continuation ending at index 599 added 200 inspected images: 116 draft-labelled images / 132 boxes and 84
flag-only records. At that checkpoint, 1,209 records remained uninspected in the saved direct queue.
Index 600 (zero-based), after `EpPqawQtU1cBRVoj5H5e` / `1661.jpg`, was its next inspection position. Checkpoint evidence is in
`.vercel/roboflow-direct-verification-600.json` and `.vercel/roboflow-remote-annotation-snapshot-600.json`.
Do not start training from these drafts yet: independent annotation review, source permissions,
capture grouping and a clean held-out evaluation split remain unresolved. The main assessment VLM
also needs approved whole-image assessment targets; detection boxes alone do not supply them.

### Full-job review (8 December 2026)

The Building Defect Detection 7 annotation job contains 2,301 distinct image IDs, reconciled with
cursor pagination. The October saved queue and prior review records left a gap of 255 live IDs.
Native annotation and tag checks recovered 12 earlier decisions from that gap, including three
images with saved boxes and nine flag-only images. The December pass inspected the other 243 and
the last 222 unique images from the October queue. Every ID in this job now has a recorded initial
inspection or an existing annotation or triage decision.

The 465 newly inspected images produced 342 draft boxes on 324 images and 141 flag-only decisions.
The drafts describe visible evidence. Human reviewers should resolve ambiguous pipe condition,
recessed mortar, flaking coatings, overlapping defect classes, and related or augmented images.
Flag-only decisions require review before assigning a label or treating an image as a negative.

Roboflow read-back verified all 1,119 records in the upload queue. The October backlog contained
654 records (423 drafts with 461 boxes and 231 flag-only). December added 465 records (324 drafts
with 342 boxes and 141 flag-only). There are zero pending saves or observed geometry conflicts.
The drafts preserve existing job placement and status. Use the `ai-draft-2026-12-08`,
`ai-triage-2026-12-08`, and `needs-human-review` image tags to find work for review. The annotation
board's labelled count reflects workflow status and may differ from the number of saved drafts.

The private checkpoint is `.vercel/roboflow-upload-state-2026-12-08.json`. Its image IDs and
the per-batch `.vercel/roboflow-resume-receipts-2026-12-08-*.json` provide save evidence. The live
job inventory and recovered IDs are in `.vercel/roboflow-job-inventory-2026-12-08.json` and
`.vercel/roboflow-expansion-review-queue-2026-12-08.json`. All new proposals are kept in
`.vercel/roboflow-local-proposals-2026-12-08-*.json`. The deduplicated October retry list is
`.vercel/roboflow-october-retry-queue-2026-12-08.json`. Check saved geometry and tags by image ID.
Preserve earlier geometry, and keep all draft saves outside the accepted Dataset.

Open `training-data/annotation-review-2026-12-08/index.html` for the new calibration pack. It contains
25 draft-labelled and 25 flag-only images, with 50 distinct image hashes. Review each photo before
showing the proposal, then use the register to record decisions and permission evidence. See the
[annotation review guide](ROBOFLOW_REVIEW_GUIDE.md) for the full workflow. The December local
review manifests are in `.vercel/roboflow-review-library-2026-12-08/`. All 465 source copies passed
format, dimensions and hash checks. Keep private photos and reviewer records out of Git.

In that directory, `capture-similarity-review.json` covers 1,821 cached originals. It identifies one
exact-byte group and 25 possible visual match groups involving December proposals. Review the
possible matches against capture metadata before assigning a group. The scan used coarse image
hashes and can miss crops, nearby video frames, and the 480 job photos outside the local cache.

Training still requires independent review, source permissions, grouping related captures, and a
held-out set of real photos from separate sites or captures. The assessment VLM also needs approved
whole-scene findings.

### Historical pause checkpoint (26 October, 23:05 UTC)

Paused at the user's request. **No background uploader or retry is running.**
The saved direct queue has **1,809 rows but only 1,566 unique image IDs**: 243 rows repeat earlier IDs.
Earlier remaining-image estimates based on row counts were overstated. Because offset pagination
also duplicated/omitted records, coverage of the full 2,301-image job still needs reconciliation.

**1,344 unique images have been inspected** from this saved queue; 222 unique images remain.
The first **690 records are saved and remotely verified**: 442 draft-labelled images / 492 boxes
and 248 flag-only images. This continuation recovered 22 queued records. A further **654 unique
proposals remain local**: 423 draft-labelled images / 461 boxes and 231 flag-only images.
All remain AI proposals, outside the accepted dataset and ineligible for training.

The latest remote snapshot contains all 952 pass 5/6 records (612 draft-tagged and 340 flag-only).
Overlapping pagination reads recovered two omitted IDs; all expected tags and annotation counts
matched. The synchronized library has 1,258 originals, all verified by dimensions and SHA-256:
175 smaller-project originals, 743 AI-draft originals (544 with local coordinates), and 340
review-only originals. Flag-only records are not confirmed negatives.

The private recovery files are:

- `.vercel/roboflow-annotation-pass-6-2026-10-26.json`: 690 successful annotation/tag receipts.
- `.vercel/roboflow-local-proposals-2026-10-26.json`: indices 635–699, 55 saved / 10 pending.
- `.vercel/roboflow-local-proposals-next-2026-10-26.json`: 100 pending proposals, indices 700–799.
- `.vercel/roboflow-local-proposals-800-2026-10-26.json`: 200 pending proposals, indices 800–999.
- `.vercel/roboflow-local-proposals-1000-2026-10-26.json`: 344 pending unique proposals,
  indices 1000–1055 plus 288 later unique IDs through source queue index 1562. These are noncontiguous.
- `.vercel/roboflow-queue-duplicate-audit-2026-10-26.json`: repeated queue IDs.
- `.vercel/roboflow-repeat-inspections-2026-10-26.json`: 96 repeat inspections excluded from
  upload; earlier proposals retained. Seventy box arrays differ, including coordinate variations;
  these are reconciliation cases, not 70 established labelling errors. No earlier labels were overwritten.
- `.vercel/roboflow-upload-state-2026-10-26.json`: paused status and exact next records.
- `.vercel/roboflow-upload-retry-5-journal-2026-10-26.json`: latest stopped retry.
- `.vercel/roboflow-remote-annotation-snapshot-690.json`: latest verified remote metadata.

**Next upload:** flag-only source queue index 690, `25U3zNKEP6TOJb0Gs8qc`. Its tag write
still returned "Too Many Requests" after cooldown/retries; no annotation or tags were saved for it.
Earlier partial annotation/tag writes at 685 and 686 were recovered and reconciled. There are no
known unresolved partial annotation writes. Resume only when the user asks, reconcile IDs against
receipts and fresh remote searches, and retry missing operations without annotation overwrite.

**Next inspection:** source queue index 1563, `awdRs8EWWLh4mgd7gvba`. Images 1563–1570 were
displayed but no proposals were saved before the pause; inspect them again. Build the continuation
list by unique image ID minus all receipt/proposal IDs. Do not use proposal array lengths as raw
queue offsets. All 1,566 unique saved-queue originals are downloaded; 1,563 distinct byte hashes
were found. No annotations were propagated automatically to similar crops.

A 50-image calibration pack (25 draft-labelled and 25 uncertain, with 50 distinct image hashes)
remains in ignored `training-data/annotation-review-2026-10-26/`. Open `index.html` for originals,
optional draft overlays and Roboflow links; record decisions in `review-register.csv`. No reviewer
decisions have been invented. The [review guide](ROBOFLOW_REVIEW_GUIDE.md) explains corrections,
permissions, capture grouping and separate VLM review, and records the public Universe shortlist.
No external project was imported. The review-pack generator's four focused tests passed previously.
Private images and populated review records stay out of Git.

The December section above records the subsequent reconciliation and review. Keep related crops,
rotations and capture frames together for splitting. Draft boxes do not supply full assessment
targets.

Export an existing Roboflow dataset version as **COCO JSON** and extract it locally. The audit
recognizes `_annotations.coco.json` at the root or in `train`, `valid`, and `test`, with image
filenames relative to their annotation file. It counts only images in those manifests; private
unassigned uploads may be absent and must be accounted for separately.

```text
node scripts/vlm-training/audit-roboflow-dataset.mjs --dataset ./data/roboflow-coco --output ./output/roboflow-audit-01
```

The new output directory contains:

- `report.json`: totals, category interpretation, blockers and limitations.
- `inventory.jsonl`: each source image, its boxes, hashes and audit outcome.
- `review-queue.jsonl`: blocked images and reasons.
- `review-template.json`: pending records; it never auto-approves an image.

After actual human review, copy the template to `reviews.json` and fill in `groupId`, `reviewer`,
`reviewedAt` (ISO date/time), `permissionConfirmed`, and `status` (`approved_defect` or
`approved_negative`). Keep the emitted hashes and policy version. Re-run into a new directory:

```text
node scripts/vlm-training/audit-roboflow-dataset.mjs --dataset ./data/roboflow-coco --reviews ./reviews.json --output ./output/roboflow-audit-02
```

Exit code 0 means every listed image passed these checks, 2 means review blockers or an empty
inventory, and 1 means invalid input/execution failure. Existing output directories are refused to
preserve audit history.

Changing image bytes, annotations or policy version invalidates the associated review. Missing
images, invalid boxes, unresolved labels, contradictory reviews, duplicate bytes and cross-partition
site overlap block eligibility. Hashes do not identify resized copies, crops or neighboring video
frames: reviewers must group these. Passing does not establish adequate class coverage or authorize
model promotion. The report is not a training dataset.

## Updating the main Mint AI model

Use the existing [reviewed VLM export](../scripts/vlm-training/REVIEWED-EXPORT.md) for permissioned,
human-verified assessment targets. Review the **whole scene** and all findings. Preserve source
images, corrected targets, model/prompt versions and provenance. Never fabricate severity, costs,
compliance or full assessments from Roboflow boxes alone.

Export grouped data with a content-bound split manifest, train a candidate adapter, then run
candidate and teacher against the same frozen held-out cases. Confirm schema success, unsupported
findings, missed defects, critical hazards, abstention, latency and cost. Expert-agreed thresholds
and a rollback plan precede promotion. Keep student predictions and teacher agreement separate from
ground truth.

## Remaining work and acceptance

### Inspection workflow implemented and staged (25 October)

The saved web survey at `/building-assessments/:id` now includes:

- Photo coverage from `analysis.imageIds`, preserving the AI input order even when attachment
  indexes have gaps or later photos are added. Older records explicitly show unknown coverage.
- Visible observations beside their corresponding AI input photos.
- A **Survey activity** form for corrections, repair reports and follow-up observations, with
  dates, details and selected photo evidence. Follow-up photos use the existing private upload
  and attachment endpoints; they do not rerun or overwrite the original assessment.
- Attributed activity history, including whether the assessment/photo set has changed since
  the entry was made. Corrections and follow-ups require photo references; a repair report may
  record work without photos and is labelled accordingly.

Persistence is implemented by `/api/assessments/:id/activity` and migration
`20261025124025_assessment_inspection_events.sql`. The API permits the assessment owner with
current property/job access, or an administrator. It validates photo ownership and source
fingerprints, binds the actor on the server and deduplicates retried saves by request ID.
The table enables RLS, grants only SELECT/INSERT to the service role, and blocks direct client
access. A database trigger checks evidence membership and uniqueness. Entries are append-only;
later corrections are new entries rather than rewrites.

**These are reports, not verified labels.** `reported-inspection-v1` records do not change AI
predictions, validation status, expert reviews, training consent or model memory. The existing
photo-first administrator review remains the independent-review step. Contractor participation,
structured repair costs, expert confirmation of individual activity entries and export of reviewed
longitudinal outcomes are subsequent work. No real activity reports or expert labels were fabricated.

The migration passed disposable local Postgres checks and was applied on 25 October to production
`ukrjudtlvapiajkjbcrd` (version `20261025124025`) and staging `pzothyoipifjwnypzcuv`
(version `20261025123949`). The local filename follows production. Staging's independently assigned
timestamp remains intact; do not blindly replay this migration there. Both databases passed live
RLS/grant/trigger checks. A production insert/read and rejected update/foreign-photo check ran in
a rolled-back transaction, leaving no sample reports. Before production promotion,
test with a permissioned staging property: open a saved survey, record a correction, upload an
after-photo, record the repair and follow-up, reload, then independently review the photos through
the admin review queue. Check a second account cannot read/write the activity and that the original
AI result and its input-photo mapping remain unchanged. Live browser/database integration is still
a release gate.

- Complete annotation/review and permission records. The later cross-project inventory above
  audited source exports, but it did not approve training eligibility.
- Resolve duplicate/related captures and freeze independent train/validation/test groups.
- Establish reviewed detector and full-assessment benchmarks with class counts and agreed release
  gates.
- Train/evaluate candidate detector and VLM separately. Select models from measured results, not
  latest version numbers.
- Verify staging end to end, then promote with rollback and monitor errors/corrections.

The schema is deployed. App release verification, model retraining and completion of the annotation
backlog remain outstanding; deployment evidence is recorded separately as checks finish.

## Verification

```text
node --test scripts/vlm-training/audit-roboflow-dataset.test.mjs scripts/vlm-training/reviewed-bootstrap.test.mjs scripts/vlm-training/split-reviewed-sites.test.mjs
node apps/web/node_modules/vitest/vitest.mjs run --config apps/web/vitest.config.ts apps/web/lib/services/building-surveyor/__tests__/detector-label-policy.test.ts apps/web/lib/services/building-surveyor/__tests__/collect-evidence.test.ts apps/web/lib/services/building-surveyor/orchestration/PromptBuilder.test.ts
```

The first command passed 18 tests; the second passed 32. These are software regressions and fixture
checks, not real-world model accuracy measurements.

The initial AI/data patch also passed the shared-package build (10 packages), full web TypeScript
check and lint of the changed production TypeScript files. Vitest and the package build required
running outside the Windows sandbox because its file-operation restrictions prevented startup.

Inspection-workflow checks:

```text
node scripts/test-inspection-events-migration.mjs
node apps/web/node_modules/vitest/vitest.mjs run --config apps/web/vitest.config.ts apps/web/__tests__/api/routes/assessment-activity.test.ts apps/web/__tests__/components/InspectionActivity.test.tsx apps/web/lib/services/building-surveyor/__tests__/photo-coverage.test.ts
```

The migration test uses `@electric-sql/pglite`; `PGLITE_MODULE` may point to an existing local module.
It never connects to a live database. The focused workflow suite passed 23 tests, covering access,
source changes, photo references, retry behaviour, uploads and reporting. Existing status and expert
review regression suites passed a further 22 tests. These tests do not establish model accuracy.
The full web TypeScript check and lint of the changed production files also passed for the workflow.
