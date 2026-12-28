import type { api } from '@/convex/_generated/api';
import { Box, HStack, Pressable, Text, VStack } from '@gluestack-ui/themed';
import type { FunctionReturnType } from 'convex/server';
import { router } from 'expo-router';

type HistorySession = FunctionReturnType<typeof api.stats.myHistory>[number];

export function WorkoutHistoryCard({ session }: { session: HistorySession }) {
  const performed = session.exercises.filter((exercise) => exercise.sets.some((set) => set.done));
  const completedSets = performed.reduce((total, exercise) => total + exercise.sets.filter((set) => set.done).length, 0);
  const completedAt = session.completedAt ?? session.startedAt;
  const minutes = Math.round((completedAt - session.startedAt) / 60000);
  const summary = `${performed.length} exercise${performed.length === 1 ? '' : 's'} • ${completedSets} set${completedSets === 1 ? '' : 's'}`;
  const date = new Date(completedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short' });

  return (
    <Pressable
      onPress={() => router.push(`/history/${session._id}`)}
      accessibilityRole="button"
      accessibilityLabel={`${date}, ${summary}`}
    >
      <Box bg="$backgroundLight0" sx={{ _dark: { bg: '$backgroundDark0' } }} borderRadius={12} p={16}>
        <VStack space="sm">
          <HStack justifyContent="space-between" alignItems="center">
            <VStack space="xs">
              <Text size="sm" fontWeight="$medium" color="$textLight0" sx={{ _dark: { color: '$textDark0' } }}>
                {summary}
              </Text>
              <Text size="xs" color="$textLight300" sx={{ _dark: { color: '$textDark300' } }}>
                {minutes > 0 ? `${date} • ${minutes}min` : date}
              </Text>
            </VStack>
            <Text size="lg" fontWeight="$bold" color="$textLight300" sx={{ _dark: { color: '$textDark300' } }}>
              ›
            </Text>
          </HStack>
          <Text size="xs" color="$textLight200" sx={{ _dark: { color: '$textDark200' } }} numberOfLines={1}>
            {performed.slice(0, 3).map((exercise) => exercise.exerciseName || 'Exercise').join(', ')}
            {performed.length > 3 ? ` +${performed.length - 3} more` : ''}
          </Text>
        </VStack>
      </Box>
    </Pressable>
  );
}
