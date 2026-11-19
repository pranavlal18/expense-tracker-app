# Navigation Bar Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the bottom navigation bar to match the user's mockup style (grey floating pill bar, green active tint, no selection background block) while keeping active-only animated labels and passing all existing Jest tests. Then, deploy an EAS update OTA to the preview branch.

**Architecture:** Update `app/(tabs)/_layout.tsx` to configure `screenOptions` with grey background, remove `tabBarActiveBackgroundColor`, increase layout spacing, and refine the `TabIcon` component sizing to prevent text truncation.

**Tech Stack:** Expo Router, React Native, Animated API, Expo CLI, EAS CLI.

## Global Constraints
- Target colors: Active `TEAL` (`#10B8A0`), Inactive `GREY` (`#9CA3AF`), Bar Background (`#F3F4F6`).
- No selection block background.
- Keep the `Animated.spring` and `useNativeDriver: true` implementation in `TabIcon` to ensure tests continue to pass.
- Maintain existing tab configuration (5 tabs: `index`, `add`, `calendar`, `dues`, `stats`). Do not rename any tab.

---

### Task 1: Refactor Bottom Tab Layout and Stylings

**Files:**
- Modify: `app/(tabs)/_layout.tsx:1-118`
- Test: `__tests__/tabs.test.ts`

**Interfaces:**
- Consumes: `@expo/vector-icons` Ionicons, `expo-router` Tabs.
- Produces: Updated `TabLayout` component exporting the configured Tab layout.

- [ ] **Step 1: Verify current tests pass**

Run: `npx jest __tests__/tabs.test.ts --no-coverage`
Expected: PASS

- [ ] **Step 2: Edit `app/(tabs)/_layout.tsx` to implement mockup styles**

Update `app/(tabs)/_layout.tsx` to:
- Change the background color of the `tabBarStyle` to `#F3F4F6`.
- Remove `tabBarActiveBackgroundColor: MINT`.
- Increase `tabBarItemStyle.paddingHorizontal` to `8` to give tab items more breathing room.
- Set `minWidth: 54` and increase spacing inside the `TabIcon` container to prevent label truncation.

```tsx
// app/(tabs)/_layout.tsx
import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Animated, View, type ColorValue } from 'react-native';

const TEAL = '#10B8A0';
const MINT = '#E6F7F3';
const GREY = '#9CA3AF';

function TabIcon({ name, label, focused, color }: { name: keyof typeof Ionicons.glyphMap; label: string; focused: boolean; color: ColorValue }) {
  const scale = useRef(new Animated.Value(1)).current;
  const labelOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(scale, { toValue: focused ? 1.15 : 1, damping: 15, stiffness: 200, useNativeDriver: true }).start();
    Animated.timing(labelOpacity, { toValue: focused ? 1 : 0, duration: 150, useNativeDriver: true }).start();
  }, [focused, scale, labelOpacity]);

  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, paddingVertical: 2, minWidth: 54 }}>
      <Animated.View style={{ transform: [{ scale }] }}>
        <Ionicons name={name} size={22} color={color} />
      </Animated.View>
      <Animated.Text
        numberOfLines={1}
        style={{
          color,
          fontSize: 10,
          fontWeight: '700',
          marginTop: 2,
          textAlign: 'center',
          opacity: labelOpacity,
          transform: [{ translateY: labelOpacity.interpolate({ inputRange: [0, 1], outputRange: [4, 0] }) }],
        }}
      >
        {label}
      </Animated.Text>
    </View>
  );
}

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: TEAL },
        headerTintColor: '#fff',
        tabBarShowLabel: false,
        tabBarActiveTintColor: TEAL,
        tabBarInactiveTintColor: GREY,
        tabBarHideOnKeyboard: true,
        tabBarStyle: {
          height: 80,
          marginHorizontal: 12,
          marginBottom: 12,
          borderRadius: 24,
          paddingTop: 6,
          paddingBottom: 6,
          backgroundColor: '#F3F4F6',
          borderTopWidth: 0,
          elevation: 8,
          shadowColor: '#000',
          shadowOpacity: 0.08,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
        },
        tabBarItemStyle: { borderRadius: 18, marginHorizontal: 1, paddingVertical: 2, paddingHorizontal: 8 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Expenses',
          tabBarIcon: ({ focused, color }) => (
            <TabIcon name={focused ? 'receipt' : 'receipt-outline'} label="Expenses" focused={focused} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="add"
        options={{
          title: 'Add',
          tabBarIcon: ({ focused, color }) => (
            <TabIcon name={focused ? 'add-circle' : 'add-circle-outline'} label="Add" focused={focused} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="calendar"
        options={{
          title: 'Calendar',
          tabBarIcon: ({ focused, color }) => (
            <TabIcon name={focused ? 'calendar' : 'calendar-outline'} label="Calendar" focused={focused} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="dues"
        options={{
          title: 'Dues',
          tabBarIcon: ({ focused, color }) => (
            <TabIcon name={focused ? 'people' : 'people-outline'} label="Dues" focused={focused} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="stats"
        options={{
          title: 'Stats',
          tabBarIcon: ({ focused, color }) => (
            <TabIcon name={focused ? 'bar-chart' : 'bar-chart-outline'} label="Stats" focused={focused} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
```

- [ ] **Step 3: Run Jest tests to verify compliance**

Run: `npx jest __tests__/tabs.test.ts --no-coverage`
Expected: PASS

- [ ] **Step 4: Commit UI Changes**

```bash
git add app/`(tabs)`/_layout.tsx
git commit -m "style: redesign bottom tab bar to match grey pill mockup"
```

---

### Task 2: Publish EAS OTA Update to Preview Branch

**Files:**
- Modify: None
- Test: Remote OTA update deploy status

**Interfaces:**
- Consumes: EAS CLI build configuration.
- Produces: Live OTA update preview deployment.

- [ ] **Step 1: Check EAS build & project status**

Run: `npx eas-cli project:info`
Expected: Outputs valid project and owner context.

- [ ] **Step 2: Publish EAS Update to `preview` branch**

Run: `npx eas-cli update --branch preview --message "Redesign bottom navigation bar to grey pill style"`
Expected: Prints update URL and bundle summaries with success status.

- [ ] **Step 3: Verify the update URL**

Verify deployment output contains successful references to the generated JS/assets bundles.
