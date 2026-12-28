import type { ReactNode } from "react";
import { View, type DimensionValue } from "react-native";
import type { Account, Board, Tone, Window } from "../shared/contracts.ts";
import { isFree } from "../shared/state.ts";
import { arrange, position, ticks } from "../shared/timeline.ts";
import { Details } from "./details.tsx";
import { toneColor, useLook } from "./look.ts";
import { AgentCount, EndLine, Logo, Opener, Words } from "./parts.tsx";
import { faint } from "./tint.ts";

type Provider = Board["providers"][number];

const percent = (n: number): DimensionValue => `${n}%`;
const MARK = 60;
/** Centres its content on a point of the track. */
const centred = (at: number) => ({ position: "absolute" as const, left: percent(at), width: MARK, marginLeft: -MARK / 2, alignItems: "center" as const });

export function Timeline({ providers }: { providers: Provider[] }) {
  const { c, t, f, say, now, language, compact } = useLook();
  const named = compact ? 2 : 3;
  const { back, lanes, later, still, broken } = arrange(providers.flatMap((p) => p.accounts), now);
  const { hours, days, midnights } = ticks(now, language, compact);
  const providerOf = (a: Account) => providers.find((p) => p.accounts.includes(a))?.id ?? "";
  // Below the track no logo tells two accounts of the same name apart.
  const called = (a: Account) => {
    const provider = providers.find((p) => p.accounts.includes(a))?.name;
    return providers.length < 2 || !provider || provider === a.name ? a.name : `${provider} · ${a.name}`;
  };
  return (
    <View>
      {back.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginBottom: 14 }}>
          <Words size={13} muted style={{ marginRight: 4 }}>
            {t.freeAgain}
          </Words>
          {back.slice(0, named).map((a) => (
            <View
              key={a.id}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 7,
                height: 26,
                maxWidth: "100%",
                paddingHorizontal: 10,
                borderRadius: 13,
                backgroundColor: c.surface2,
              }}
            >
              <Logo provider={providerOf(a)} size={13} />
              <Words weight="600" line style={{ flexShrink: 1 }}>
                {a.name}
              </Words>
              <Words muted line style={{ flexShrink: 0 }}>
                {say.trouble(a)?.next}
              </Words>
            </View>
          ))}
          {back.length > named ? <Words muted>{`+${back.length - named}`}</Words> : null}
        </View>
      ) : null}

      {lanes.length ? (
        <>
          <Lane name={null} height={38}>
            {[t.next5Hours, t.next7Days].map((title, i) => (
              <Words key={title} size={12} weight="600" line style={{ position: "absolute", top: 1, left: percent(i * 51) }}>
                {title}
              </Words>
            ))}
            {[...hours, ...days].map(({ at, text }) => (
              <View key={at} style={[centred(at), { bottom: 3 }]}>
                <Words size={11} muted line>
                  {text}
                </Words>
              </View>
            ))}
          </Lane>
          {lanes.map((a) => (
            <View key={a.id}>
              <Opener account={a} style={{ opacity: a.state === "denied" ? 0.5 : 1 }} hover={{ backgroundColor: c.surface1 }}>
                <Lane
                  height={34}
                  name={
                    <>
                      <Logo provider={providerOf(a)} size={14} />
                      <Words size={13} weight="600" color={a.mine ? c.accent : undefined} muted={a.state === "blocked"} line style={{ flex: 1 }}>
                        {a.name}
                      </Words>
                      <AgentCount agents={a.agents} />
                    </>
                  }
                >
                  <Track account={a} midnights={midnights} />
                </Lane>
              </Opener>
              <Details account={a} style={{ marginTop: 4, marginBottom: 8 }} />
            </View>
          ))}
          <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 6, marginTop: 14 }}>
            <Legend text={t.legendReset}>
              <Mark tone="ok" text={compact ? "40" : f.percent(40)} />
            </Legend>
            {lanes.some((a) => a.blockedBy !== null) ? (
              <Legend text={t.legendFull}>
                <View style={{ width: 26, height: 12, borderRadius: 4, backgroundColor: faint(c.foregroundMuted, 0.35) ?? c.border }} />
              </Legend>
            ) : null}
            {lanes.some((a) => a.state === "denied") ? (
              <Words size={12} muted>
                {t.faint}
              </Words>
            ) : null}
          </View>
        </>
      ) : null}

      <EndLine title={t.signInInvalid} entries={broken.filter((a) => a.problem?.kind === "signin").map((a) => ({ name: called(a) }))} />
      <EndLine title={t.unreadable} entries={broken.filter((a) => a.problem?.kind === "unread").map((a) => ({ name: called(a) }))} />
      <EndLine
        title={t.later}
        entries={later.map(({ account, window }) => ({
          name: called(account),
          rest: `${say.value(window)}, ${window.resetsAt ? t.renews(f.until(window.resetsAt)) : ""}`,
        }))}
      />
      <EndLine
        title={t.noReset}
        entries={still.map((a) => ({ name: called(a), rest: a.balance ?? (a.shown.length ? say.detail(a.windows[a.shown[0]]) : undefined) }))}
      />
    </View>
  );
}

function Lane({ name, height, children }: { name: ReactNode; height: number; children: ReactNode }) {
  const { compact } = useLook();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", height, gap: compact ? 8 : 10 }}>
      <View style={{ width: compact ? 122 : 128, flexDirection: "row", alignItems: "center", gap: 7 }}>{name}</View>
      <View style={{ flex: 1, height }}>{children}</View>
    </View>
  );
}

function Track({ account: a, midnights }: { account: Account; midnights: number[] }) {
  const { c, f, compact, now } = useLook();
  const blocking = a.blockedBy !== null ? a.windows[a.blockedBy] : null;
  const until = blocking?.resetsAt ? position(blocking.resetsAt, now) : null;
  const marks = a.shown.flatMap((i): { window: Window; at: number }[] => {
    const window = a.windows[i];
    const at = window.resetsAt ? position(window.resetsAt, now) : null;
    // A window that starts anew before the full one does not free the account, so it gets no mark.
    return at === null || (until !== null && at < until) ? [] : [{ window, at }];
  });
  return (
    <>
      {[0, 51].map((left) => (
        <View key={left} style={{ position: "absolute", top: 0, bottom: 0, left: percent(left), width: "49%", backgroundColor: c.surface1 }} />
      ))}
      {midnights.map((at) => (
        <View key={at} style={{ position: "absolute", top: 0, bottom: 0, left: percent(at), width: 1, backgroundColor: c.border }} />
      ))}
      {blocking && until !== null ? (
        <View
          style={{
            position: "absolute",
            left: 0,
            top: 11,
            height: 12,
            width: percent(until),
            borderRadius: 4,
            backgroundColor: faint(c.foregroundMuted, 0.35) ?? c.border,
          }}
        />
      ) : null}
      {marks.map(({ window, at }, i) => (
        <View key={i} style={[centred(at), { top: 7 }]}>
          <Mark
            tone={isFree(a) ? window.tone : null}
            muted={a.state === "blocked"}
            text={compact ? String(window.used) : f.percent(window.used)}
          />
        </View>
      ))}
    </>
  );
}

/** Without a tone it is grey. The lanes of accounts not allowed here are faint as a whole, so their text is not `muted` too. */
function Mark({ tone, muted, text }: { tone: Tone | null; muted?: boolean; text: string }) {
  const { c } = useLook();
  const color = tone ? toneColor(c, tone) : c.foregroundMuted;
  return (
    // Solid underneath, so that a bar does not shine through.
    <View style={{ height: 20, minWidth: 26, borderRadius: 10, backgroundColor: c.surface0, overflow: "hidden" }}>
      <View
        style={{
          flex: 1,
          paddingHorizontal: 5,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 10,
          borderWidth: 1.5,
          borderColor: color,
          backgroundColor: faint(color, 0.16) ?? undefined,
        }}
      >
        <Words size={11.5} weight="600" line muted={muted} style={{ lineHeight: 15 }}>
          {text}
        </Words>
      </View>
    </View>
  );
}

function Legend({ text, children }: { text: string; children: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
      {children}
      <Words size={12} muted>
        {text}
      </Words>
    </View>
  );
}
