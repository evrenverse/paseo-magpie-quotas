import { Icon } from "@getpaseo/plugin/client/ui";
import { View, type ViewStyle } from "react-native";
import type { Account, Board, Window } from "../shared/contracts.ts";
import { Details } from "./details.tsx";
import { stateColor, useLook } from "./look.ts";
import { AgentCount, Heading, Meter, Opener, StateDot, Words } from "./parts.tsx";

type Provider = Board["providers"][number];

export function Table({ providers }: { providers: Provider[] }) {
  return (
    <View style={{ gap: 20 }}>
      {providers.map((p) => (
        <Block key={p.id} provider={p} />
      ))}
    </View>
  );
}

function useColumns() {
  const { compact } = useLook();
  const row: ViewStyle = {
    flexDirection: "row",
    alignItems: "center",
    gap: compact ? 12 : 14,
    marginHorizontal: compact ? -6 : -8,
    paddingHorizontal: compact ? 6 : 8,
    borderRadius: 8,
  };
  return { row, name: compact ? 84 : 104, agents: compact ? 34 : 36, last: compact ? 0 : 40 };
}

// The bar under a percentage and its distance: cells without one keep that much free, so that all texts are level.
const BAR = { paddingBottom: 7 };

function Block({ provider: { id, name, accounts } }: { provider: Provider }) {
  const { c, t, f, say } = useLook();
  const { row, ...width } = useColumns();
  const example = accounts.find((a) => a.shown.length);
  const heads = example
    ? example.shown.map((i) => f.label(example.windows[i].label))
    : accounts.some((a) => a.balance !== null)
      ? [t.balance]
      : [];
  // The first window beyond those two, on wide layouts.
  const hidden = (a: Account) =>
    a.windows[a.shown[0]]?.side ? [] : a.windows.filter((w, i) => w.side && !a.shown.includes(i));
  const extra = accounts.flatMap(hidden).map((w) => f.label(w.label))[0];
  const extraOf = (a: Account) => {
    const found = hidden(a).find((w) => f.label(w.label) === extra);
    return found ? say.value(found) : "";
  };
  return (
    <View>
      <Heading provider={id} name={name} accounts={accounts} />
      <View style={[row, { height: 24 }]}>
        <Words size={12} muted line style={{ width: width.name }}>
          {t.account}
        </Words>
        <View accessible accessibilityLabel={t.agentsAtWork} style={{ width: width.agents }}>
          <Icon name="Bot" size={14} color={c.foregroundMuted} />
        </View>
        {[0, 1].map((i) => (
          <Words key={i} size={12} muted line style={{ flex: 1 }}>
            {heads[i] ?? ""}
          </Words>
        ))}
        {width.last ? (
          <Words size={12} muted line style={{ width: width.last, textAlign: "right" }}>
            {extra ?? ""}
          </Words>
        ) : null}
      </View>
      {accounts.map((a) => (
        <View key={a.id}>
          <Opener
            account={a}
            hover={a.mine ? undefined : { backgroundColor: c.surface1 }}
            style={[row, { height: 40 }, a.mine ? { backgroundColor: c.surface2 } : null]}
          >
            <View style={{ width: width.name, flexDirection: "row", alignItems: "center", gap: 7, ...BAR }}>
              <StateDot account={a} />
              <Words size={13.5} weight="600" line muted={a.state === "denied"} style={{ flex: 1 }}>
                {a.name}
              </Words>
            </View>
            <View style={{ width: width.agents, ...BAR }}>
              <AgentCount agents={a.agents} />
            </View>
            <Cells account={a} heads={heads} />
            {width.last ? (
              <Words size={12} muted line style={{ width: width.last, textAlign: "right", ...BAR }}>
                {extraOf(a)}
              </Words>
            ) : null}
          </Opener>
          <Details account={a} style={{ marginTop: 4, marginBottom: 8 }} />
        </View>
      ))}
    </View>
  );
}

function Cells({ account: a, heads }: { account: Account; heads: string[] }) {
  const { c, say } = useLook();
  if (a.state === "unusable" || !a.shown.length) {
    const stopped = say.trouble(a);
    return (
      <Words size={13} weight="600" line color={stopped ? stateColor(c, a) : c.foreground} style={{ flex: 1, ...BAR }}>
        {stopped && a.problem ? stopped.why : (a.balance ?? "–")}
      </Words>
    );
  }
  return (
    <>
      {[0, 1].map((i) => {
        const w = a.windows[a.shown[i]];
        return w ? <Cell key={i} window={w} head={heads[i]} muted={a.state === "denied"} /> : <View key={i} style={{ flex: 1 }} />;
      })}
    </>
  );
}

function Cell({ window: w, head, muted }: { window: Window; head: string | undefined; muted: boolean }) {
  const { f, say } = useLook();
  const label = f.label(w.label);
  // An account on another plan can have another window here than its column says.
  const own = label === head ? "" : `${label} `;
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 6 }}>
        <Words size={13} weight="600" muted={muted}>
          {say.value(w)}
        </Words>
        <Words size={12} muted line style={{ flexShrink: 1 }}>
          {own + (w.resetsAt ? f.short(w.resetsAt) : "–")}
        </Words>
      </View>
      <View style={{ opacity: muted ? 0.5 : 1 }}>
        <Meter window={w} height={4} />
      </View>
    </View>
  );
}
