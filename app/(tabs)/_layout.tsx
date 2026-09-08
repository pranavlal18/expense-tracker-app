import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Animated, View, type ColorValue } from 'react-native';

const TEAL = '#10B8A0';
const GREY = '#9CA3AF';

function TabIcon({ name, label, focused, color }: { name: keyof typeof Ionicons.glyphMap; label: string; focused: boolean; color: ColorValue }) {
  const scale = useRef(new Animated.Value(1)).current;
  const labelOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(scale, { toValue: 1, damping: 15, stiffness: 200, useNativeDriver: true }).start();
    Animated.timing(labelOpacity, { toValue: 0, duration: 150, useNativeDriver: true }).start();
  }, [focused, scale, labelOpacity]);

  return (
    <View style={{ alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ transform: [{ scale }] }}>
        <Ionicons name={name} size={24} color={color} />
      </Animated.View>
      <Animated.Text
        numberOfLines={1}
        style={{
          color,
          fontSize: 10,
          fontWeight: '700',
          marginTop: 0,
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
          height: 56,
          backgroundColor: '#fff',
          borderTopWidth: 1,
          borderTopColor: '#E5E7EB',
          elevation: 0,
          shadowOpacity: 0,
        },
        tabBarItemStyle: { paddingVertical: 8 },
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
