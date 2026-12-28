import { WorkoutHistoryCard } from '@/components/WorkoutHistoryCard';
import { api } from '@/convex/_generated/api';
import { Box, Text } from '@gluestack-ui/themed';
import { useQuery } from 'convex/react';
import { useMemo } from 'react';
import { FlatList, StyleSheet } from 'react-native';

export default function WorkoutHistoryScreen() {
  const history = useQuery(api.stats.myHistory);
  const completed = useMemo(
    () => history?.filter((session) => session.status === 'completed').reverse(),
    [history],
  );

  return (
    <Box bg="$backgroundLight0" sx={{ _dark: { bg: '$backgroundDark0' } }} flex={1}>
      <FlatList
        data={completed}
        keyExtractor={(session) => session._id}
        renderItem={({ item }) => (
          <Box
            bg="$cardLight"
            sx={{ _dark: { bg: '$cardDark', borderColor: '$borderDark0' } }}
            borderColor="$borderLight0"
            borderWidth={1}
            borderRadius={16}
            p={8}
          >
            <WorkoutHistoryCard session={item} />
          </Box>
        )}
        ItemSeparatorComponent={() => <Box h={12} />}
        ListEmptyComponent={
          <Text textAlign="center" color="$textLight300" sx={{ _dark: { color: '$textDark300' } }}>
            {completed ? 'No completed workouts yet' : 'Loading workouts...'}
          </Text>
        }
        contentContainerStyle={styles.content}
      />
    </Box>
  );
}

const styles = StyleSheet.create({
  content: { padding: 24, paddingBottom: 80 },
});
