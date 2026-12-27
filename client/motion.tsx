import { useEffect, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, Platform } from "react-native";

/** What the system said when the dialog opened. Nothing stays behind that waits for a change. */
export function useReducedMotion(): boolean {
  // Still until the system has answered, so that nobody who asked for less motion sees any.
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (value) => active && setReduced(value),
      () => active && setReduced(false),
    );
    return () => {
      active = false;
    };
  }, []);
  return reduced;
}

/** Turns its content round and round, or lets it fade in and out, while `on`. */
export function Motion({ kind, on, children }: { kind: "spin" | "pulse"; on: boolean; children: ReactNode }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!on) return;
    const loop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: kind === "spin" ? 1200 : 2000,
        easing: Easing.linear,
        useNativeDriver: Platform.OS !== "web",
      }),
    );
    loop.start();
    return () => {
      loop.stop();
      progress.setValue(0);
    };
  }, [kind, on, progress]);
  const style =
    kind === "spin"
      ? { transform: [{ rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }
      : { opacity: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.35, 1] }) };
  return <Animated.View style={style}>{children}</Animated.View>;
}
