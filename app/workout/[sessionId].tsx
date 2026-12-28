import { usePreferences } from "@/components/PreferencesProvider";
import { api } from "@/convex/_generated/api";
import { useDiscardWorkout } from "@/hooks/useDiscardWorkout";
import { useReplayWorkoutOperation } from "@/hooks/useReplayWorkoutOperation";
import { useRestEndNotification } from "@/hooks/useRestEndNotification";
import { useThemeMode } from "@/hooks/useThemeMode";
import { useWorkoutLiveActivity, type WorkoutLiveActivityData } from "@/hooks/useLiveActivity";
import { useWeightUnit } from "@/hooks/useWeightUnit";
import { Colors } from "@/constants/Colors";
import { formatLoad } from "@/utils/weights";
import { getDisplayIncrement } from "@/utils/workoutPlanning";
import { Ionicons } from "@expo/vector-icons";
import { Box, Button, HStack, Text, VStack } from "@gluestack-ui/themed";
import { usePreventRemove } from "@react-navigation/native";
import { useConvexAuth, useQuery } from "convex/react";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, Linking, Pressable, ScrollView, StyleSheet, type AppStateStatus } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import {
  HeaderProgress,
  RestCompleteOverlay,
  SetCard,
  SetSuccessOverlay,
  WorkoutCompleteOverlay,
  WorkoutRoadmapModal,
} from "@/components/workout";
import type { Id } from "@/convex/_generated/dataModel";
import {
  appendPendingWorkoutOperation,
  applyWorkoutOperation,
  applyWorkoutOperations,
  clearActiveSession,
  createWorkoutOperation,
  loadActiveSession,
  loadPendingWorkoutOperations,
  removePendingWorkoutOperation,
  saveActiveSession,
  type WorkoutOperation,
  type WorkoutOperationInput,
} from "@/utils/activeWorkoutStorage";
import {
  findNextPosition,
  findNextUnfinishedSet,
  findResumePosition,
  firstUnfinishedSetIndex,
  supersetMemberIndexes,
  type SetPosition,
} from "@/utils/workoutNavigation";

export default function WorkoutSessionScreen() {
  const { sessionId } = useLocalSearchParams<{ sessionId: Id<"sessions"> }>();
  const discardWorkout = useDiscardWorkout();
  const replayWorkoutOperation = useReplayWorkoutOperation();
  const { isLoading: isAuthLoading, isAuthenticated } = useConvexAuth();
  const { preferences, setPreference } = usePreferences();
  const restEnabled = preferences.restTimer === "on";
  const { weightUnit, convertWeight, formatWeight } = useWeightUnit();
  const { effectiveColorScheme } = useThemeMode();
  const remoteSession = useQuery(
    api.sessions.getSession,
    sessionId ? { sessionId } : "skip",
  );
  const [localSession, setLocalSession] = useState<any | null>(null);
  const [pendingOperations, setPendingOperations] = useState<WorkoutOperation[]>([]);
  const [isStorageLoaded, setIsStorageLoaded] = useState(false);
  const session = useMemo(() => {
    const baseSession = remoteSession ?? localSession;
    if (!baseSession) return baseSession;
    return applyWorkoutOperations(
      baseSession,
      pendingOperations.filter((operation) => String(operation.sessionId) === String(sessionId)),
    );
  }, [localSession, pendingOperations, remoteSession, sessionId]);
  const exerciseIds = useMemo(() => {
    if (!session) return [];
    const ids = new Set<string>();
    session.exercises.forEach((ex: any) => {
      if (ex.exerciseId) ids.add(ex.exerciseId);
    });
    return Array.from(ids);
  }, [session]);
  const exerciseMeta = useQuery(
    api.exercises.getMultiple,
    exerciseIds.length ? { exerciseIds: exerciseIds as any } : "skip",
  );
  const sessionRef = useRef(session);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  // Null until the saved workout has loaded, so it opens on the right set.
  const [position, setPosition] = useState<SetPosition | null>(null);
  const currentExerciseIndex = position?.exerciseIndex ?? 0;
  const currentSetIndex = position?.setIndex ?? 0;
  const [restEndsAt, setRestEndsAt] = useState<number | null>(null);
  const [isShowingRestEnd, setIsShowingRestEnd] = useState(false);
  const [appStateStatus, setAppStateStatus] = useState<AppStateStatus>(AppState.currentState);
  const [showRoadmap, setShowRoadmap] = useState(false);
  const [isSetOverlayActive, setIsSetOverlayActive] = useState(false);
  const [isWorkoutOverlayActive, setIsWorkoutOverlayActive] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const [canLeaveWorkout, setCanLeaveWorkout] = useState(false);
  const [overlayExerciseComplete, setOverlayExerciseComplete] = useState(false);
  const [overlayExerciseName, setOverlayExerciseName] = useState<string>("");
  const [liveActivityId, setLiveActivityId] = useState<string | null>(null);
  const isLeavePromptOpenRef = useRef(false);
  const isMountedRef = useRef(true);
  const pendingHomeNavigationRef = useRef(false);
  const isStartingLiveActivityRef = useRef(false);
  const isSyncingPendingOperationsRef = useRef(false);
  const pendingOperationsRef = useRef<WorkoutOperation[]>([]);

  const buttonScale = useSharedValue(1);
  const progressWidth = useSharedValue(0);
  const cardSuccessOpacity = useSharedValue(0);
  const successCheckScale = useSharedValue(0.3);
  const successCheckOpacity = useSharedValue(0);

  const workoutCompleteOpacity = useSharedValue(0);
  const celebrationScale = useSharedValue(0.5);
  const celebrationOpacity = useSharedValue(0);

  const restCompleteOpacity = useSharedValue(0);
  const restCompleteScale = useSharedValue(0.5);

  useRestEndNotification(restEndsAt);

  useEffect(() => {
    let isActive = true;
    const loadPersistedWorkout = async () => {
      const [storedSession, storedOperations] = await Promise.all([
        loadActiveSession(),
        loadPendingWorkoutOperations(),
      ]);
      if (!isActive) return;
      if (storedSession && String(storedSession._id) === String(sessionId)) {
        setLocalSession(storedSession);
      }
      pendingOperationsRef.current = storedOperations;
      setPendingOperations(storedOperations);
      setIsStorageLoaded(true);
    };
    loadPersistedWorkout();
    return () => {
      isActive = false;
    };
  }, [sessionId]);

  useEffect(() => {
    if (position || !session || !isStorageLoaded) return;
    const lastExerciseIndex = session.exercises.length - 1;
    setPosition(
      findResumePosition(session.exercises) ?? {
        exerciseIndex: lastExerciseIndex,
        setIndex: session.exercises[lastExerciseIndex].sets.length - 1,
      },
    );
  }, [isStorageLoaded, position, session]);

  useEffect(() => {
    if (remoteSession?.status !== "active" || String(remoteSession._id) !== String(sessionId)) return;
    if (pendingOperations.some((operation) => String(operation.sessionId) === String(sessionId))) return;
    setLocalSession(remoteSession);
    saveActiveSession(remoteSession).catch(() => {});
  }, [pendingOperations, remoteSession, sessionId]);
  const { startWorkoutActivity, updateWorkoutActivity, endWorkoutActivity } =
    useWorkoutLiveActivity();
  const isAnyOverlayActive = isSetOverlayActive || isWorkoutOverlayActive;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const enqueueWorkoutOperation = useCallback(
    (input: WorkoutOperationInput) => {
      const operation = createWorkoutOperation(String(sessionId), input);
      pendingOperationsRef.current = [...pendingOperationsRef.current, operation];
      setPendingOperations(pendingOperationsRef.current);
      appendPendingWorkoutOperation(operation).catch(() => {});
      const nextSession = applyWorkoutOperation(sessionRef.current, operation);
      if (nextSession?.status === "active") {
        setLocalSession(nextSession);
        saveActiveSession(nextSession).catch(() => {});
      }
      return nextSession;
    },
    [sessionId],
  );

  const syncPendingOperations = useCallback(async () => {
    if (isSyncingPendingOperationsRef.current) return;
    if (appStateStatus !== "active" || isAuthLoading) return;
    isSyncingPendingOperationsRef.current = true;
    try {
      // WorkoutMutationSync sends whatever is left once this screen closes.
      while (isMountedRef.current) {
        const operation = pendingOperationsRef.current.find(
          (pending) => String(pending.sessionId) === String(sessionId),
        );
        if (!operation) return;
        await replayWorkoutOperation(operation);
        pendingOperationsRef.current = pendingOperationsRef.current.filter(({ id }) => id !== operation.id);
        setPendingOperations(pendingOperationsRef.current);
        await removePendingWorkoutOperation(operation.id);
      }
    } finally {
      isSyncingPendingOperationsRef.current = false;
    }
  }, [appStateStatus, isAuthLoading, replayWorkoutOperation, sessionId]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", setAppStateStatus);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    syncPendingOperations().catch(() => {});
    // Signing in can unblock operations that were rejected, so try again when it changes.
  }, [isAuthenticated, pendingOperations, syncPendingOperations]);

  const navigateHomeAfterCleanup = useCallback(() => {
    pendingHomeNavigationRef.current = true;
    setCanLeaveWorkout(true);
  }, []);

  useEffect(() => {
    if (!canLeaveWorkout || !pendingHomeNavigationRef.current) return;
    pendingHomeNavigationRef.current = false;
    // Android crashes if the header, which changes when leaving is allowed, updates in the same frame as the screen's removal.
    const frame = requestAnimationFrame(() => router.dismissTo("/(tabs)"));
    return () => cancelAnimationFrame(frame);
  }, [canLeaveWorkout]);

  const endLiveActivity = useCallback(async () => {
    if (!liveActivityId) return;
    await endWorkoutActivity(liveActivityId);
    setLiveActivityId(null);
  }, [endWorkoutActivity, liveActivityId]);

  const handleRirSelect = (exerciseIndex: number, rir: number) => {
    enqueueWorkoutOperation({ type: "recordExerciseRIR", exerciseIndex, rir });
  };

  const stopRest = () => {
    setRestEndsAt(null);
    setIsShowingRestEnd(false);
  };

  const openFinishOverlay = () => {
    stopRest();
    setIsWorkoutOverlayActive(true);
    workoutCompleteOpacity.value = withTiming(1, { duration: 400 });
    celebrationOpacity.value = withTiming(1, { duration: 500 });
    celebrationScale.value = withSpring(1, { damping: 10, stiffness: 300 });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
  };

  const closeFinishOverlay = () => {
    workoutCompleteOpacity.value = withTiming(0, { duration: 400 });
    celebrationOpacity.value = withTiming(0, { duration: 300 });
    celebrationScale.value = withTiming(0.5, { duration: 300 });
    setIsWorkoutOverlayActive(false);
  };

  const handleFinishPress = () => {
    const remainingSets = totalSets - completedSets;
    if (remainingSets === 0) {
      openFinishOverlay();
      return;
    }
    Alert.alert(
      "Finish early?",
      `${remainingSets} ${remainingSets === 1 ? "set isn’t" : "sets aren’t"} done. Only the sets you finished will be saved.`,
      [
        { text: "Keep Going", style: "cancel" },
        { text: "Finish Workout", onPress: openFinishOverlay },
      ],
    );
  };

  const handleFinishWorkout = async () => {
    closeFinishOverlay();
    enqueueWorkoutOperation({ type: "completeSession" });
    try {
      await endLiveActivity();
      await clearActiveSession();
    } catch {}
    navigateHomeAfterCleanup();
  };

  const handleLeaveWorkout = useCallback(async () => {
    setRestEndsAt(null);
    await endLiveActivity();
    navigateHomeAfterCleanup();
  }, [endLiveActivity, navigateHomeAfterCleanup]);

  const handleDiscardWorkout = useCallback(async () => {
    setIsDiscarding(true);
    try {
      await discardWorkout(String(sessionId));
      pendingOperationsRef.current = [];
      await endLiveActivity();
      navigateHomeAfterCleanup();
    } catch {
      setIsDiscarding(false);
      Alert.alert("Could not discard workout", "Please try again.");
    }
  }, [discardWorkout, endLiveActivity, navigateHomeAfterCleanup, sessionId]);

  const promptToLeave = useCallback(() => {
    if (isDiscarding || isAnyOverlayActive || isLeavePromptOpenRef.current) return;
    isLeavePromptOpenRef.current = true;
    const closePrompt = () => {
      isLeavePromptOpenRef.current = false;
    };

    Alert.alert(
      "Leave workout?",
      "Your progress is saved. You can resume from Home.",
      [
        { text: "Keep Going", style: "cancel", onPress: closePrompt },
        {
          text: "Save & Leave",
          onPress: () => {
            closePrompt();
            void handleLeaveWorkout();
          },
        },
        {
          text: "Discard Workout",
          style: "destructive",
          onPress: () => {
            closePrompt();
            void handleDiscardWorkout();
          },
        },
      ],
      { cancelable: true, onDismiss: closePrompt },
    );
  }, [handleDiscardWorkout, handleLeaveWorkout, isAnyOverlayActive, isDiscarding]);

  usePreventRemove(!canLeaveWorkout && Boolean(sessionId), promptToLeave);

  const totalSets = useMemo(() => {
    if (!session) return 0;
    return session.exercises.reduce(
      (acc: number, ex: any) => acc + ex.sets.length,
      0,
    );
  }, [session]);

  const completedSets = useMemo(() => {
    if (!session) return 0;
    return session.exercises.reduce(
      (acc: number, ex: any) => acc + ex.sets.filter((s: any) => s.done).length,
      0,
    );
  }, [session]);

  const overallPercent =
    totalSets === 0 ? 0 : Math.round((completedSets / totalSets) * 100);
  const liveActivityRestRemaining = useMemo(
    () => (restEndsAt ? Math.max(0, Math.ceil((restEndsAt - Date.now()) / 1000)) : undefined),
    [restEndsAt],
  );

  const onMarkCurrent = () => {
    if (!session || !currentSet || isSetOverlayActive) return;

    buttonScale.value = withSpring(0.95, { damping: 15, stiffness: 300 });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    const { exercises } = enqueueWorkoutOperation({
      type: "markSetDone",
      exerciseIndex: currentExerciseIndex,
      setIndex: currentSetIndex,
      weight: currentSet.weight,
    });
    const exercise = exercises[currentExerciseIndex];

    setIsSetOverlayActive(true);
    setOverlayExerciseComplete(exercise.sets.every((set: any) => set.done));
    setOverlayExerciseName(
      exercise.exerciseName || `Exercise ${currentExerciseIndex + 1}`,
    );
    cardSuccessOpacity.value = withTiming(1, { duration: 100 });
    successCheckOpacity.value = withTiming(1, { duration: 150 });
    successCheckScale.value = withSpring(1, { damping: 20, stiffness: 600 });

    setTimeout(() => {
      cardSuccessOpacity.value = withTiming(0, { duration: 100 });
      successCheckOpacity.value = withTiming(0, { duration: 100 });
      successCheckScale.value = withTiming(0.3, { duration: 100 });
      setIsSetOverlayActive(false);
      setOverlayExerciseComplete(false);
      setOverlayExerciseName("");

      const next = findNextUnfinishedSet(exercises, {
        exerciseIndex: currentExerciseIndex,
        setIndex: currentSetIndex,
      });
      if (!next) {
        setTimeout(openFinishOverlay, 200);
        return;
      }
      setPosition(next);
      if (restEnabled && exercise.restSec) {
        setRestEndsAt(Date.now() + exercise.restSec * 1000);
      }
    }, 800);
    buttonScale.value = withSpring(1, { damping: 15, stiffness: 300 });
  };

  const onUndoCurrent = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    enqueueWorkoutOperation({
      type: "undoSet",
      exerciseIndex: currentExerciseIndex,
      setIndex: currentSetIndex,
    });
  };

  const onRepsAdjust = (delta: number) => {
    if (!currentSet) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    enqueueWorkoutOperation({
      type: "updateSetReps",
      exerciseIndex: currentExerciseIndex,
      setIndex: currentSetIndex,
      reps: Math.max(1, (currentSet.completedReps ?? currentSet.reps) + delta),
    });
  };

  const onWeightAdjust = (delta: number) => {
    if (!currentSet) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const step = getDisplayIncrement(weightUnit, currentExercise as any);
    const currentDisplay = convertWeight(currentSet.weight || 0, "kg", weightUnit);
    const nextDisplay = Math.max(0, currentDisplay + delta * step);
    enqueueWorkoutOperation({
      type: "updatePlannedWeight",
      exerciseIndex: currentExerciseIndex,
      fromSetIndex: currentSetIndex,
      weightKg: convertWeight(nextDisplay, weightUnit, "kg"),
    });
  };

  const onSelectExercise = (exerciseIndex: number) => {
    setPosition({ exerciseIndex, setIndex: Math.max(0, firstUnfinishedSetIndex(session.exercises[exerciseIndex])) });
    setShowRoadmap(false);
  };

  const onToggleRest = (isEnabled: boolean) => {
    void setPreference("restTimer", isEnabled ? "on" : "off");
    if (!isEnabled) stopRest();
  };

  const onPrev = () => {
    if (!session) return;
    if (currentSetIndex > 0) {
      setPosition({ exerciseIndex: currentExerciseIndex, setIndex: currentSetIndex - 1 });
      return;
    }
    if (currentExerciseIndex > 0) {
      const exerciseIndex = currentExerciseIndex - 1;
      setPosition({ exerciseIndex, setIndex: Math.max(0, session.exercises[exerciseIndex].sets.length - 1) });
    }
  };

  useEffect(() => {
    if (restEndsAt === null) {
      return;
    }

    const finishRest = () => {
      setRestEndsAt(null);
      setIsShowingRestEnd(true);
      restCompleteOpacity.value = withTiming(1, { duration: 300 });
      restCompleteScale.value = withSpring(1, { damping: 12, stiffness: 400 });
      if (appStateStatus === "active") {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }

      setTimeout(() => {
        restCompleteOpacity.value = withTiming(0, { duration: 300 });
        restCompleteScale.value = withTiming(0.5, { duration: 300 });
        setIsShowingRestEnd(false);
      }, 1200);
    };

    const remainingMs = restEndsAt - Date.now();
    if (remainingMs <= 0) {
      finishRest();
      return;
    }
    if (appStateStatus !== "active") return;

    const timer = setTimeout(finishRest, remainingMs);
    return () => clearTimeout(timer);
  }, [appStateStatus, restEndsAt, restCompleteOpacity, restCompleteScale]);

  useEffect(() => {
    if (progressWidth.value !== overallPercent) {
      progressWidth.value = withTiming(overallPercent, { duration: 300 });
    }
  }, [overallPercent, progressWidth]);

  const liveActivityData = useMemo((): WorkoutLiveActivityData | null => {
    const exercise = session?.exercises[currentExerciseIndex];
    const set = exercise?.sets[currentSetIndex];
    if (!exercise || !set) return null;
    const supersetMembers = supersetMemberIndexes(session.exercises, currentExerciseIndex);
    return {
      exerciseName: exercise.exerciseName || `Exercise ${currentExerciseIndex + 1}`,
      currentSet: currentSetIndex + 1,
      totalSets: exercise.sets.length,
      reps: set.completedReps ?? set.reps,
      weight: set.weight
        ? formatLoad(convertWeight(set.weight, "kg", weightUnit), weightUnit, exercise.loadingMode)
        : undefined,
      restTimeRemaining: liveActivityRestRemaining,
      restEndsAt: restEndsAt || undefined,
      restEnabled,
      isSuperset: !!exercise.groupId,
      supersetInfo: exercise.groupId
        ? `${supersetMembers.indexOf(currentExerciseIndex) + 1}/${supersetMembers.length}`
        : undefined,
    };
  }, [
    session,
    currentExerciseIndex,
    currentSetIndex,
    convertWeight,
    liveActivityRestRemaining,
    restEndsAt,
    restEnabled,
    weightUnit,
  ]);

  // Start Live Activity when workout begins
  useEffect(() => {
    if (!liveActivityData || liveActivityId || isStartingLiveActivityRef.current) return;
    isStartingLiveActivityRef.current = true;
    void startWorkoutActivity(liveActivityData).then((activityId) => {
      isStartingLiveActivityRef.current = false;
      if (activityId) setLiveActivityId(activityId);
    });
  }, [liveActivityData, liveActivityId, startWorkoutActivity]);

  // Update Live Activity when workout state changes
  useEffect(() => {
    if (!liveActivityData || !liveActivityId) return;
    void updateWorkoutActivity(liveActivityId, liveActivityData);
  }, [liveActivityData, liveActivityId, updateWorkoutActivity]);

  const buttonAnimatedStyle = useAnimatedStyle(() => {
    return {
      transform: [{ scale: buttonScale.value }],
    };
  });

  const currentExercise = session?.exercises[currentExerciseIndex];
  const currentExerciseMeta = (exerciseMeta ?? []).find(
    (e: any) => e._id === currentExercise?.exerciseId,
  );
  const currentSet = currentExercise?.sets[currentSetIndex];
  const currentMediaSource =
    (currentExercise as any)?.mediaSource || (currentExerciseMeta as any)?.mediaSource;
  const currentYoutubeUrl = currentMediaSource?.youtubeUrl as string | undefined;
  const currentYoutubeStartSec = currentMediaSource?.sourceStartSec as number | undefined;
  const nextPosition = session && position ? findNextPosition(session.exercises, position) : null;
  const prevDisabled = (currentExerciseIndex === 0 && currentSetIndex === 0) || isAnyOverlayActive;
  const nextDisabled = !nextPosition || isAnyOverlayActive;

  const buildYoutubeTimestampUrl = (rawUrl: string, startSec?: number) => {
    const sec = typeof startSec === "number" && startSec > 0 ? Math.floor(startSec) : undefined;
    try {
      const parsed = new URL(rawUrl);
      if (sec === undefined) return parsed.toString();
      parsed.searchParams.set("t", `${sec}s`);
      return parsed.toString();
    } catch {
      if (sec === undefined) return rawUrl;
      const separator = rawUrl.includes("?") ? "&" : "?";
      return `${rawUrl}${separator}t=${sec}s`;
    }
  };

  const openExerciseSourceVideo = async () => {
    if (!currentYoutubeUrl) {
      Alert.alert("Video unavailable", "No source video is configured for this exercise yet.");
      return;
    }
    const targetUrl = buildYoutubeTimestampUrl(currentYoutubeUrl, currentYoutubeStartSec);
    try {
      const canOpen = await Linking.canOpenURL(targetUrl);
      if (!canOpen) {
        Alert.alert("Cannot open link", "Unable to open YouTube link on this device.");
        return;
      }
      await Linking.openURL(targetUrl);
    } catch {
      Alert.alert("Cannot open link", "Unable to open YouTube link on this device.");
    }
  };

  if (!session || !position || !currentExercise) {
    return (
      <Box bg="$background" flex={1} p={16} justifyContent="center">
        <Text size="lg" color="$textMuted" textAlign="center">
          Loading workout...
        </Text>
      </Box>
    );
  }

  return (
    <Box
      bg="$backgroundLight0"
      sx={{ _dark: { bg: "$backgroundDark0" } }}
      flex={1}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <VStack space="2xl" p={24} pb={120}>
          {!showRoadmap && (
            <HeaderProgress
              completedSets={completedSets}
              totalSets={totalSets}
              overallPercent={overallPercent}
              progressWidth={progressWidth}
              onOpenRoadmap={() => setShowRoadmap(true)}
              exercises={session.exercises}
              currentExerciseIndex={currentExerciseIndex}
              currentSetIndex={currentSetIndex}
              restEnabled={restEnabled}
              onToggleRest={onToggleRest}
              isRestVisible={restEndsAt !== null || isShowingRestEnd}
              restEndsAt={restEndsAt}
              onSkipRest={stopRest}
            />
          )}

          <Box position="relative">
            <Box
              bg="$cardLight"
              borderColor="$borderLight0"
              sx={{
                _dark: {
                  bg: "$cardDark",
                  borderColor: "$borderDark0",
                },
              }}
              borderWidth={1}
              borderRadius={20}
              p={32}
              alignItems="center"
              position="relative"
            >
              {!showRoadmap && !isAnyOverlayActive && (
                <Pressable
                  onPress={openExerciseSourceVideo}
                  accessibilityRole="button"
                  accessibilityLabel={`Watch ${currentExercise.exerciseName || "exercise"} video`}
                  hitSlop={8}
                  style={{ position: "absolute", top: 12, right: 12, zIndex: 10, padding: 4 }}
                >
                  <Ionicons
                    name="logo-youtube"
                    size={22}
                    color={effectiveColorScheme === "dark" ? "#ADB5BD" : "#212529"}
                  />
                </Pressable>
              )}
              <VStack space="2xl" alignItems="center" w="100%">
                <VStack alignItems="center" space="xs">
                  <Text
                    size="xl"
                    fontWeight="$bold"
                    color="$textLight0"
                    sx={{ _dark: { color: "$textDark0" } }}
                    textAlign="center"
                  >
                    {currentExercise?.exerciseName ||
                      `Exercise ${currentExerciseIndex + 1}`}
                  </Text>
                  {!!currentExercise?.groupId &&
                    (() => {
                      const members = supersetMemberIndexes(session.exercises, currentExerciseIndex);
                      const place = members.indexOf(currentExerciseIndex);
                      const nextInGroup = session.exercises[members[(place + 1) % members.length]];

                      return (
                        <VStack alignItems="center" space="xs">
                          <Box
                            bg="$primary0"
                            sx={{ _dark: { bg: "$textDark0" } }}
                            borderRadius={12}
                            px={16}
                            py={8}
                          >
                            <HStack alignItems="center" space="sm">
                              <HStack alignItems="center" space="xs">
                                <Ionicons
                                  name="shuffle"
                                  size={16}
                                  color={Colors[effectiveColorScheme ?? "light"].background}
                                />
                                <Text
                                  size="xs"
                                  color="$backgroundLight0"
                                  sx={{ _dark: { color: "$backgroundDark0" } }}
                                  fontWeight="$bold"
                                  textTransform="uppercase"
                                  letterSpacing={1}
                                >
                                  SUPERSET
                                </Text>
                              </HStack>
                              <Text
                                size="xs"
                                color="$backgroundLight0"
                                sx={{ _dark: { color: "$backgroundDark0" } }}
                                fontWeight="$bold"
                              >
                                {place + 1}/{members.length}
                              </Text>
                            </HStack>
                          </Box>
                          {nextInGroup &&
                            nextInGroup.exerciseName !==
                              currentExercise.exerciseName && (
                              <Text
                                size="xs"
                                color="$textLight300"
                                sx={{ _dark: { color: "$textDark300" } }}
                                textAlign="center"
                              >
                                Next: {nextInGroup.exerciseName}
                              </Text>
                            )}
                        </VStack>
                      );
                    })()}
                </VStack>

                <SetCard
                  currentExercise={currentExercise}
                  currentSet={currentSet}
                  currentSetIndex={currentSetIndex}
                  formatWeight={formatWeight}
                  convertWeight={convertWeight}
                  weightUnit={weightUnit}
                  onRepsAdjust={onRepsAdjust}
                  onWeightAdjust={
                    currentExercise.loadBasis === "external" && !currentSet?.done
                      ? onWeightAdjust
                      : undefined
                  }
                />

                <Animated.View style={buttonAnimatedStyle}>
                  <Button
                    bg="$primary0"
                    sx={{
                      _dark: { bg: "$textDark0" },
                      opacity: isAnyOverlayActive ? 0.6 : 1,
                    }}
                    onPress={currentSet?.done ? onUndoCurrent : onMarkCurrent}
                    isDisabled={isAnyOverlayActive}
                    borderRadius={16}
                    h={56}
                    w="100%"
                    justifyContent="center"
                    alignItems="center"
                    flexDirection="row"
                  >
                    <Box flex={1} justifyContent="center" alignItems="center">
                      <Text
                        color="$backgroundLight0"
                        sx={{ _dark: { color: "$backgroundDark0" } }}
                        fontWeight="$semibold"
                        size="lg"
                        textAlign="center"
                      >
                        {currentSet?.done ? "Undo Set" : "Mark Set Done"}
                      </Text>
                    </Box>
                  </Button>
                </Animated.View>

                <HStack
                  justifyContent="space-between"
                  alignItems="center"
                  w="100%"
                >
                  <Button
                    variant="outline"
                    onPress={onPrev}
                    isDisabled={prevDisabled}
                    borderColor="$borderLight0"
                    sx={{
                      _dark: { borderColor: "$borderDark0" },
                      opacity: prevDisabled ? 0.6 : 1,
                    }}
                    borderRadius={12}
                    h={44}
                    px={20}
                  >
                    <Text
                      color="$textLight0"
                      sx={{ _dark: { color: "$textDark0" } }}
                      fontWeight="$medium"
                    >
                      Previous
                    </Text>
                  </Button>
                  <Button
                    bg="$primary0"
                    sx={{
                      _dark: { bg: "$textDark0" },
                      opacity: nextDisabled ? 0.6 : 1,
                    }}
                    onPress={() => nextPosition && setPosition(nextPosition)}
                    isDisabled={nextDisabled}
                    borderRadius={12}
                    h={44}
                    px={20}
                    justifyContent="center"
                    alignItems="center"
                  >
                    <Text
                      color="$backgroundLight0"
                      sx={{ _dark: { color: "$backgroundDark0" } }}
                      fontWeight="$medium"
                      textAlign="center"
                    >
                      Next
                    </Text>
                  </Button>
                </HStack>

                {completedSets > 0 && (
                  <Button
                    variant="link"
                    size="sm"
                    onPress={handleFinishPress}
                    isDisabled={isAnyOverlayActive}
                  >
                    <Text
                      size="sm"
                      fontWeight="$medium"
                      color="$textLight200"
                      sx={{ _dark: { color: "$textDark200" } }}
                    >
                      {completedSets < totalSets ? "Finish Early" : "Finish Workout"}
                    </Text>
                  </Button>
                )}
              </VStack>
            </Box>

            <SetSuccessOverlay
              cardSuccessOpacity={cardSuccessOpacity}
              successCheckScale={successCheckScale}
              successCheckOpacity={successCheckOpacity}
              isExerciseComplete={overlayExerciseComplete}
              exerciseName={overlayExerciseName}
            />
          </Box>
        </VStack>
      </ScrollView>

      <WorkoutRoadmapModal
        visible={showRoadmap}
        exercises={session!.exercises as any}
        currentExerciseIndex={currentExerciseIndex}
        onSelectExercise={onSelectExercise}
        onClose={() => setShowRoadmap(false)}
      />

      <WorkoutCompleteOverlay
        isActive={isWorkoutOverlayActive}
        workoutCompleteOpacity={workoutCompleteOpacity}
        celebrationOpacity={celebrationOpacity}
        celebrationScale={celebrationScale}
        exercises={session.exercises}
        onRirSelect={handleRirSelect}
        onFinishWorkout={handleFinishWorkout}
        onBackToWorkout={closeFinishOverlay}
        isPartial={completedSets < totalSets}
      />

      <RestCompleteOverlay
        restCompleteOpacity={restCompleteOpacity}
        restCompleteScale={restCompleteScale}
      />
    </Box>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
  },
});
