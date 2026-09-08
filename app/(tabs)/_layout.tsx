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
    <View style={{ alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2, paddingVertical: 2, minWidth: 0 }}>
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
        tabBarActiveBackgroundColor: MINT,
        tabBarHideOnKeyboard: true,
        tabBarStyle: {
          height: 80,
          marginHorizontal: 12,
          marginBottom: 12,
          borderRadius: 24,
          paddingTop: 6,
          paddingBottom: 6,
          backgroundColor: '#fff',
          borderTopWidth: 0,
          elevation: 8,
          shadowColor: '#000',
          shadowOpacity: 0.08,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
        },
        tabBarItemStyle: { borderRadius: 18, marginHorizontal: 1, paddingVertical: 2 },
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
