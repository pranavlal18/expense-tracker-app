export function greetingForHour(hour: number): string {
  if (hour >= 0 && hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
}
