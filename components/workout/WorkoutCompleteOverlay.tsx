import { findExercisesMissingRir } from '@/utils/workoutProgression';
import { Box, HStack, Text, VStack } from '@gluestack-ui/themed';
import * as Haptics from 'expo-haptics';
import { TouchableOpacity } from 'react-native';
import Animated, {
    useAnimatedStyle,
    useSharedValue,
    withSpring,
    withTiming,
    type SharedValue
} from 'react-native-reanimated';

type Exercise = {
  exerciseName?: string;
  sets: ({ weight?: number; done?: boolean } & Record<string, any>)[];
  rir?: number;
};

type Props = {
  isActive: boolean;
  workoutCompleteOpacity: SharedValue<number>;
  celebrationOpacity: SharedValue<number>;
  celebrationScale: SharedValue<number>;
  exercises: Exercise[];
  onRirSelect: (exerciseIndex: number, rir: number) => void;
  onFinishWorkout: () => void;
  onBackToWorkout: () => void;
  isPartial: boolean;
};

export default function WorkoutCompleteOverlay({
  isActive,
  workoutCompleteOpacity,
  celebrationOpacity,
  celebrationScale,
  exercises,
  onRirSelect,
  onFinishWorkout,
  onBackToWorkout,
  isPartial,
}: Props) {
  const missingRirExercises = findExercisesMissingRir(exercises);
  const currentRirExercise = missingRirExercises[0];
  const buttonScale = useSharedValue(1);
  const feedbackOpacity = useSharedValue(0);
  const overlayStyle = useAnimatedStyle(() => {
    return { opacity: workoutCompleteOpacity.value };
  });

  const celebrationStyle = useAnimatedStyle(() => {
    return { opacity: celebrationOpacity.value, transform: [{ scale: celebrationScale.value }] };
  });

  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          justifyContent: 'center',
          alignItems: 'center',
          pointerEvents: isActive ? 'auto' : 'none',
        },
        overlayStyle,
      ]}
      accessibilityElementsHidden={!isActive}
      accessibilityViewIsModal={isActive}
      importantForAccessibility={isActive ? 'auto' : 'no-hide-descendants'}
    >
      <Box
        position="absolute"
        top={0}
        left={0}
        right={0}
        bottom={0}
        bg="$backgroundLight0"
        sx={{ _dark: { bg: '$backgroundDark0' } }}
      />
      
      <Animated.View style={celebrationStyle}>
        <VStack alignItems="center" space="xl" w="100%" maxWidth={360} p={24} pb={48}>
          <VStack alignItems="center" space="lg">
            <Box
              bg="$primary0"
              sx={{ _dark: { bg: '$textDark0' } }}
              borderRadius={999}
              w={100}
              h={100}
              justifyContent="center"
              alignItems="center"
              shadowColor="$primary0"
              shadowOpacity={0.4}
              shadowRadius={20}
              shadowOffset={{ width: 0, height: 10 }}
            >
              <Text
                color="$backgroundLight0"
                sx={{ _dark: { color: '$backgroundDark0' } }}
                fontWeight="$bold"
                size="4xl"
              >
                ✓
              </Text>
            </Box>
            <VStack alignItems="center" space="sm">
              <Text 
                color="$textLight0" 
                sx={{ _dark: { color: '$textDark0' } }}
                fontWeight="$bold" 
                size="2xl" 
                textAlign="center"
              >
                {isPartial ? 'Finish Workout?' : 'Workout Complete!'}
              </Text>
              <Text 
                color="$textLight300" 
                sx={{ _dark: { color: '$textDark300' } }}
                fontWeight="$medium" 
                size="md" 
                textAlign="center"
              >
                {currentRirExercise ? 'Quick question before we finish...' : 'Great job!'}
              </Text>
            </VStack>
          </VStack>

          {currentRirExercise && (() => {
            const handleRirPress = async (rir: number) => {
              buttonScale.value = withSpring(0.9, { damping: 15, stiffness: 300 });
              feedbackOpacity.value = withTiming(1, { duration: 200 });
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              
              setTimeout(() => {
                buttonScale.value = withSpring(1, { damping: 15, stiffness: 300 });
                feedbackOpacity.value = withTiming(0, { duration: 200 });
                onRirSelect(currentRirExercise.index, rir);
              }, 300);
            };
            
            return (
              <VStack space="lg" w="100%">
                <VStack space="xs" alignItems="center">
                  <Text 
                    color="$textLight0" 
                    sx={{ _dark: { color: '$textDark0' } }}
                    fontWeight="$bold" 
                    size="md" 
                    textAlign="center"
                  >
                    {currentRirExercise.exercise.exerciseName}
                  </Text>
                  <Text 
                    color="$textLight300" 
                    sx={{ _dark: { color: '$textDark300' } }}
                    fontWeight="$medium" 
                    size="sm" 
                    textAlign="center"
                  >
                    How many reps left in the tank?
                  </Text>
                  {missingRirExercises.length > 1 && (
                    <Text 
                      color="$textLight400" 
                      sx={{ _dark: { color: '$textDark400' } }}
                      fontWeight="$medium" 
                      size="xs" 
                      textAlign="center"
                    >
                      {missingRirExercises.length} questions remaining
                    </Text>
                  )}
                </VStack>
                <HStack space="sm" justifyContent="center">
                  {[0, 1, 2, 3, 4].map((v) => (
                    <TouchableOpacity
                      key={v}
                      onPress={() => handleRirPress(v)}
                      accessibilityRole="button"
                      accessibilityLabel={v === 4 ? '4 or more reps left' : `${v} rep${v === 1 ? '' : 's'} left`}
                    >
                      <Box
                        bg="$backgroundLight100"
                        borderColor="$borderLight200"
                        sx={{ _dark: { bg: '$backgroundDark100', borderColor: '$borderDark200' } }}
                        borderWidth={1}
                        borderRadius={12}
                        w={55}
                        h={55}
                        justifyContent="center"
                        alignItems="center"
                        p={4}
                      >
                        <Text 
                          color="$textLight0" 
                          sx={{ _dark: { color: '$textDark0' } }}
                          fontWeight="$bold" 
                          size="md"
                        >
                          {v === 4 ? '4+' : v}
                        </Text>
                      </Box>
                    </TouchableOpacity>
                  ))}
                </HStack>
              </VStack>
            );
          })()}

          <TouchableOpacity onPress={onFinishWorkout} accessibilityRole="button">
            <Box
              bg="$primary0"
              sx={{ _dark: { bg: '$textDark0' } }}
              borderRadius={16}
              h={64}
              w="100%"
              justifyContent="center"
              alignItems="center"
              px={32}
              py={20}
            >
              <Text 
                color="$backgroundLight0" 
                sx={{ _dark: { color: '$backgroundDark0' } }}
                fontWeight="$bold" 
                size="md"
                textAlign="center"
                lineHeight={20}
              >
                {currentRirExercise ? 'Skip & Finish' : 'Finish Workout'}
              </Text>
            </Box>
          </TouchableOpacity>
          <TouchableOpacity onPress={onBackToWorkout} accessibilityRole="button" hitSlop={8}>
            <Text size="sm" fontWeight="$medium" color="$textLight200" sx={{ _dark: { color: '$textDark200' } }}>
              Back to Workout
            </Text>
          </TouchableOpacity>
        </VStack>
      </Animated.View>
    </Animated.View>
  );
}


