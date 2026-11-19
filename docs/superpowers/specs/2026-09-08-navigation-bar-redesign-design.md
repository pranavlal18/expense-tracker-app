# Design Spec: Navigation Bar Redesign & EAS Update

## Goal
Redesign the bottom navigation bar to match the user's mockup style while maintaining existing tab navigation behavior, active-only label animation, and passing all tests. Additionally, deploy an EAS OTA update to the `preview` branch.

## Navigation Bar Mockup Requirements
1. **Background Color:** Light grey (`#F3F4F6`).
2. **Pill Container Styling:** Rounded floating container (`borderRadius: 24`, `marginHorizontal: 12`, `marginBottom: 12`, `height: 80`).
3. **No Selection Highlight Block:** Remove the mint background block behind active items (`tabBarActiveBackgroundColor`).
4. **Color Tints:** Active color `TEAL` (`#10B8A0`), Inactive color `GREY` (`#9CA3AF`).
5. **Icon & Label Spacing:** Give labels more padding to prevent truncation (e.g., 'Expenses' instead of 'Exp...').
6. **Active-Only Labels:** Only the active tab displays its label using the existing spring animation.
7. **Keep Test Assertions intact:** Existing layout tests in `__tests__/tabs.test.ts` assert 5 specific tabs, `#10B8A0`, `Animated`, `useNativeDriver`, etc. These must be preserved.

## Technical Details

### Tab Style Customization in `app/(tabs)/_layout.tsx`
- Change `tabBarActiveBackgroundColor` of screen options from `MINT` to `undefined` or remove it.
- Change `tabBarStyle.backgroundColor` from `'#fff'` to `'#F3F4F6'`.
- Increase `tabBarItemStyle.paddingHorizontal` to `8` (was `1`).
- Adjust spacing inside the `TabIcon` component:
  - Add a `minWidth` of `54` or style refinement to `TabIcon` to ensure `Expenses` has enough room without truncating.
  - Set container padding to `6` or similar.

### Verification Commands
- Local validation via Jest tests:
  ```bash
  npx jest __tests__/tabs.test.ts --no-coverage
  ```

### EAS OTA Update
- Once verification succeeds, publish the update to the `preview` branch:
  ```bash
  npx eas-cli update --branch preview --message "Redesign bottom navigation bar"
  ```
