import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { useWeightUnit } from '@/hooks/useWeightUnit';
import { formatLoad } from '@/utils/weights';
import { Box, HStack, Text, VStack } from '@gluestack-ui/themed';
import { useQuery } from 'convex/react';
import { useLocalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native';

export default function WorkoutDetailScreen() {
  const { sessionId } = useLocalSearchParams<{ sessionId: Id<'sessions'> }>();
  const session = useQuery(api.sessions.getSession, sessionId ? { sessionId } : 'skip');
  const { weightUnit, convertWeight } = useWeightUnit();

  if (!session) {
    return (
      <Box bg="$backgroundLight0" sx={{ _dark: { bg: '$backgroundDark0' } }} flex={1} p={24} justifyContent="center">
        <Text textAlign="center" color="$textLight300" sx={{ _dark: { color: '$textDark300' } }}>
          {session === null ? 'Workout not found' : 'Loading workout...'}
        </Text>
      </Box>
    );
  }

  const describeWeight = (weightKg: number | undefined, loadingMode?: string) =>
    weightKg ? formatLoad(convertWeight(weightKg, 'kg', weightUnit), weightUnit, loadingMode) : 'Bodyweight';

  return (
    <Box bg="$backgroundLight0" sx={{ _dark: { bg: '$backgroundDark0' } }} flex={1}>
      <ScrollView>
        <VStack space="lg" p={24} pb={80}>
          <Text size="2xl" fontWeight="$bold" color="$textLight0" sx={{ _dark: { color: '$textDark0' } }}>
            {new Date(session.completedAt ?? session.startedAt).toLocaleDateString('en-US', {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
              year: 'numeric',
            })}
          </Text>
          {session.exercises.map((exercise, exerciseIndex) => {
            if (!exercise.sets.some((set) => set.done)) return null;
            return (
              <Box
                key={exerciseIndex}
                bg="$cardLight"
                sx={{ _dark: { bg: '$cardDark', borderColor: '$borderDark0' } }}
                borderColor="$borderLight0"
                borderWidth={1}
                borderRadius={16}
                p={20}
              >
                <VStack space="sm">
                  <Text size="md" fontWeight="$semibold" color="$textLight0" sx={{ _dark: { color: '$textDark0' } }}>
                    {exercise.exerciseName}
                  </Text>
                  {exercise.sets.map((set, setIndex) => (
                    <HStack key={setIndex} justifyContent="space-between">
                      <Text size="sm" color="$textLight300" sx={{ _dark: { color: '$textDark300' } }}>
                        Set {setIndex + 1}
                      </Text>
                      <Text size="sm" color="$textLight200" sx={{ _dark: { color: '$textDark200' } }}>
                        {set.done
                          ? `${set.completedReps ?? set.reps} reps • ${describeWeight(set.completedWeight, exercise.loadingMode)}`
                          : 'Skipped'}
                      </Text>
                    </HStack>
                  ))}
                </VStack>
              </Box>
            );
          })}
        </VStack>
      </ScrollView>
    </Box>
  );
}
