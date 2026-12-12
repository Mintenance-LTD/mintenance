# Reviewing the Mintenance image collection

Review a useful subset before collecting more images. The existing cross-project collection has
thousands of annotated candidates, but its annotations, source permissions and capture groups have
not been independently approved. More similar crack photos will not resolve those gaps.

## First session: agree what a good label looks like

Use the local calibration pack: 25 draft-labelled photos and 25 flagged photos, selected to cover
different classes and uncertainty reasons. It excludes exact duplicate image bytes, but related
captures may remain. It is a discussion set, **not a random sample, test set or accuracy estimate**.

1. A building surveyor or suitably experienced inspector opens `index.html` and looks at each
   original photograph before revealing the AI notes or draft boxes.
2. Record all visible findings, including anything the draft missed. Check the class, box boundary,
   image quality and whether the image provides enough evidence. Ordinary pipes, windows, shadows,
   repaired joints and stains must not automatically become defects.
3. Reveal the proposal. Record a decision in `review-register.csv`, or the detailed JSON template:
   `accept`, `correct`, `uncertain`, `reject`, or `confirmed_negative`. A negative decision requires
   checking the whole relevant scene; an empty annotation is not a negative label.
4. For corrections, open the linked image in Roboflow and correct the regions/classes. Record what
   changed. Keep uncertain and rejected images outside training; do not delete source evidence.
5. Record the reviewer's name and review time, the source permission evidence, and a property or
   capture-group identifier. Unknown permission stays unknown. Keep crops, rotations, neighbouring
   video frames and repeated property photos in the same group.

The owner can help establish where images came from and which captures belong together. The
independent reviewer supplies the building-condition judgement. The assistant prepares proposals,
checks files, groups potential duplicates and records the audit trail; its own labels do not count
as independent human approval. Disputed cases need a second reviewer or remain uncertain.

Agree a short class guide after this first session: what each class includes/excludes, how connected
crack networks are boxed, how repairs differ from open damage, and how incomplete evidence is
handled. Then review the candidate subset using that guide. Do not approve a whole class or
collection because a few examples looked good.

## What happens after review

The calibration CSV/JSON are handoff records, not training approvals. The page does not save
decisions or write to Roboflow. Preserve completed registers separately; do not overwrite them with
a new pack. The recorded image and proposal hashes identify exactly which local evidence was
discussed. If the image or annotation changes afterwards, review the changed version again.

Export the corrected candidate set as COCO, run the existing dataset audit, and bind the actual
human decisions to its fresh image/annotation hashes and policy version. Do not copy the calibration
`proposalSha256` into the audit's `annotationSha256`; they describe different records. See
[the continuation guide](MINT_AI_CONTINUATION.md#run-the-dataset-audit) for audit commands and
required review fields. Keep unknown source permissions or capture groups blocked.

Freeze an independent test set by property/capture **before** training. Split related images
together; augment only training data. Record class counts, healthy-scene false positives, missed
defects and localisation quality on the held-out set. Agree release criteria with the reviewer
before looking at candidate results. This review does not itself authorize a production model
change.

## The main assessment AI needs a separate review

Detection boxes teach where a visible defect is. They do not supply a complete assessment target.
For the main VLM, the reviewer must check the whole photo set and write supported findings with
explicit uncertainty. Do not infer hidden causes, structural safety, severity, urgency or repair
costs from a box or filename. Where the evidence is insufficient, record that and what further
evidence is needed. The existing beta/pilot export holds remain in place; see
[reviewed export requirements](../scripts/vlm-training/REVIEWED-EXPORT.md).

## When to search other Roboflow datasets

Use the review results to identify specific gaps: missing defect classes, normal scenes that trigger
false positives, relevant building materials, lighting, camera distance or occlusion. Search for
those gaps, inspect source licensing and upstream provenance, and deduplicate against the current
library. Keep external data as candidates until reviewed. A public project or reported licence alone
does not prove rights to every image. Do not merge another project's existing train/test split into
our test set.

### Initial external shortlist (26 October 2026)

Roboflow Universe connector searches returned the following candidates. These are reported project
image counts, not verified unique or usable training examples. Each listing reports CC BY 4.0;
upstream image provenance, attribution, label quality and overlap with our library remain unchecked.
No external project was imported or accepted for training during this search.

| Candidate                                                                                                | Reported images | Potential contribution                                          | Review needed                                                                                        |
| -------------------------------------------------------------------------------------------------------- | --------------: | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [Damp Stain](https://universe.roboflow.com/ag-rf9yl/damp-stain)                                          |             985 | Segmented stain regions                                         | Confirm visual criteria; do not infer damp cause from colour alone                                   |
| [mould](https://universe.roboflow.com/yolo-wislr/mould-0hu11)                                            |           6,233 | Mould-labelled boxes                                            | Check scene relevance, stain confusion, duplicates and annotation coverage                           |
| [Wall damage detection](https://universe.roboflow.com/wall-damage-detection/wall-damage-detection)       |           2,034 | Flaking paint, missing material, water-damage labels and cracks | Map classes to visible observations and inspect mixed defects                                        |
| [Spalling and exposed rebar](https://universe.roboflow.com/uni-of-birmingham/spalling-and-exposed-rebar) |           1,228 | Separate spalling and exposed-rebar masks                       | Check source provenance and building relevance; exposed metal does not by itself establish corrosion |

Inspect a small sample from these sources after the calibration review identifies an actual gap.
Prefer original colour images and retain each source's annotations separately until mapping and
deduplication are complete. The workspace name alone does not verify an institutional affiliation.

Six original images were sampled separately, three each from Damp Stain and Spalling and exposed
rebar. The damp examples include tile-joint discoloration, a dark ceiling/wall band and a mottled
shower floor; these illustrate why stain, mould and missing finish need distinct review criteria.
The spalling examples show concrete surface loss, exposed metal and varied framing/resolution.
Only originals and annotation counts/classes were inspected, not mask geometry, so annotation
quality is still unverified. The Damp Stain image-search endpoint reported 1,019 records while its
listing reported 985; choose a fixed export version and reconcile counts before importing.
These six samples are held separately in ignored local inspection storage, not in the training library.

## Regenerate the local pack

Run from the repository root with Node 20.19.4. The candidate library and generated pack stay in
ignored local storage; private images and populated review records must not be committed.

```text
node scripts/vlm-training/build-annotation-review-pack.mjs --library training-data/roboflow-candidates-2026-10-26 --output training-data/annotation-review-2026-10-26
node --test scripts/vlm-training/build-annotation-review-pack.test.mjs
```

The builder checks selected image hashes, local box bounds and image paths, copies only the selected
originals, and refuses an existing output directory. It creates no approvals, dataset membership,
split assignment or training job. The selection is deterministic for the same input manifests.
