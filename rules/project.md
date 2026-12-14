# Project-Level Rules

> Project-specific specialisation and corrections. Loaded after `org.md` and
> `team.md` as strict-additive guidance.
> Populated by practices-discovery and the self-learning loop.
>
> Use sparingly: most teams don't need a project layer. Reach for it
> only when this specific project needs stable, durable guidance beyond the
> team practice (for example, package-specific release checks or an additional
> regression suite for a legacy component).

## Way of Working

<!-- Project-specific specialisation. Example: -->
<!-- This monorepo requires package-scoped branch names and a package owner -->
<!-- review in addition to the team's normal merge policy. -->
<!-- A project that merges into another branch than team.md names says so on its own line, read before team.md's: -->
<!-- - **Integration branch**: develop -->

- Use GitHub Flow with main as the integration branch; feature branches from main, merge via Pull Request; main is always deployable (learned 2026-12-14) <!-- cid:261211-workshop-facilitar-la-re:delivery-planning:5b4118ed0fe0dc338c16d0e18bf4184c1d3c8664f036d022f8ca09da54f1747d -->

- Team ownership: Units claimed dynamically from a shared pool; no developer pre-assignment; each developer works in their own workspace with their own AI agent; leader coordinates but does not take the first Unit (learned 2026-12-14) <!-- cid:261211-workshop-facilitar-la-re:delivery-planning:075454316251a2b19a1be5810d20a0dc8204b61c2d7a50352f0b21cbba2ab472 -->

- Teams Across Repos: the AI-DLC workspace and the source code repository are independent Git repos; use the Teams Across Repos flow (learned 2026-12-14) <!-- cid:261211-workshop-facilitar-la-re:delivery-planning:6f3ab06a1afd694ca95148634007466be3a03df8eccb542cd1bf904acb889f94 -->

- **Integration branch**: main

## Walking Skeleton

<!-- Project-specific specialisation. Example: -->
<!-- The walking skeleton must exercise the legacy service adapter as well -->
<!-- as the new service boundary. -->

- Skeleton stance off: no walking skeleton gate blocks independent Units; Units develop concurrently without a gated end-to-end slice (learned 2026-12-14) <!-- cid:261211-workshop-facilitar-la-re:delivery-planning:b4ab8cdc992c306d6baf205ff1ab346317c3cffa4f2ca445e852ad1e644e5f08 -->

## Testing Posture

<!-- Project-specific specialisation. -->

## Guard Policy

<!-- Project-specific. Mode: strict, relaxed, or off. Strict here holds for every intent, whatever one person asks in chat; relaxed or off here applies to every intent whose policy came from its scope, unless the person sets another; changing this line changes it. A section under the retired Change Control heading, written by an earlier release, is still read. -->

## Deployment

<!-- Project-specific specialisation. -->

## Code Style

<!-- Project-specific specialisation. -->

## Tech Stack

<!-- Technology choices locked for this project. -->

## Decided

<!-- Decisions made in earlier stages that should not be re-asked. -->
<!-- Format: DECIDED: [decision] (Stage [slug], [date]) -->

## Scope Overrides

<!-- Custom scope rules for this project. -->

## Forbidden

<!-- Populated by practices-discovery affirmation gate. -->
<!-- Format: - NEVER [behavior] (affirmed [date]) -->
<!-- Example: - NEVER throw exceptions across service layer boundaries (affirmed 2026-05-17) -->

- NEVER push directly to `main`; all feature work merges via Pull Request (affirmed 2026-12-11)

- NEVER bypass staging deployment gate (affirmed 2026-12-11)

## Mandated

<!-- Populated by practices-discovery affirmation gate. -->
<!-- Format: - ALWAYS [behavior] (affirmed [date]) -->
<!-- Example: - ALWAYS use Result<T,E> for fallible operations in service layer (affirmed 2026-05-17) -->

- ALWAYS use `main` as the integration branch for feature work; feature branches merge into `main` (affirmed 2026-12-11)

- ALWAYS keep `main` deployable; hotfixes branch from `main` and merge back to `main` (affirmed 2026-12-11)

## Corrections

<!-- Project-specific corrections from human feedback. -->
<!-- Format: NEVER/ALWAYS [behavior] (learned [date]) -->
- Unit gate rhythm: per-stage human approval at each stage checkpoint per Unit (learned 2026-12-14) <!-- cid:261211-workshop-facilitar-la-re:delivery-planning:c2a327e1009648341997867b8ed1a3e39cb01d7b46899981c2f52bf89fd3e0c2 -->
