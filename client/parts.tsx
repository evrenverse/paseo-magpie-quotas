import { Icon } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { Pressable, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import type { Account, Window } from "../shared/contracts.ts";
import { heading } from "../shared/describe.ts";
import { logoOf } from "./logos.ts";
import { stateColor, toneColor, track, useLook } from "./look.ts";
import { faint } from "./tint.ts";

type WordsProps = {
  children: ReactNode;
  size?: number;
  color?: string;
  muted?: boolean;
  weight?: "400" | "500" | "600";
  /** On one line, cut off where it ends. */
  line?: boolean;
  style?: StyleProp<TextStyle>;
};

export function Words({ children, size = 12.5, color, muted, weight = "400", line, style }: WordsProps) {
  const { c } = useLook();
  return (
    <Text
      numberOfLines={line ? 1 : undefined}
      style={[
        {
          fontSize: size,
          color: color ?? (muted ? c.foregroundMuted : c.foreground),
          fontWeight: weight,
          fontVariant: ["tabular-nums"],
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function Logo({ provider, size = 18 }: { provider: string; size?: number }) {
  const { c } = useLook();
  return <Icon icon={logoOf(provider)} size={size} color={c.foreground} />;
}

/** Grey when `muted`: the account cannot be used now, however much of this window is left. */
export function Meter({ window: w, height = 5, muted = false }: { window: Window; height?: number; muted?: boolean }) {
  const { c } = useLook();
  if (w.reading === "unlimited" || w.reading === "text") return <View style={{ height }} />;
  const color = muted ? (faint(c.foregroundMuted, 0.6) ?? c.foregroundMuted) : toneColor(c, w.tone);
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: track(c), overflow: "hidden" }}>
      <View style={{ height, width: `${w.used}%`, borderRadius: height / 2, backgroundColor: color }} />
    </View>
  );
}

/** How many agents work on an account; a dash when that could not be read. */
export function AgentCount({ agents }: { agents: string[] | null }) {
  const { c } = useLook();
  const some = Boolean(agents?.length);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Icon name="Bot" size={14} color={some ? c.accent : c.foregroundMuted} />
      <Words muted={!some} weight={some ? "600" : "400"}>
        {agents ? agents.length : "–"}
      </Words>
    </View>
  );
}

/** The state as a mark beside a name. A ring instead of a dot where the account does not count. */
export function StateDot({ account }: { account: Account }) {
  const { c } = useLook();
  const color = stateColor(c, account);
  const hollow = account.state === "denied" || account.state === "unknown";
  return (
    <View
      style={{ width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, borderColor: color, backgroundColor: hollow ? undefined : color }}
    />
  );
}

type OpenerProps = {
  account: Account;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** On devices with a pointer. */
  hover?: ViewStyle;
};

/** What opens an account's details: a tile, a row, a lane. */
export function Opener({ account, children, style, hover }: OpenerProps) {
  const { say, open, toggle } = useLook();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={say.spoken(account)}
      aria-expanded={open === account.id}
      onPress={() => toggle(account.id)}
      style={(state) => [
        style,
        (state as { hovered?: boolean }).hovered ? hover : null,
        state.pressed ? { opacity: 0.7 } : null,
      ]}
    >
      {children}
    </Pressable>
  );
}

/** `provider` is null for the group of providers with a single account. */
export function Heading({ provider, name, accounts }: { provider: string | null; name: string; accounts: Account[] }) {
  const { c, t, f, compact } = useLook();
  const { free, of, here, week, agents } = heading(accounts);
  const [count, counted] = t.free(free, of, here);
  const rest = [
    ...(week !== null && !compact ? [t.weekAverage(f.percent(week))] : []),
    ...(agents === null ? [] : [f.agents(agents)]),
  ];
  return (
    <View accessibilityRole="header" style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 }}>
      {provider === null ? null : <Logo provider={provider} />}
      <Words size={15} weight="600" line style={{ flexShrink: 1 }}>
        {name}
      </Words>
      <Words size={13} muted line style={{ marginLeft: "auto" }}>
        {of > 0 ? (
          <>
            <Text style={{ color: c.foreground, fontWeight: "600" }}>{count}</Text>
            {` ${counted}`}
          </>
        ) : (
          t.notHere
        )}
        {rest.map((part) => ` · ${part}`).join("")}
      </Words>
    </View>
  );
}

/** A line of the list's end: "Switched off: a, b". */
export function EndLine({ title, entries }: { title: string; entries: { name: string; rest?: string }[] }) {
  if (!entries.length) return null;
  return (
    <Words muted style={{ marginTop: 14 }}>
      {`${title}: `}
      {entries.map(({ name, rest }, i) => (
        <Words key={i} muted>
          {i > 0 ? (rest ? "; " : ", ") : ""}
          <Words weight="500">{name}</Words>
          {rest ? ` ${rest}` : ""}
        </Words>
      ))}
    </Words>
  );
}
