import { useRpc, type PluginComposerPillItemProps } from "@getpaseo/plugin/client";
import { Icon, Loading, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, Pressable, View, useWindowDimensions } from "react-native";
import { readRpc, type Board, type ViewSettings } from "../shared/contracts.ts";
import { describer } from "../shared/describe.ts";
import { formatter } from "../shared/format.ts";
import { texts } from "../shared/text.ts";
import { useView } from "./language.ts";
import { LookContext, useLook, type Look } from "./look.ts";
import { legible } from "./tint.ts";
import { Motion, useReducedMotion } from "./motion.tsx";
import { Overview } from "./overview.tsx";
import { EndLine, Logo, Words } from "./parts.tsx";
import { createPoller, lastFor, type Live, type Poller } from "./poller.ts";
import { Table } from "./table.tsx";
import { Timeline } from "./timeline.tsx";

type View3 = ViewSettings["view"];

const VIEWS = [
  { id: "overview", icon: "LayoutGrid" },
  { id: "table", icon: "Rows3" },
  { id: "timeline", icon: "Clock" },
] as const;

// The last board of each chat, so that a dialog starts with one instead of blank.
const lasts = new Map<string, Live>();

function useLive(agentId: string): { live: Live | null; poller: { current: Poller | null } } {
  const rpc = useRpc(readRpc);
  const read = useRef(rpc);
  read.current = rpc;
  const [live, setLive] = useState(() => lastFor(agentId, lasts) ?? null);
  const poller = useRef<Poller | null>(null);
  useEffect(() => {
    const current = createPoller({
      last: lastFor(agentId, lasts),
      read: (refresh, quick) => read.current({ agentId, refresh, quick }),
      onChange(next) {
        lasts.set(agentId, next);
        setLive(next);
      },
    });
    poller.current = current;
    const see = (state: string | null) => current.setVisible(state !== "background");
    const subscription = AppState.addEventListener("change", see);
    see(AppState.currentState);
    current.start();
    return () => {
      subscription.remove();
      current.stop();
      poller.current = null;
    };
  }, [agentId]);
  return { live, poller };
}

// A bottom sheet has its height from paseo. A dialog grows with its content, up to 85 % of the window inside a margin of
// 24, less paseo's header and border.
// shortcut: paseo's own measures, which it tells no plugin; should they change, its scroller takes over or the dialog
// stays a little lower.
const heightLeft = (windowHeight: number) => Math.max(240, Math.floor((windowHeight - 48) * 0.85) - 67);

type DialogProps = Pick<PluginComposerPillItemProps, "agentId" | "theme" | "layout">;

/** The dialog's content. It reads while it is mounted, so it must be mounted only while the dialog is open. */
export function Dialog({ agentId, theme, layout }: DialogProps) {
  const { live, poller } = useLive(agentId);
  const settings = useView();
  const toast = useToast();
  const { height } = useWindowDimensions();
  const [chosen, setChosen] = useState<View3 | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  if (!settings.ready) return null;

  const { language } = settings;
  const now = Date.now();
  const t = texts[language];
  const f = formatter(language, now);
  const look: Look = {
    c: { ...theme.colors, accent: legible(theme.colors.accent, theme.colors.surface0, theme.colors.foreground) },
    compact: layout.compact,
    language,
    t,
    f,
    say: describer(t, f),
    now,
    open,
    toggle: (id) => setOpen(open === id ? null : id),
  };
  const view = chosen ?? settings.values.view;
  const board = live?.board ?? null;
  const pad = layout.compact ? 14 : 18;

  const readAgain = async () => {
    if ((await poller.current?.refresh()) === "failed") toast.error(t.readAgainFailed);
  };

  return (
    <LookContext.Provider value={look}>
      <View style={layout.compact ? { flex: 1, minHeight: 0 } : { maxHeight: heightLeft(height) }}>
        {board ? (
          <Shown
            board={board}
            view={view}
            pad={pad}
            filter={filter}
            onFilter={setFilter}
            onView={(id) => {
              setChosen(id);
              settings.save({ view: id });
            }}
          />
        ) : live?.problem ? (
          <Problem problem={live.problem} />
        ) : (
          <View accessibilityLabel={t.loading} style={{ flexGrow: 1, minHeight: 220 }}>
            <Loading />
          </View>
        )}
        {live ? <Footer live={live} pad={pad} onReadAgain={() => void readAgain()} /> : null}
      </View>
    </LookContext.Provider>
  );
}

type ShownProps = {
  board: Board;
  view: View3;
  pad: number;
  filter: string | null;
  onFilter(provider: string | null): void;
  onView(view: View3): void;
};

function Shown({ board, view, pad, filter, onFilter, onView }: ShownProps) {
  const { c, t, compact } = useLook();
  // A provider can disappear while it is the chosen one.
  const only = board.providers.some((p) => p.id === filter) ? filter : null;
  const providers = board.providers.filter((p) => only === null || p.id === only);
  const chips = board.providers.length > 2;
  return (
    <>
      <View
        style={{
          paddingTop: 12,
          paddingHorizontal: pad,
          gap: 10,
          ...(chips ? { paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: c.border } : null),
        }}
      >
        <View accessibilityRole="tablist" style={{ flexDirection: "row", padding: 3, borderRadius: 10, backgroundColor: c.surface2 }}>
          {VIEWS.map(({ id, icon }) => (
            <Choice key={id} selected={id === view} onPress={() => onView(id)} style={{ flex: 1, height: 30, borderRadius: 8 }} on={c.surface0}>
              <Icon name={icon} size={14} color={id === view ? c.foreground : c.foregroundMuted} />
              <Words size={13} weight={id === view ? "600" : "400"} muted={id !== view} line>
                {t[id]}
              </Words>
            </Choice>
          ))}
        </View>
        {chips ? (
          <View accessibilityRole="tablist" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {[{ id: null, name: t.all }, ...board.providers].map(({ id, name }) => (
              <Choice
                key={id ?? ""}
                selected={id === only}
                onPress={() => onFilter(id)}
                style={{ height: 28, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, borderColor: id === only ? c.foregroundMuted : c.border }}
                on={c.surface2}
              >
                {id === null ? null : <Logo provider={id} size={14} />}
                <Words muted={id !== only} line>
                  {name}
                </Words>
              </Choice>
            ))}
          </View>
        ) : null}
      </View>
      <ScrollView style={{ flexGrow: compact ? 1 : 0, flexShrink: 1, flexBasis: compact ? 0 : "auto", minHeight: 0 }} contentContainerStyle={{ paddingTop: 14, paddingBottom: 18, paddingHorizontal: pad }}>
        {board.providers.length === 0 ? (
          <Words size={13} muted>
            {t.empty}
          </Words>
        ) : view === "table" ? (
          <Table providers={providers} />
        ) : view === "timeline" ? (
          <Timeline providers={providers} />
        ) : (
          <Overview board={board} providers={providers} filtered={only !== null} />
        )}
        {only === null ? <Ending board={board} /> : null}
      </ScrollView>
    </>
  );
}

function Ending({ board }: { board: Board }) {
  const { c, t, f } = useLook();
  return (
    <>
      <EndLine title={t.unmetered} entries={board.unmetered.map(({ name, agents }) => ({ name, rest: agents ? `(${f.agents(agents)})` : "" }))} />
      <EndLine title={t.switchedOff} entries={board.off.map((name) => ({ name }))} />
      {board.unassigned ? (
        <Words muted style={{ marginTop: 14 }}>
          {`${t.unassigned}: ${f.agents(board.unassigned)}`}
        </Words>
      ) : null}
      {board.missing.length ? (
        <Words color={c.statusWarning} style={{ marginTop: 14 }}>
          {t.notReadable(board.missing.map((part) => t.missing[part]).join(", "))}
        </Words>
      ) : null}
    </>
  );
}

type ChoiceProps = {
  selected: boolean;
  onPress(): void;
  /** The background of the chosen one. */
  on: string;
  style: object;
  children: ReactNode;
};

// States go through `aria-*`: on the web React Native drops `accessibilityState`.
function Choice({ selected, onPress, on, style, children }: ChoiceProps) {
  return (
    <Pressable
      accessibilityRole="tab"
      aria-selected={selected}
      onPress={onPress}
      style={[
        { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
        style,
        selected ? { backgroundColor: on } : null,
      ]}
    >
      {children}
    </Pressable>
  );
}

function Problem({ problem }: { problem: NonNullable<Live["problem"]> }) {
  const { c, t } = useLook();
  return (
    <View style={{ flexGrow: 1, minHeight: 220, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 }}>
      <Icon name={problem === "down" ? "Unplug" : "Lock"} size={22} color={c.foregroundMuted} />
      <Words size={15} weight="600" style={{ textAlign: "center" }}>
        {problem === "down" ? t.down : t.refused(problem.refused)}
      </Words>
      {problem === "down" ? (
        <Words size={13} muted style={{ textAlign: "center" }}>
          {t.downHint}
        </Words>
      ) : null}
    </View>
  );
}

function Footer({ live, pad, onReadAgain }: { live: Live; pad: number; onReadAgain(): void }) {
  const { c, t, f, compact } = useLook();
  const [, count] = useState(0);
  useEffect(() => {
    if (!live.visible) return;
    const timer = setInterval(() => count((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [live.visible]);
  const still = useReducedMotion() || !live.visible;

  const now = Date.now();
  const age = live.readAt === null ? null : Math.max(0, now - live.readAt);
  const today = live.board?.today;
  const resting = live.refreshing || now < live.refreshableAt;
  const color = live.problem ? c.statusWarning : c.statusSuccess;
  const status = () => {
    if (!live.board) return null;
    if (live.problem && live.problem !== "down") return t.notLetIn(live.problem.refused);
    if (live.readAt === null || age === null) return live.problem ? t.down : t.loading;
    if (live.problem) return t.noAnswer(f.lasting(age));
    // At first the last board shows, until the new one is there.
    return age < 60_000 ? t.live(f.lasting(age)) : `${t.readAt} ${f.when(new Date(live.readAt).toISOString())}`;
  };
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        height: 42,
        paddingHorizontal: pad,
        borderTopWidth: 1,
        borderTopColor: c.border,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
        {status() === null ? null : (
          <>
            <Motion kind="pulse" on={!still && !live.problem}>
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
            </Motion>
            <Words size={12} muted={!live.problem} color={live.problem ? color : undefined} line>
              {status()}
            </Words>
          </>
        )}
      </View>
      {today ? (
        <Words size={12} muted line style={{ flexShrink: 1 }}>
          {`${t.today} ${f.dollars(today.cost)} ${compact ? t.apiValue : t.atApiPrices}`}
        </Words>
      ) : null}
      <Pressable
        accessibilityRole="button"
        aria-busy={live.refreshing}
        disabled={resting}
        onPress={onReadAgain}
        hitSlop={8}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 7, opacity: pressed || (resting && !live.refreshing) ? 0.5 : 1 })}
      >
        <Motion kind="spin" on={!still && live.refreshing}>
          <Icon name="RefreshCw" size={13} color={c.foregroundMuted} />
        </Motion>
        <Words size={12} muted line>
          {t.readAgain}
        </Words>
      </Pressable>
    </View>
  );
}
