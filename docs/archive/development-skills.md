> **Archived 2026-12-23. Replaced by the Skills section of [CLAUDE.md](../../CLAUDE.md#skills).** It recommends a skill for Supabase sign-in, which Jeeker does not use.

# Development skills for Jeeker

Reviewed 10 November 2026 against the [architecture](architecture.md) and [product requirements](product-requirements.md). Jeeker has tested database migrations. The first app milestone connects a worker’s application, the client’s hire decision and the admin’s support view across web and mobile. The priorities below are based on that milestone. Install counts are approximate public directory snapshots.

| When | Skill | First use in Jeeker | Sources |
| --- | --- | --- | --- |
| First integration | supabase | Connect Auth and server functions to the existing private schema. Exercise the same support query as its reporter, another member, an admin and a revoked admin. Scope private portfolio storage to the right identity. | [Supabase skill](https://github.com/supabase/agent-skills/blob/main/skills/supabase/SKILL.md) · [Directory, about 361k installs](https://www.skills.sh/supabase/agent-skills/supabase) |
| First screens | expo-router | Give each job, profile and booking a stable route. Test opening a booking link after sign-in on web, iOS and Android. Authorise access again on the server. | [Expo Router skill](https://github.com/expo/skills/blob/main/plugins/expo/skills/expo-router/SKILL.md) · [Expo directory, about 32k](https://www.skills.sh/expo/skills) |
| First screens | expo-native-ui | Build the shift card and portfolio view using platform-appropriate layout and controls. Offer visible shortlist and pass buttons alongside gestures. Verify the compact list with a keyboard on web. | [Expo native UI skill](https://github.com/expo/skills/blob/main/plugins/expo/skills/expo-native-ui/SKILL.md) · [Expo directory, about 36k](https://www.skills.sh/expo/skills) |
| First live feed | expo-data-fetching | Retain the application draft when the network drops. Distinguish a cached feed from an empty one, then recheck capacity before confirming a hire. | [Expo networking skill](https://github.com/expo/skills/blob/main/plugins/expo/skills/expo-data-fetching/SKILL.md) · [Expo directory, about 32k](https://www.skills.sh/expo/skills) |
| First interactive components | react-native-testing | Test shortlist, undo and confirmation by accessible labels. Verify that the shift card shows R290 after a private R60 fare estimate on R350 pay, while agreed pay stays R350. Use the existing browser-testing skill for the full web journey. | [Callstack skill](https://github.com/callstack/react-native-testing-library/blob/main/skills/react-native-testing/SKILL.md) · [Directory, about 5.5k](https://www.skills.sh/callstack/react-native-testing-library/react-native-testing) |
| AI matching pilot | error-analysis | Review representative, de-identified examples of candidate comparisons and application drafts. Group errors such as invented credentials, missed expiry dates and unsupported claims about first-time workers. Recheck those cases after changing a model or prompt. | [Hamel Husain’s evaluation skill](https://github.com/hamelsmu/evals-skills/blob/main/skills/error-analysis/SKILL.md) · [Directory, about 700](https://www.skills.sh/hamelsmu/evals-skills/error-analysis) |

## Project-scoped installation

Run the selected commands from the Jeeker directory. These install agent instructions for Codex. Runtime dependencies, provider connections and application deployment are separate steps. [Skills CLI command reference](https://github.com/vercel-labs/skills/blob/main/docs/commands.md)

```sh
npx skills add supabase/agent-skills --skill supabase --agent codex
npx skills add expo/skills --skill expo-router expo-native-ui expo-data-fetching --agent codex
npx skills add callstack/react-native-testing-library --skill react-native-testing --agent codex
```

For the AI pilot:

```sh
npx skills add hamelsmu/evals-skills --skill error-analysis --agent codex
```

## Existing coverage and later decisions

The current Codex environment already provides supabase-postgres-best-practices for schema changes, playwright-interactive for browser checks, and web-design-guidelines for web accessibility reviews. Use those alongside the new skills. The database verification script remains the regression check for hiring limits, role boundaries, fees and refund balances. [Database verification](../../database/verify.sh)

Choose payment-specific guidance after selecting a provider that supports Jeeker’s South African marketplace and ZAR payouts. Evaluate its integration against the actual booking contract: 15% paid by the client, collection after completion, separate worker payout confirmation and proportional refunds. Select AI SDK guidance once the model integration is chosen.

## Product discovery and design

Start with two decisions in the [prototype and pilot checks](review.md). Can a worker tell whether a shift is worth the trip? Can a client recognise someone qualified for a first booking? Use interviews to understand past decisions, then observe people performing those tasks in a prototype.

| Skill | Availability | First use for Jeeker |
| --- | --- | --- |
| interview-script | Installed for Jeeker | Prepare separate conversations with workers and clients. Ask a worker to walk through the last shift they declined and a client to explain what persuaded them to hire someone they had never worked with. [GitHub skill](https://github.com/phuryn/pm-skills/blob/main/pm-product-discovery/skills/interview-script/SKILL.md) · [Directory, about 3.1k installs](https://www.skills.sh/phuryn/pm-skills/interview-script) |
| prioritize-assumptions | Installed for Jeeker | Rank beliefs by their consequence and the evidence behind them. For example, test whether clients can judge a new worker’s qualifications from the profile before investing in AI ranking. [GitHub skill](https://github.com/phuryn/pm-skills/blob/main/pm-product-discovery/skills/prioritize-assumptions/SKILL.md) · [Directory, about 2.9k installs](https://www.skills.sh/phuryn/pm-skills/prioritize-assumptions) |
| ce-prototype | Already available | Give a client the same three applicants in swipe and list views. Observe whether they can find the relevant evidence, shortlist someone, undo and identify when a hire becomes final. |
| impeccable | Already available | Shape the visual hierarchy of the worker feed and candidate profiles. Review the shift card on a small screen with images off. Pay, finish time, travel estimate and the application action should remain easy to find. |
| expo-design-system | Installed for Jeeker | Define shared typography, spacing and component states for recurring pieces such as shift cards and credential labels. Keep shortlist, hire and payment states consistent across screens. [Expo skill](https://github.com/expo/skills/blob/main/plugins/expo/skills/expo-design-system/SKILL.md) · [Directory, about 20.6k installs](https://www.skills.sh/expo/skills/expo-design-system) |

Project-scoped commands for the three additions:

```sh
npx skills add phuryn/pm-skills --skill interview-script prioritize-assumptions --agent codex
npx skills add expo/skills --skill expo-design-system --agent codex
```
