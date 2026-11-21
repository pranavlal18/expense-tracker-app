# Kit light theme app implementation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the existing app to the approved light kit look without changing behaviour or native config.

**Architecture:** One token module plus small shared presentational components; existing screens keep their logic and only their styling changes. Settings becomes a stack route reached from a gear in the header. No new dependencies.

**Tech Stack:** Expo 57, expo-router 57, React 19, RN 0.86, @expo/vector-icons, Jest source assertions.

**Spec:** `docs/superpowers/specs/2026-11-21-kit-light-theme-app-implementation-design.md`

## Global Constraints

- Do not change `app.json`, package.json, native config, storage keys or business logic.
- Preserve every source-level assertion listed in the spec, especially `#10B8A0`, `Animated`, `useNativeDriver`, `numberOfLines`, `tabBarIcon`, all chart imports/usages, keyboard strings and testIDs.
- Five bottom tabs only; Settings is a stack route.
- No income, balance, savings or budget-amount content in the new UI.
- Run `npm test` and `npx tsc --noEmit` after each task.

---

### Task 1: Tokens and shared kit components

- [ ] Create `constants/KitTheme.ts` with the light palette and sizes.
- [ ] Create `components/kit/KitHeader.tsx`: green header, centred title, optional back arrow, gear button navigating to `/settings`.
- [ ] Create `components/kit/KitCard.tsx` and `components/kit/KitRow.tsx` for white cards and tappable rows.
- [ ] Verify: `npm test` 342 pass; `npx tsc --noEmit` clean.

### Task 2: Tabs layout

- [ ] Restyle `app/(tabs)/_layout.tsx`: green header background, mint pill tab bar, five labelled tabs; keep all asserted strings and the existing Animated icon code.
- [ ] Add `headerRight` gear on each tab screen via `screenOptions`.
- [ ] Verify tests and types.

### Task 3: Expenses home

- [ ] Restyle `app/(tabs)/index.tsx`: kit header, hero total, category/dues tiles, Daily/Weekly/Monthly segmented control, kit-styled `ExpenseItem` rows.
- [ ] Update `components/ExpenseItem.tsx` visuals only.
- [ ] Verify tests and types.

### Task 4: Add expense

- [ ] Restyle `app/(tabs)/add.tsx` and `components/ExpenseForm.tsx` without touching keyboard/testID strings or form logic.
- [ ] Verify tests and types.

### Task 5: Calendar and Dues

- [ ] Restyle `app/(tabs)/calendar.tsx` to the kit calendar look; keep `react-native-calendars` theming tokens.
- [ ] Restyle `app/(tabs)/dues.tsx`; add the "People Directory" entry button navigating to `/people`.
- [ ] Verify tests and types.

### Task 6: Stats

- [ ] Restyle `app/(tabs)/stats.tsx` card styles and screen background only; keep every asserted import, chart usage, data variable and backup string.
- [ ] Verify tests and types.

### Task 7: Settings

- [ ] Create `app/settings.tsx`: three-card theme selector (Light active), Data rows, App version only, no "Rate the app".
- [ ] Register the route in `app/_layout.tsx` with the kit header and no gear on the screen itself.
- [ ] Verify tests and types.

### Task 8: People

- [ ] Restyle `app/people/index.tsx` and `app/people/[id].tsx` with kit tokens; preserve all keyboard strings, search, settle and statement behaviour.
- [ ] Verify tests and types.

### Task 9: Final verification

- [ ] Run full `npm test` and `npx tsc --noEmit`; both clean.
- [ ] Confirm `git status` shows no changes to `app.json`, package files or native folders.
