import { Fragment, type ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import type { Account } from "../shared/contracts.ts";
import { useLook } from "./look.ts";
import { Words } from "./parts.tsx";

const TITLES = 5;

/** Everything known about an account, below what was pressed. Draws nothing while it is not the open one. */
export function Details({ account: a, style }: { account: Account; style?: StyleProp<ViewStyle> }) {
  const { c, t, f, say, open } = useLook();
  if (open !== a.id) return null;

  const rows: [string, ReactNode][] = [];
  if (a.problem) {
    rows.push(a.problem.kind === "signin" ? [t.signInInvalid, t.signInHint] : [t.unreadable, a.problem.text]);
    if (a.problem.kind === "signin") rows.push([t.error, a.problem.text]);
  }
  for (const w of a.windows) rows.push([f.label(w.label), say.detail(w)]);
  if (a.balance !== null) rows.push([t.balance, a.balance]);
  if (a.agents) {
    const more = a.agents.length - TITLES;
    rows.push([
      t.agents,
      a.agents.length === 0 ? (
        t.none
      ) : (
        <View>
          {a.agents.slice(0, TITLES).map((title, i) => (
            <Words key={i} line>
              {title}
            </Words>
          ))}
          {more > 0 ? <Words muted>{t.more(more)}</Words> : null}
        </View>
      ),
    ]);
  }
  if (a.today) rows.push([t.today, t.requests(f.number(a.today.calls), f.dollars(a.today.cost))]);
  if (a.lastUsedAt) rows.push([t.lastUsed, f.when(a.lastUsedAt)]);
  if (a.readAt) rows.push([t.readAt, f.when(a.readAt)]);
  if (a.readError) rows.push([t.readError, a.readError]);
  if (a.plan) rows.push([t.plan, a.plan]);
  if (a.denied) rows.push([t.rule, t.reason(a.denied)]);
  if (a.conditional) rows.push([t.rule, t.conditional]);

  return (
    <View style={[{ paddingVertical: 12, paddingHorizontal: 14, borderRadius: 10, backgroundColor: c.surface2, gap: 5 }, style]}>
      {rows.map(([label, value], i) => (
        <View key={i} style={{ flexDirection: "row", gap: 16 }}>
          <Words muted style={{ width: 96 }}>
            {label}
          </Words>
          <View style={{ flex: 1, minWidth: 0 }}>{typeof value === "string" ? <Words>{value}</Words> : <Fragment>{value}</Fragment>}</View>
        </View>
      ))}
    </View>
  );
}
