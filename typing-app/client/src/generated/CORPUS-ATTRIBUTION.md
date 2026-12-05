# TypeForge English sentence banks

The practice and assessment sentences come from the English entries that Tatoeba contributors dedicated to the public domain under CC0 1.0 Universal. The dedication permits copying, editing and redistribution on the public website and in this repository, including commercial use. [Tatoeba downloads](https://tatoeba.org/en/downloads) [CC0 deed](https://creativecommons.org/publicdomain/zero/1.0/)

TypeForge selected whole sentences, removed a single terminal sentence mark where present, and lowercased the text. Each `tatoeba-<number>` ID retains the original Tatoeba sentence number. For example, `tatoeba-2804844` links to [sentence 2804844](https://tatoeba.org/en/sentences/show/2804844).

The English CC0 export was published on 21 November 2026 at 06:31:37 UTC and retrieved on 24 November 2026. Its compressed size is 1,288,689 bytes and its SHA-256 is `c2e2edd063a31cbbc8e416a4858225e934bbb0afff485031821e59f230ccf1ca`. The `sha256` field in each bank identifies those source bytes. [English CC0 export](https://downloads.tatoeba.org/exports/per_language/eng/eng_sentences_CC0.tsv.bz2)

The original pair drill and measurement banks use version 3 and the same export. Each whole sentence retains its `tatoeba-<number>` ID. The numeric lists in each bank refer to those IDs.

Each Pair or issued Suggested block begins with five to seven different words drawn from the CC0 practice and drill sentences. The selector shuffles common words containing the target, with the opening word drawn from the four most frequent. A saved ID beginning with `warmup-v3-ou-` records the bank version and target, followed by the words in their exact order. TypeForge assembles the warm-up word list. The whole sentences that follow retain their source wording.

To rebuild from the repository root, put the pinned compressed export in `ml/corpus/.cache/` and run `python ml/corpus/build_pair_banks.py`. The builder verifies its size and SHA-256 before reading it. Run `python ml/corpus/report_pair_density.py` for the comparison with v2. The additional editorial IDs are recorded one per line under their targets. [V3 editorial selection](../../../../ml/corpus/everyday-ids-v3.txt) · [Density and measurement coverage](../../../../ml/corpus/pair-density-v3.md)

## Experiment measurement forms

Version 4 reserves two ordered forms for each of the 25 most frequent coach pairs. Its Tatoeba sentences retain their original CC0 IDs. TypeForge dedicates every authored measurement sentence identified by `typeforge-m-<n>` to the public domain under CC0 1.0 Universal. The bank’s `sha256` identifies the pinned Tatoeba export. The review sheet gives the text, source ID, pair, form and editorial reason for each passage. [CC0 deed](https://creativecommons.org/publicdomain/zero/1.0/) · [Measurement review sheet](../../../../ml/corpus/measurement-v4-review.tsv)

Run `python ml/corpus/build_measurement_v4.py` with the pinned archive in `ml/corpus/.cache/`. The builder checks the selected source text, the v2 language filters and separation from other typing activities, including real text and generated warm-ups. The coverage report records the v3 reservations already present in real text and the fresh opportunities in each form. [Coverage and rebuild evidence](../../../../ml/corpus/measurement-v4.md)

## Real text

`real-text-v1.json` contains 450 English sentences from the same pinned CC0 export, with their original capitals and punctuation. Each `tatoeba-<number>` identifies its original sentence. TypeForge dedicates the 150 everyday task passages in `ml/corpus/real-text-tasks.txt` (`task-001` to `task-150`) to the public domain under CC0 1.0 Universal. Sample addresses in those passages are fictional.

Practice and assessment each have 225 Tatoeba sentences and 75 authored passages, with no shared lines. Run `python ml/corpus/build_real_text.py`. The builder reads the pinned archive from `ml/corpus/.cache/` or fetches the official export if it is missing. If Tatoeba has refreshed the export, place the pinned archive in that directory to rebuild. The builder checks the source SHA-256, preserves the reviewed sentences listed in `ml/corpus/real-text-ids.txt`, and checks every passage against the English blocklist and the 49-character printable ASCII limit.

## CC0 1.0 Universal

The following is the Creative Commons legal text. [Original plain text](https://creativecommons.org/publicdomain/zero/1.0/legalcode.txt)

```text
Creative Commons Legal Code

CC0 1.0 Universal

    CREATIVE COMMONS CORPORATION IS NOT A LAW FIRM AND DOES NOT PROVIDE
    LEGAL SERVICES. DISTRIBUTION OF THIS DOCUMENT DOES NOT CREATE AN
    ATTORNEY-CLIENT RELATIONSHIP. CREATIVE COMMONS PROVIDES THIS
    INFORMATION ON AN "AS-IS" BASIS. CREATIVE COMMONS MAKES NO WARRANTIES
    REGARDING THE USE OF THIS DOCUMENT OR THE INFORMATION OR WORKS
    PROVIDED HEREUNDER, AND DISCLAIMS LIABILITY FOR DAMAGES RESULTING FROM
    THE USE OF THIS DOCUMENT OR THE INFORMATION OR WORKS PROVIDED
    HEREUNDER.

Statement of Purpose

The laws of most jurisdictions throughout the world automatically confer
exclusive Copyright and Related Rights (defined below) upon the creator
and subsequent owner(s) (each and all, an "owner") of an original work of
authorship and/or a database (each, a "Work").

Certain owners wish to permanently relinquish those rights to a Work for
the purpose of contributing to a commons of creative, cultural and
scientific works ("Commons") that the public can reliably and without fear
of later claims of infringement build upon, modify, incorporate in other
works, reuse and redistribute as freely as possible in any form whatsoever
and for any purposes, including without limitation commercial purposes.
These owners may contribute to the Commons to promote the ideal of a free
culture and the further production of creative, cultural and scientific
works, or to gain reputation or greater distribution for their Work in
part through the use and efforts of others.

For these and/or other purposes and motivations, and without any
expectation of additional consideration or compensation, the person
associating CC0 with a Work (the "Affirmer"), to the extent that he or she
is an owner of Copyright and Related Rights in the Work, voluntarily
elects to apply CC0 to the Work and publicly distribute the Work under its
terms, with knowledge of his or her Copyright and Related Rights in the
Work and the meaning and intended legal effect of CC0 on those rights.

1. Copyright and Related Rights. A Work made available under CC0 may be
protected by copyright and related or neighboring rights ("Copyright and
Related Rights"). Copyright and Related Rights include, but are not
limited to, the following:

  i. the right to reproduce, adapt, distribute, perform, display,
     communicate, and translate a Work;
 ii. moral rights retained by the original author(s) and/or performer(s);
iii. publicity and privacy rights pertaining to a person's image or
     likeness depicted in a Work;
 iv. rights protecting against unfair competition in regards to a Work,
     subject to the limitations in paragraph 4(a), below;
  v. rights protecting the extraction, dissemination, use and reuse of data
     in a Work;
 vi. database rights (such as those arising under Directive 96/9/EC of the
     European Parliament and of the Council of 11 March 1996 on the legal
     protection of databases, and under any national implementation
     thereof, including any amended or successor version of such
     directive); and
vii. other similar, equivalent or corresponding rights throughout the
     world based on applicable law or treaty, and any national
     implementations thereof.

2. Waiver. To the greatest extent permitted by, but not in contravention
of, applicable law, Affirmer hereby overtly, fully, permanently,
irrevocably and unconditionally waives, abandons, and surrenders all of
Affirmer's Copyright and Related Rights and associated claims and causes
of action, whether now known or unknown (including existing as well as
future claims and causes of action), in the Work (i) in all territories
worldwide, (ii) for the maximum duration provided by applicable law or
treaty (including future time extensions), (iii) in any current or future
medium and for any number of copies, and (iv) for any purpose whatsoever,
including without limitation commercial, advertising or promotional
purposes (the "Waiver"). Affirmer makes the Waiver for the benefit of each
member of the public at large and to the detriment of Affirmer's heirs and
successors, fully intending that such Waiver shall not be subject to
revocation, rescission, cancellation, termination, or any other legal or
equitable action to disrupt the quiet enjoyment of the Work by the public
as contemplated by Affirmer's express Statement of Purpose.

3. Public License Fallback. Should any part of the Waiver for any reason
be judged legally invalid or ineffective under applicable law, then the
Waiver shall be preserved to the maximum extent permitted taking into
account Affirmer's express Statement of Purpose. In addition, to the
extent the Waiver is so judged Affirmer hereby grants to each affected
person a royalty-free, non transferable, non sublicensable, non exclusive,
irrevocable and unconditional license to exercise Affirmer's Copyright and
Related Rights in the Work (i) in all territories worldwide, (ii) for the
maximum duration provided by applicable law or treaty (including future
time extensions), (iii) in any current or future medium and for any number
of copies, and (iv) for any purpose whatsoever, including without
limitation commercial, advertising or promotional purposes (the
"License"). The License shall be deemed effective as of the date CC0 was
applied by Affirmer to the Work. Should any part of the License for any
reason be judged legally invalid or ineffective under applicable law, such
partial invalidity or ineffectiveness shall not invalidate the remainder
of the License, and in such case Affirmer hereby affirms that he or she
will not (i) exercise any of his or her remaining Copyright and Related
Rights in the Work or (ii) assert any associated claims and causes of
action with respect to the Work, in either case contrary to Affirmer's
express Statement of Purpose.

4. Limitations and Disclaimers.

 a. No trademark or patent rights held by Affirmer are waived, abandoned,
    surrendered, licensed or otherwise affected by this document.
 b. Affirmer offers the Work as-is and makes no representations or
    warranties of any kind concerning the Work, express, implied,
    statutory or otherwise, including without limitation warranties of
    title, merchantability, fitness for a particular purpose, non
    infringement, or the absence of latent or other defects, accuracy, or
    the present or absence of errors, whether or not discoverable, all to
    the greatest extent permissible under applicable law.
 c. Affirmer disclaims responsibility for clearing rights of other persons
    that may apply to the Work or any use thereof, including without
    limitation any person's Copyright and Related Rights in the Work.
    Further, Affirmer disclaims responsibility for obtaining any necessary
    consents, permissions or other rights required for any use of the
    Work.
 d. Affirmer understands and acknowledges that Creative Commons is not a
    party to this document and has no duty or obligation with respect to
    this CC0 or use of the Work.
```
