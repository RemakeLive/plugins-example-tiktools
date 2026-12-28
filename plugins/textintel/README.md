# Text Intelligence

Text Intelligence analyzes comments and viewer names locally with the
upstream `textintel` engine and returns structured evidence under
`event.intel`. It also carries one deliberately narrow decision-stage
processor: repeated comments and repetitive flooding patterns can propose
**TTS suppression only**.

It is still **not** a general moderation engine:

- it does not block messages in the feed;
- it does not own spam or bad-word policy;
- it does not mutate raw event fields;
- it does not execute enforcement itself.

The host validates and applies the typed decision. Broader moderation decisions
belong to RemakeLive Studio host rules (`core.decision`) or to another decision-stage
plugin/agent. The host is the only enforcement boundary.

## Pipeline

```text
chat event
  → TextIntel evidence processor
  → event.intel evidence merge
  → host core.decision rules / decision processors
  → central enforcement for feed, automation, TTS and points
```

Evidence processors run in parallel over the original event. Decision-stage
processors run after evidence has merged and may only propose a typed decision.

## Evidence exposed

Stable, provider-neutral fields are promoted under `event.intel` when valid:

- `event.intel.comment.normalized`, `nfc`, `nfkc`, `casefolded`
- `event.intel.comment.language`
- `event.intel.comment.composition`
- `event.intel.comment.unicode`
- `event.intel.comment.obfuscation`
- `event.intel.comment.spam.score`
- `event.intel.comment.rebus`
- `event.intel.comment.tts`
- `event.intel.user.nickname.tts`

Provider-native detail remains under:

```text
event.intel.providers.textintel
```

Depending on the input this can include calibrated spam labels/features,
entities, transformations, transliterations, lexicon coverage, diagnostics and
spoken candidates. These fields are evidence inputs for rules, not verdicts.

## Using evidence in a host decision

Create an ordinary automation event rule, filter on evidence, and attach the
built-in `core.decision` action. Example intent:

```text
trigger: live.chat
filter:  event.intel.comment.spam.score >= 0.8
action:  core.decision {
  action: suppress,
  targets: feed,tts,automation,points,
  reason: high-spam-score
}
```

`core.decision` never executes as a normal action. RemakeLive Studio evaluates it as a
control-plane decision and applies it centrally. Use automation dry-run/sample
events to inspect the resulting `event.intel.decisions`.

## Settings

The settings schema controls extraction only:

- which channels are analyzed;
- Unicode/language/rebus/obfuscation/spam extraction;
- spoken-candidate selection and emoji treatment;
- engine mode and input/cache bounds.

There are intentionally no `filterSpam`, `spamThreshold`, `filterBadWords`,
or `badWords` settings. The only built-in policy is the narrow repetition
filter (`repetitionFilter`, `repetitionWindowSeconds`, `repetitionMinCount`),
which targets TTS and leaves feed/automation/points untouched. Its structured
evidence is exposed at
`event.intel.providers.textintel.comment.repetitionEvidence`.

### Chat identity

Text Intelligence 0.5 subscribes to `live.chat` on RemakeLive Studio 4.8 and later.
The repetition filter groups comments by platform, connection, session,
creator and room. A retry within the window reuses the first assessment
for that source event ID, falling back to the host event ID when the
source omits one. Two different messages with identical text still count.
The window holds up to 128 messages in total. Changing settings clears it.

## Failure semantics

Processor failure, timeout, overload or invalid output fails open for the raw
event and marks processing as degraded where applicable. Missing evidence is
not evidence of a clean message. If evidence processing degrades before a
decision exists, the host records an explicit degraded decision state rather
than treating the message as allowed.

## Development

Use the [pinned Prebind CLI](../../README.md) and run these commands at
the repository root.

```bash
bun scripts/providers.ts build textintel-engine
bun scripts/providers.ts install textintel-engine
cargo test --locked -p tiktools-textintel-plugin
```

The upstream `textintel` revision is pinned in the provider workspace.
Review upstream changes and repeat latency measurements before bumping it.
