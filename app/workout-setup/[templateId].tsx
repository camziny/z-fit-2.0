import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { useAnonKey } from '@/hooks/useAnonKey';
import { useDiscardWorkout } from '@/hooks/useDiscardWorkout';
import { useThemeMode } from '@/hooks/useThemeMode';
import { useWeightUnit } from '@/hooks/useWeightUnit';
import { useWorkoutCredentials } from '@/hooks/useWorkoutCredentials';
import {
  buildPlannedWeightsInKg,
  capLightIsolationWeight,
  convertEstimate,
  estimateWeightForReps,
  getDisplayIncrement,
  getReferenceStrengthMultiplier,
  oneRepMaxFromHistory,
  roundGymDisplayWeight,
  type EstimateType,
  type PlannedWeightValue,
  type StrengthHistory,
} from '@/utils/workoutPlanning';
import { useUser } from '@clerk/clerk-expo';
import { Box, Button, HStack, Text, VStack } from '@gluestack-ui/themed';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useMutation, useQuery } from 'convex/react';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput } from 'react-native';
import { loadActiveSession, saveActiveSession } from '@/utils/activeWorkoutStorage';
import { formatLoad } from '@/utils/weights';
import { withTimeout } from '@/utils/withTimeout';
import {
  fetchPublicWorkoutSetupBaseData,
  startWorkoutFromTemplateOverHttp,
} from '@/utils/publicWorkoutSummaryFetch';
import {
  loadCachedWorkoutSetupBaseData,
  saveCachedWorkoutSetupBaseData,
  type WorkoutSetupBaseData,
} from '@/utils/workoutSetupCache';

const keyExercisesByBodyPart: Record<string, { press?: string[], pull?: string[] }> = {
  legs: { 
    press: ['Back Squat', 'Front Squat', 'Leg Press'], 
    pull: ['Trap Bar Deadlift', 'Romanian Deadlift', 'Stiff Leg Deadlift'] 
  },
  chest: { 
    press: ['Bench Press', 'Incline Bench Press', 'Push-up'], 
    pull: [] 
  },
  back: { 
    press: [], 
    pull: ['Pull-up', 'Lat Pulldown', 'Barbell Row'] 
  },
  arms: { 
    press: ['Overhead Press', 'Dumbbell Press'], 
    pull: ['Barbell Curl', 'Dumbbell Curl'] 
  },
  shoulders: { 
    press: ['Overhead Press', 'Shoulder Press'], 
    pull: ['Face Pull', 'Rear Delt Fly'] 
  },
  core: { press: [], pull: [] }
};

// Offline, history never arrives. Ask for an estimate rather than waiting on it.
const HISTORY_WAIT_MS = 4000;
const debugWorkoutLoading = process.env.EXPO_PUBLIC_WORKOUT_LOAD_DEBUG === 'true';

const getParamValue = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

const matchesExerciseKey = (exerciseName: string, key: string): boolean => {
  const normalizedName = exerciseName.toLowerCase();
  const normalizedKey = key.toLowerCase();
  if (normalizedName.includes(normalizedKey)) return true;
  const keyWords = normalizedKey.split(/\s+/).filter(Boolean);
  if (keyWords.length !== 1) return false;
  return normalizedName.split(/[\s()+-]+/).some((part) => part === keyWords[0]);
};

const getMovementTypeForBodyPart = (
  bodyPart: string | undefined,
  exercise: any,
): 'press' | 'pull' | undefined => {
  const bodyPartKeys = keyExercisesByBodyPart[bodyPart || ''] || { press: [], pull: [] };
  const name = String(exercise?.name || '').toLowerCase();
  if (bodyPartKeys.press?.some(key => matchesExerciseKey(name, key))) return 'press';
  if (bodyPartKeys.pull?.some(key => matchesExerciseKey(name, key))) return 'pull';
  return undefined;
};

export default function WorkoutSetupScreen() {
  const params = useLocalSearchParams();
  const templateId = getParamValue((params as any)?.templateId);
  const routeTemplateName = getParamValue((params as any)?.templateName);
  const routeExerciseCount = getParamValue((params as any)?.exerciseCount);
  const routeSetCount = getParamValue((params as any)?.setCount);
  const routeEstimatedMinutes = getParamValue((params as any)?.estimatedMinutes);
  const { user } = useUser();
  const { anonKey: storedAnonKey, isLoaded: isAnonLoaded } = useAnonKey();
  const { weightUnit, convertWeight } = useWeightUnit();
  const { effectiveColorScheme } = useThemeMode();
  const isDark = effectiveColorScheme === 'dark';
  const setupRequestedAtRef = useRef(Date.now());
  const hasLoggedLiveBaseResultRef = useRef(false);
  const hasLoggedHttpBaseResultRef = useRef(false);
  const hadCachedBaseDataRef = useRef(false);
  const [cachedSetupBaseData, setCachedSetupBaseData] = useState<WorkoutSetupBaseData | undefined>();
  const [httpSetupBaseData, setHttpSetupBaseData] = useState<WorkoutSetupBaseData | undefined>();

  const liveSetupBaseData = useQuery(
    api.sessions.getSetupBaseData,
    templateId
      ? {
          templateId: templateId as Id<'templates'>,
        }
      : 'skip'
  );
  const setupBaseData =
    liveSetupBaseData !== undefined
      ? liveSetupBaseData
      : httpSetupBaseData !== undefined
        ? httpSetupBaseData
        : cachedSetupBaseData;
  const baseTemplate = setupBaseData?.template;
  // This screen stays open under the workout, where every finished set would re-run the query.
  const isFocused = useIsFocused();
  const liveSetupData = useQuery(
    api.sessions.getSetupData,
    isFocused && templateId && baseTemplate && (user || isAnonLoaded)
      ? {
          templateId: templateId as Id<'templates'>,
          anonKey: user ? undefined : (storedAnonKey || undefined),
        }
      : 'skip'
  );
  const [lastSetupData, setLastSetupData] = useState(liveSetupData);
  if (liveSetupData !== undefined && liveSetupData !== lastSetupData) setLastSetupData(liveSetupData);
  const setupData = liveSetupData ?? lastSetupData;
  const template = setupBaseData?.template;
  const exercises = setupBaseData?.exercises as any[] | undefined;
  const loadingTitle = template?.name ?? routeTemplateName ?? 'Workout setup';
  const loadingMeta = [
    routeExerciseCount ? `${routeExerciseCount} exercises` : undefined,
    routeSetCount ? `${routeSetCount} sets` : undefined,
    routeEstimatedMinutes ? `~${routeEstimatedMinutes} min` : undefined,
  ].filter(Boolean).join(' · ');
  const recordAssessment = useMutation(api.sessions.recordAssessment);
  const [isStartingWorkout, setIsStartingWorkout] = useState(false);
  const [activeSession, setActiveSession] = useState<{ _id: string; templateId?: string } | null>(null);
  const isResuming = activeSession !== null && String(activeSession.templateId) === templateId;
  const discardWorkout = useDiscardWorkout();
  const getCredentials = useWorkoutCredentials();
  
  // One-rep maxes entered on this screen, in the display unit.
  const [enteredOneRepMaxes, setEnteredOneRepMaxes] = useState<Record<string, number>>({});
  const [step, setStep] = useState<'loadingHistory' | 'assessment' | 'weights'>('loadingHistory');
  const [plannedWeights, setPlannedWeights] = useState<Record<string, PlannedWeightValue>>({});

  useEffect(() => {
    let isActive = true;
    setCachedSetupBaseData(undefined);
    setHttpSetupBaseData(undefined);
    hadCachedBaseDataRef.current = false;
    hasLoggedLiveBaseResultRef.current = false;
    hasLoggedHttpBaseResultRef.current = false;
    setupRequestedAtRef.current = Date.now();

    if (!templateId) {
      return () => {
        isActive = false;
      };
    }

    loadCachedWorkoutSetupBaseData(templateId)
      .then((data) => {
        if (!isActive) return;
        hadCachedBaseDataRef.current = data !== undefined;
        setCachedSetupBaseData(data);
      })
      .catch(() => {});

    fetchPublicWorkoutSetupBaseData(templateId)
      .then((data) => {
        if (!isActive || data === undefined) return;
        setHttpSetupBaseData(data);
        saveCachedWorkoutSetupBaseData(templateId, data).catch(() => {});
        if (debugWorkoutLoading && !hasLoggedHttpBaseResultRef.current) {
          hasLoggedHttpBaseResultRef.current = true;
          console.info('workout-setup-http-base-settled', {
            templateId,
            elapsedMs: Date.now() - setupRequestedAtRef.current,
            hadCachedBaseData: hadCachedBaseDataRef.current,
          });
        }
      })
      .catch(() => {});

    return () => {
      isActive = false;
    };
  }, [templateId]);

  useEffect(() => {
    if (!templateId || liveSetupBaseData === undefined) return;
    saveCachedWorkoutSetupBaseData(templateId, liveSetupBaseData).catch(() => {});
    if (!debugWorkoutLoading || hasLoggedLiveBaseResultRef.current) return;
    hasLoggedLiveBaseResultRef.current = true;
    console.info('workout-setup-live-base-settled', {
      templateId,
      elapsedMs: Date.now() - setupRequestedAtRef.current,
      hadCachedBaseData: cachedSetupBaseData !== undefined,
      hadHttpBaseData: httpSetupBaseData !== undefined,
    });
  }, [cachedSetupBaseData, httpSetupBaseData, liveSetupBaseData, templateId]);

  // The first weighted exercise. The other weights are worked out from it.
  const estimateExercise = useMemo<any>(() => {
    if (!template || !exercises) return undefined;
    return [...(template.items || [])]
      .sort((a: any, b: any) => a.order - b.order)
      .map((it: any) => exercises.find((ex: any) => ex._id === it.exerciseId))
      .find((ex: any) => ex?.isWeighted);
  }, [template, exercises]);

  const isLikelyDumbbellName = (name: string): boolean => {
    const n = String(name || '').toLowerCase();
    return n.includes('dumbbell') || n.includes('lunge');
  };

  // Null until the user changes it, so a cleared field stays empty instead of showing the prefill.
  const [editedAnswer, setEditedAnswer] = useState<string | null>(null);
  const [estimateType, setEstimateType] = useState<EstimateType>('1rm');
  const isWorkingWeight = estimateType === 'working';

  const roundGym = useCallback(
    (weight: number, exerciseMeta?: any): number =>
      roundGymDisplayWeight(weight, weightUnit, exerciseMeta),
    [weightUnit]
  );

  const calculateSuggestedWeightsForSets = useCallback(
    (oneRepMax: number, sets: any[], exerciseMeta?: any): number[] =>
      sets.map((set: any) => roundGym(estimateWeightForReps(oneRepMax, set.reps), exerciseMeta)),
    [roundGym]
  );

  const oneRepMaxFor = useCallback(
    (exerciseId: string): number | undefined => {
      const history: StrengthHistory = {
        assessment: setupData?.latestAssessments[exerciseId],
        completedSet: setupData?.latestCompletedSets?.[exerciseId],
        progression: setupData?.progressions[exerciseId],
      };
      return oneRepMaxFromHistory(history, (value, fromUnit) => convertWeight(value, fromUnit, weightUnit));
    },
    [convertWeight, setupData, weightUnit]
  );

  const estimateFromKeyExercises = useCallback(
    (entered: Record<string, number> = enteredOneRepMaxes) => {
      if (!template || !exercises) return {};

      const suggestions: Record<string, PlannedWeightValue> = {};
      const weightedExercises = exercises.filter((ex: any) => ex.isWeighted);
      const itemsSorted = [...(template.items || [])].sort((a: any, b: any) => a.order - b.order);
      const weightedItems = itemsSorted
        .map((item: any) => ({
          item,
          ex: weightedExercises.find((e: any) => e._id === item.exerciseId),
        }))
        .filter(({ ex }: any) => !!ex);

      const movementTypeFor = (ex: any): 'press' | 'pull' | undefined => {
        return getMovementTypeForBodyPart(template.bodyPart, ex);
      };

      const directOneRepMaxFor = (exerciseId: string) => entered[exerciseId] ?? oneRepMaxFor(exerciseId);

      const templateWeightsFor = (item: any, exMeta: any): number[] | undefined => {
        const firstKnownWeight = item.sets.find((set: any) => set.weight !== undefined)?.weight;
        if (firstKnownWeight === undefined) return undefined;
        return item.sets.map((set: any) => {
          const weightKg = set.weight ?? firstKnownWeight;
          return roundGym(convertWeight(weightKg, 'kg', weightUnit), exMeta);
        });
      };

      const references = weightedItems
        .map(({ item, ex }: any) => {
          const oneRepMax = directOneRepMaxFor(item.exerciseId);
          return oneRepMax !== undefined ? { item, ex, oneRepMax, movement: movementTypeFor(ex) } : null;
        })
        .filter(Boolean) as { item: any; ex: any; oneRepMax: number; movement?: 'press' | 'pull' }[];
      const anchorExerciseId = weightedItems[0]?.item?.exerciseId;
      const primaryReference =
        references.find((reference) => reference.item.exerciseId === anchorExerciseId) ??
        references[0];

      weightedItems.forEach(({ item, ex }: any) => {
        const exMeta = ex;
        const directOneRepMax = directOneRepMaxFor(item.exerciseId);
        if (directOneRepMax !== undefined) {
          suggestions[item.exerciseId] = calculateSuggestedWeightsForSets(directOneRepMax, item.sets, exMeta);
        } else {
          const templateWeights = templateWeightsFor(item, exMeta);
          if (templateWeights) {
            suggestions[item.exerciseId] = templateWeights;
          } else {
            const movement = movementTypeFor(ex);
            const familyReference = movement
              ? references.find(reference => reference.movement === movement)
              : undefined;
            const fallbackReference = familyReference ?? primaryReference;
            if (fallbackReference) {
              const multiplier = getReferenceStrengthMultiplier(fallbackReference.ex, ex, {
                movement,
                hasFamilyReference: !!familyReference,
              });
              suggestions[item.exerciseId] = calculateSuggestedWeightsForSets(
                fallbackReference.oneRepMax * multiplier,
                item.sets,
                exMeta
              );
            }
          }
        }

        const planned = suggestions[item.exerciseId];
        if (planned !== undefined) {
          suggestions[item.exerciseId] = capLightIsolationWeight(planned, weightUnit, exMeta);
        }
      });

      return suggestions;
    },
    [template, exercises, enteredOneRepMaxes, oneRepMaxFor, convertWeight, weightUnit, calculateSuggestedWeightsForSets, roundGym]
  );

  const knownOneRepMax = estimateExercise
    ? enteredOneRepMaxes[estimateExercise._id] ?? oneRepMaxFor(estimateExercise._id)
    : undefined;
  const prefilledAnswer =
    knownOneRepMax === undefined
      ? ''
      : String(roundGym(convertEstimate(knownOneRepMax, '1rm', estimateType), estimateExercise));
  const currentAnswer = editedAnswer ?? prefilledAnswer;
  const answerValue = Number(currentAnswer.replace(/[^0-9.]/g, '')) || 0;

  const onAdjustAnswer = (direction: 1 | -1) => {
    const increment = getDisplayIncrement(weightUnit, estimateExercise);
    setEditedAnswer(String(roundGym(Math.max(0, answerValue + direction * increment), estimateExercise)));
  };

  const onToggleEstimateType = () => {
    const nextType: EstimateType = isWorkingWeight ? '1rm' : 'working';
    if (answerValue > 0) {
      setEditedAnswer(String(roundGym(convertEstimate(answerValue, estimateType, nextType), estimateExercise)));
    }
    setEstimateType(nextType);
  };

  const onAnswerQuestion = () => {
    if (!estimateExercise || answerValue <= 0) return;
    
    const updatedOneRepMaxes = {
      ...enteredOneRepMaxes,
      [estimateExercise._id]: convertEstimate(answerValue, estimateType, '1rm'),
    };
    
    setEnteredOneRepMaxes(updatedOneRepMaxes);
    recordAssessment({
      anonKey: user ? undefined : (storedAnonKey || undefined),
      exerciseId: estimateExercise._id,
      type: estimateType,
      value: answerValue,
      unit: weightUnit,
    });
    
    setPlannedWeights(estimateFromKeyExercises(updatedOneRepMaxes));
    setStep('weights');
  };

  const onStartPress = () => {
    if (!activeSession) {
      void startWorkout();
      return;
    }
    const resume = () => router.push(`/workout/${activeSession._id}`);
    if (isResuming) {
      resume();
      return;
    }
    Alert.alert(
      'You have a workout in progress',
      'Resume it, or discard it to start this one.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Resume Workout', onPress: resume },
        { text: 'Discard & Start New', style: 'destructive', onPress: () => void startWorkout(activeSession._id) },
      ]
    );
  };

  const startWorkout = async (discardSessionId?: string) => {
    if (!template || isStartingWorkout) return;
    
    setIsStartingWorkout(true);
    
    try {
      if (discardSessionId) {
        await discardWorkout(discardSessionId);
        setActiveSession(null);
      }
      const weightsInKg = buildPlannedWeightsInKg(
        plannedWeights,
        weightUnit,
        (exercises ?? []) as any[],
        convertWeight
      );
      
      const credentials = await getCredentials();
      const result = await withTimeout(
        startWorkoutFromTemplateOverHttp({
          templateId: template._id,
          plannedWeights: weightsInKg,
          ...credentials,
        }),
        12000,
        'Workout start timed out'
      );
      try {
        await saveActiveSession(result.session);
      } catch {}
      setIsStartingWorkout(false);
      router.push(`/workout/${result.sessionId}`);
    } catch (error) {
      setIsStartingWorkout(false);
      const message = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
      Alert.alert('Failed to start workout', message);
    }
  };

  useFocusEffect(
    useCallback(() => {
      let isActive = true;

      setIsStartingWorkout(false);
      loadActiveSession()
        .then((session) => {
          if (isActive) setActiveSession(session);
        })
        .catch(() => {
          if (isActive) setActiveSession(null);
        });

      return () => {
        isActive = false;
      };
    }, [])
  );

  useEffect(() => {
    if (step !== 'loadingHistory' || !template || !exercises) return;
    const needsEstimate = estimateExercise && oneRepMaxFor(estimateExercise._id) === undefined;
    if (!needsEstimate) {
      setStep('weights');
      return;
    }
    if (setupData !== undefined) {
      setStep('assessment');
      return;
    }
    const timer = setTimeout(() => setStep('assessment'), HISTORY_WAIT_MS);
    return () => clearTimeout(timer);
  }, [step, template, exercises, estimateExercise, oneRepMaxFor, setupData]);

  useEffect(() => {
    if (step !== 'weights') return;
    if (!template || !exercises) return;
    const suggestions = estimateFromKeyExercises();
    if (!suggestions || Object.keys(suggestions).length === 0) return;
    setPlannedWeights((prev: Record<string, PlannedWeightValue>) => {
      const next = { ...prev } as Record<string, PlannedWeightValue>;
      let changed = false;
      template.items.forEach((item: any) => {
        if (next[item.exerciseId] === undefined && suggestions[item.exerciseId] !== undefined) {
          next[item.exerciseId] = suggestions[item.exerciseId];
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [step, exercises, template, estimateFromKeyExercises]);

  const inputStyle = {
    minWidth: 140,
    borderColor: isDark ? '#495057' : '#CED4DA',
    borderWidth: 2,
    borderRadius: 16,
    paddingHorizontal: 20,
    paddingVertical: 16,
    fontSize: 24,
    fontWeight: '700' as const,
    textAlign: 'center' as const,
    backgroundColor: isDark ? '#343A40' : '#F8F9FA',
    color: isDark ? '#F8F9FA' : '#212529',
  };

  if (setupBaseData === null || setupData === null) {
    return (
      <Box
        bg="$backgroundLight0"
        sx={{ _dark: { bg: '$backgroundDark0' } }}
        flex={1}
        p={24}
        justifyContent="center"
      >
        <VStack space="md" alignItems="center">
          <Text
            color="$textLight0"
            sx={{ _dark: { color: '$textDark0' } }}
            textAlign="center"
            fontWeight="$bold"
            size="lg"
          >
            Workout not found
          </Text>
          <Text
            color="$textLight300"
            sx={{ _dark: { color: '$textDark300' } }}
            textAlign="center"
          >
            This workout may have been removed. Please choose another workout.
          </Text>
        </VStack>
      </Box>
    );
  }

  if (!template) {
    return (
      <Box 
        bg="$backgroundLight0" 
        sx={{ _dark: { bg: '$backgroundDark0' } }} 
        flex={1}
      >
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <VStack space="xl" p={24} pb={120}>
            <VStack space="xs" pt={32}>
              <Text
                size="sm"
                color="$textLight300"
                sx={{ _dark: { color: '$textDark300' } }}
                textTransform="uppercase"
                letterSpacing={1}
              >
                Setup
              </Text>
              <Text
                size="3xl"
                fontWeight="$bold"
                color="$textLight0"
                sx={{ _dark: { color: '$textDark0' } }}
              >
                {loadingTitle}
              </Text>
              {!!loadingMeta && (
                <Text
                  size="sm"
                  color="$textLight300"
                  sx={{ _dark: { color: '$textDark300' } }}
                >
                  {loadingMeta}
                </Text>
              )}
            </VStack>

            <Box
              bg="$cardLight"
              sx={{ _dark: { bg: '$cardDark', borderColor: '$borderDark0' } }}
              borderColor="$borderLight0"
              borderWidth={1}
              borderRadius={20}
              p={24}
            >
              <VStack space="sm">
                <Text
                  size="lg"
                  fontWeight="$semibold"
                  color="$textLight0"
                  sx={{ _dark: { color: '$textDark0' } }}
                >
                  Preparing your workout
                </Text>
                <Text
                  size="sm"
                  color="$textLight300"
                  sx={{ _dark: { color: '$textDark300' } }}
                >
                  Loading exercises and weight suggestions...
                </Text>
              </VStack>
            </Box>
          </VStack>
        </ScrollView>
      </Box>
    );
  }

  if (step !== 'weights') {
    if (step === 'loadingHistory' || !estimateExercise) {
      return (
        <Box 
          bg="$backgroundLight0" 
          sx={{ _dark: { bg: '$backgroundDark0' } }} 
          flex={1}
        >
          <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            <VStack space="xl" p={24} pb={120}>
              <VStack space="xs" pt={32}>
                <Text
                  size="sm"
                  color="$textLight300"
                  sx={{ _dark: { color: '$textDark300' } }}
                  textTransform="uppercase"
                  letterSpacing={1}
                >
                  Setup
                </Text>
                <Text
                  size="3xl"
                  fontWeight="$bold"
                  color="$textLight0"
                  sx={{ _dark: { color: '$textDark0' } }}
                >
                  {loadingTitle}
                </Text>
              </VStack>

              <Box
                bg="$cardLight"
                sx={{ _dark: { bg: '$cardDark', borderColor: '$borderDark0' } }}
                borderColor="$borderLight0"
                borderWidth={1}
                borderRadius={20}
                p={24}
              >
                <Text
                  size="sm"
                  color="$textLight300"
                  sx={{ _dark: { color: '$textDark300' } }}
                >
                  Preparing weight suggestions...
                </Text>
              </Box>
            </VStack>
          </ScrollView>
        </Box>
      );
    }

    return (
      <Box 
        bg="$backgroundLight0" 
        sx={{ _dark: { bg: '$backgroundDark0' } }} 
        flex={1}
      >
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <VStack space="2xl" p={24} pb={120}>
            <VStack space="sm" pt={32}>
              <Text 
                size="sm" 
                color="$textLight300"
                sx={{ _dark: { color: '$textDark300' } }}
                textTransform="uppercase"
                letterSpacing={1}
              >
                Weight Calibration
              </Text>
              <Text 
                size="3xl" 
                fontWeight="$bold" 
                color="$textLight0"
                sx={{ _dark: { color: '$textDark0' } }}
              >
                {template.name}
              </Text>
            </VStack>

            <Box
              bg="$cardLight"
              sx={{ _dark: { bg: '$cardDark', borderColor: '$borderDark0' } }}
              borderColor="$borderLight0"
              borderWidth={1}
              borderRadius={20}
              p={32}
              alignItems="center"
            >
              <VStack space="2xl" alignItems="center" w="100%">
                <VStack alignItems="center" space="md">
                  <Text 
                    size="2xl" 
                    fontWeight="$bold" 
                    color="$textLight0"
                    sx={{ _dark: { color: '$textDark0' } }}
                    textAlign="center"
                  >
                    {isWorkingWeight
                      ? `What's a comfortable working weight for ${estimateExercise.name.toLowerCase()}?`
                      : `What's your estimated 1RM for ${estimateExercise.name.toLowerCase()}?${isLikelyDumbbellName(estimateExercise.name) ? ' (per dumbbell)' : ''}`}
                  </Text>
                  
                  <Button 
                    variant="outline" 
                    size="sm"
                    onPress={onToggleEstimateType}
                    borderColor={isWorkingWeight ? '$primary0' : '$borderLight0'}
                    sx={{ 
                      _dark: { 
                        borderColor: isWorkingWeight ? '$textDark0' : '$borderDark0',
                        bg: isWorkingWeight ? '$textDark0' : 'transparent'
                      } 
                    }}
                    borderRadius={12}
                    bg={isWorkingWeight ? "$primary0" : "transparent"}
                  >
                    <Text 
                      color={isWorkingWeight ? "$backgroundLight0" : "$textLight300"}
                      sx={{ _dark: { color: isWorkingWeight ? '$backgroundDark0' : '$textDark300' } }}
                      size="sm"
                      fontWeight="$medium"
                    >
                      {isWorkingWeight ? 'Use 1RM Instead' : 'Use Working Weight Instead'}
                    </Text>
                  </Button>
                </VStack>

                <VStack alignItems="center" space="lg">
                  <VStack alignItems="center" space="xs">
                    <Text 
                      size="sm" 
                      color="$textLight200"
                      sx={{ _dark: { color: '$textDark200' } }}
                      textTransform="uppercase"
                      letterSpacing={1}
                    >
                      {isWorkingWeight ? `Working Weight (${weightUnit})` : `One-Rep Max (${weightUnit})`}
                    </Text>
                    <HStack alignItems="center" space="sm">
                      <Button
                        variant="outline"
                        size="sm"
                        borderColor="$borderLight0"
                        sx={{ _dark: { borderColor: '$borderDark0' } }}
                        borderRadius={12}
                        onPress={() => onAdjustAnswer(-1)}
                        accessibilityLabel="Decrease estimate"
                      >
                        <Text size="lg" color="$textLight0" sx={{ _dark: { color: '$textDark0' } }}>−</Text>
                      </Button>
                      <TextInput
                        keyboardType="numeric"
                        placeholder={weightUnit === 'kg' ? (isWorkingWeight ? '60' : '80') : (isWorkingWeight ? '135' : '175')}
                        placeholderTextColor={isDark ? '#6C757D' : '#ADB5BD'}
                        value={currentAnswer}
                        onChangeText={setEditedAnswer}
                        accessibilityLabel={isWorkingWeight ? `Working weight in ${weightUnit}` : `One-rep max in ${weightUnit}`}
                        style={inputStyle}
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        borderColor="$borderLight0"
                        sx={{ _dark: { borderColor: '$borderDark0' } }}
                        borderRadius={12}
                        onPress={() => onAdjustAnswer(1)}
                        accessibilityLabel="Increase estimate"
                      >
                        <Text size="lg" color="$textLight0" sx={{ _dark: { color: '$textDark0' } }}>+</Text>
                      </Button>
                    </HStack>
                  </VStack>

                  <Button 
                    bg="$primary0"
                    sx={{ _dark: { bg: '$textDark0' } }}
                    onPress={onAnswerQuestion}
                    isDisabled={answerValue <= 0}
                    borderRadius={16}
                    h={56}
                    w="100%"
                    justifyContent="center"
                    alignItems="center"
                    display="flex"
                  >
                    <Text 
                      color="$backgroundLight0"
                      sx={{ _dark: { color: '$backgroundDark0' } }}
                      fontWeight="$semibold"
                      size="lg"
                      textAlign="center"
                      flex={1}
                    >
                      Generate Plan
                    </Text>
                  </Button>

                  <Button 
                    variant="link"
                    size="sm"
                    onPress={() => {
                      const suggestions = estimateFromKeyExercises();
                      setPlannedWeights(suggestions);
                      setStep('weights');
                    }}
                  >
                    <Text size="xs" color="$textLight300" sx={{ _dark: { color: '$textDark300' } }}>
                      Skip for now
                    </Text>
                  </Button>
                </VStack>
              </VStack>
            </Box>
          </VStack>
        </ScrollView>
      </Box>
    );
  }

  return (
    <Box 
      bg="$backgroundLight0" 
      sx={{ _dark: { bg: '$backgroundDark0' } }} 
      flex={1}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <VStack space="xl" p={24} pb={120}>
          <VStack space="xs" pt={32}>
            <Text 
              size="3xl" 
              fontWeight="$bold" 
              color="$textLight0"
              sx={{ _dark: { color: '$textDark0' } }}
            >
              {template.name}
            </Text>
            <Text 
              size="sm" 
              color="$textLight300"
              sx={{ _dark: { color: '$textDark300' } }}
            >
              {template.items.length} exercises
            </Text>
          </VStack>

          <VStack space="sm">
            {template.items.map((item: any, idx: number) => {
              const ex = (exercises ?? []).find((e: any) => e._id === item.exerciseId);
              if (!ex) return null;
              const exMeta = ex as any;
              const planned = plannedWeights[item.exerciseId];
              const setWeights = Array.isArray(planned)
                ? planned
                : item.sets.map(() => typeof planned === 'number' ? planned : 0);
              const repWeightPairs = item.sets.map((s: any, si: number) => ({
                reps: s.reps,
                weight: formatLoad(setWeights[si] || 0, weightUnit, exMeta.loadingMode),
              }));
              const deduped: { reps: number; weight: string; count: number }[] = [];
              for (const p of repWeightPairs) {
                const last = deduped[deduped.length - 1];
                if (last && last.reps === p.reps && last.weight === p.weight) {
                  last.count += 1;
                } else {
                  deduped.push({ ...p, count: 1 });
                }
              }
              return (
                <Box
                  key={idx}
                  bg="$cardLight"
                  sx={{ _dark: { bg: '$cardDark', borderColor: '$borderDark0' } }}
                  borderColor="$borderLight0"
                  borderWidth={1}
                  borderRadius={12}
                  px={16}
                  py={14}
                >
                  <HStack alignItems="center" justifyContent="space-between">
                    <VStack space="xs" flex={1} mr={12}>
                      <Text 
                        size="md" 
                        fontWeight="$semibold" 
                        color="$textLight0"
                        sx={{ _dark: { color: '$textDark0' } }}
                        numberOfLines={1}
                      >
                        {ex.name}
                      </Text>
                      <Text 
                        size="xs" 
                        color="$textLight300"
                        sx={{ _dark: { color: '$textDark300' } }}
                      >
                        {deduped.map(d => {
                          const reps = d.count > 1 ? `${d.count} × ${d.reps}` : `${d.reps}`;
                          return ex.isWeighted ? `${reps} @ ${d.weight}` : reps;
                        }).join('  ·  ')}
                        {!ex.isWeighted && ' reps, bodyweight'}
                      </Text>
                    </VStack>
                    {!!item.groupId && (
                      <Box
                        bg="$primary0"
                        sx={{ _dark: { bg: '$textDark0' } }}
                        borderRadius={6}
                        px={8}
                        py={3}
                      >
                        <Text
                          size="xs"
                          color="$backgroundLight0"
                          sx={{ _dark: { color: '$backgroundDark0' } }}
                          fontWeight="$bold"
                          textTransform="uppercase"
                          letterSpacing={0.5}
                        >
                          Superset
                        </Text>
                      </Box>
                    )}
                  </HStack>
                </Box>
              );
            })}
          </VStack>

          <VStack space="md">
            <Button 
              bg="$primary0"
              sx={{ _dark: { bg: '$textDark0' }, opacity: isStartingWorkout ? 0.7 : 1 }}
              onPress={onStartPress}
              isDisabled={isStartingWorkout}
              borderRadius={16}
              h={56}
              w="100%"
              justifyContent="center"
              alignItems="center"
            >
              <Text 
                color="$backgroundLight0"
                sx={{ _dark: { color: '$backgroundDark0' } }}
                fontWeight="$semibold"
                size="lg"
              >
                {isStartingWorkout ? 'Starting...' : isResuming ? 'Resume Workout' : 'Start Workout'}
              </Text>
            </Button>
            <Button 
              variant="outline" 
              onPress={() => {
                setEditedAnswer(null);
                setEstimateType('1rm');
                setStep('assessment');
              }}
              borderColor="$borderLight0"
              sx={{ _dark: { borderColor: '$borderDark0' } }}
              borderRadius={16}
              h={48}
              w="100%"
              justifyContent="center"
              alignItems="center"
            >
              <Text 
                color="$textLight0"
                sx={{ _dark: { color: '$textDark0' } }}
                fontWeight="$medium"
                size="md"
              >
                Recalibrate Weights
              </Text>
            </Button>
          </VStack>
        </VStack>
      </ScrollView>
    </Box>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
  },
});
