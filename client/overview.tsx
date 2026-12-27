import { Icon } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import type { Account, Board, Window } from "../shared/contracts.ts";
import { modelWindow } from "../shared/describe.ts";
import { Details } from "./details.tsx";
import { stateColor, useLook } from "./look.ts";
import { AgentCount, Heading, Logo, Meter, Opener, StateDot, Words } from "./parts.tsx";

type Provider = Board["providers"][number];
type Entry = { provider: string; account: Account };

const isFree = ({ account }: Entry) => account.state === "free" || account.state === "tight";

export function Overview({ board, providers, filtered }: { board: Board; providers: Provider[]; filtered: boolean }) {
  const { t } = useLook();
  const { chat } = board;
  const home = providers.find((p) => p.accounts.some((a) => a.mine));
  // One heading each would be longer than what they hold.
  const single = providers.filter((p) => p !== home && p.accounts.length === 1);
  const gathered = single.length > 1 ? single : [];
  const entries = (p: Provider) => p.accounts.map((account) => ({ provider: p.id, account }));

  return (
    <View style={{ gap: 20 }}>
      {!filtered && chat === null && !board.missing.includes("agents") ? <NoChat text={t.noRequest} /> : null}
      {!filtered && chat?.elsewhere ? <NoChat text={(chat.elsewhere.on ? t.elsewhere : t.elsewhereOff)(chat.elsewhere.name)} /> : null}
      {!filtered && chat?.account === null && !chat.elsewhere && !board.missing.includes("accounts") ? <NoChat text={t.gone} /> : null}
      {providers
        .filter((p) => !gathered.includes(p))
        .map((p) => (
          <Section key={p.id} provider={p.id} name={p.name} entries={entries(p)} model={chat?.model ?? ""} />
        ))}
      {gathered.length ? <Section provider={null} name={t.otherProviders} entries={gathered.flatMap(entries)} model="" /> : null}
    </View>
  );
}

function NoChat({ text }: { text: string }) {
  const { c, t } = useLook();
  return (
    <View style={{ paddingVertical: 14, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: c.border, gap: 2 }}>
      <Words size={12} muted>
        {t.thisChat}
      </Words>
      <Words size={13}>{text}</Words>
    </View>
  );
}

function Section({ provider, name, entries, model }: { provider: string | null; name: string; entries: Entry[]; model: string }) {
  const mine = entries.find(({ account }) => account.mine);
  const others = entries.filter((e) => e !== mine);
  const free = others.filter(isFree);
  const denied = others.filter(({ account }) => account.state === "denied");
  const stopped = others.filter((e) => !isFree(e) && !denied.includes(e));
  const logos = provider === null;
  return (
    <View>
      <Heading provider={provider} name={name} accounts={entries.map(({ account }) => account)} />
      <View style={{ gap: 8 }}>
        {mine ? <ChatCard entry={mine} providerName={name} model={model} /> : null}
        {free.length ? <Tiles entries={free} logos={logos} /> : null}
        {stopped.length ? <Stopped entries={stopped} logos={logos} /> : null}
        {denied.length ? <Denied entries={denied} /> : null}
      </View>
    </View>
  );
}

function ChatCard({ entry: { provider, account: a }, providerName, model }: { entry: Entry; providerName: string; model: string }) {
  const { c, t, say } = useLook();
  const hint = say.hint(a);
  const stopped = a.state === "denied" || say.trouble(a) !== null;
  const hintColor = stopped ? stateColor(c, a) : c.statusWarning;
  const own = modelWindow(a, model);
  // For a provider with one account the name would stand here twice.
  const second = [...(a.name === providerName ? [] : [providerName]), model].filter(Boolean).join(" · ");
  return (
    <>
      <Opener
        account={a}
        hover={{ borderColor: c.foreground }}
        style={{ paddingVertical: 14, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: c.accent, backgroundColor: c.surface1 }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ width: 38, height: 38, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: c.surface2 }}>
            <Logo provider={provider} size={21} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Words size={12} muted>
              {t.thisChat}
            </Words>
            <Words size={16} weight="600" line>
              {a.name}
            </Words>
            <Words size={12} muted line>
              {second}
            </Words>
          </View>
          <AgentCount agents={a.agents} />
        </View>
        {a.shown.length ? (
          <View style={{ flexDirection: "row", gap: 20, marginTop: 14 }}>
            {a.shown.map((i) => (
              <CardWindow key={i} window={a.windows[i]} />
            ))}
            {a.shown.length === 1 ? <View style={{ flex: 1 }} /> : null}
          </View>
        ) : a.balance !== null ? (
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 7, marginTop: 10 }}>
            <Words size={22} weight="600">
              {a.balance}
            </Words>
            <Words size={12} muted>
              {t.balance}
            </Words>
          </View>
        ) : null}
        {own && !a.shown.includes(a.windows.indexOf(own)) ? (
          <Words muted style={{ marginTop: 12 }}>
            <Words weight="600">{"text" in own.label ? own.label.text : ""}</Words>
            {` ${say.detail(own)}`}
          </Words>
        ) : null}
        {hint ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginTop: 12 }}>
            <Icon name={a.state === "denied" ? "Lock" : stopped ? "CircleAlert" : "TrendingUp"} size={14} color={hintColor} />
            <Words color={hintColor} style={{ flex: 1 }}>
              {hint}
            </Words>
          </View>
        ) : null}
      </Opener>
      <Details account={a} />
    </>
  );
}

function CardWindow({ window: w }: { window: Window }) {
  const { t, f, say, compact } = useLook();
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 7, marginBottom: 6 }}>
        <Words size={22} weight="600">
          {say.value(w)}
        </Words>
        <Words size={12} muted line style={{ flex: 1 }}>
          {f.label(w.label)}
        </Words>
        <Words size={12} muted line>
          {w.resetsAt ? (compact ? f.until(w.resetsAt) : t.renews(f.until(w.resetsAt))) : ""}
        </Words>
      </View>
      <Meter window={w} height={7} />
    </View>
  );
}

// What takes width beside the content; the empty places of a row need the same.
const TILE = { paddingHorizontal: 12, borderWidth: 1, borderColor: "transparent" };

function Tiles({ entries, logos }: { entries: Entry[]; logos: boolean }) {
  const { compact } = useLook();
  // As few empty places as possible: one tile takes the row, and four stand two by two.
  const columns = Math.min(entries.length, compact || entries.length === 4 ? 2 : 3);
  const rows: Entry[][] = [];
  for (let i = 0; i < entries.length; i += columns) rows.push(entries.slice(i, i + columns));
  return (
    <>
      {rows.map((row) => (
        <View key={row[0].account.id} style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {row.map((entry) => (
              <Tile key={entry.account.id} entry={entry} logo={logos} />
            ))}
            {/* A last row with fewer tiles keeps their width. */}
            {Array.from({ length: columns - row.length }, (_, i) => (
              <View key={i} style={{ flex: 1, ...TILE }} />
            ))}
          </View>
          {row.map(({ account }) => (
            <Details key={account.id} account={account} />
          ))}
        </View>
      ))}
    </>
  );
}

function Tile({ entry: { provider, account: a }, logo }: { entry: Entry; logo: boolean }) {
  const { c, t, f, say, open } = useLook();
  return (
    <Opener
      account={a}
      hover={{ borderColor: c.foregroundMuted }}
      style={{
        flex: 1,
        minWidth: 0,
        ...TILE,
        paddingTop: 11,
        paddingBottom: 10,
        borderRadius: 12,
        borderColor: open === a.id ? c.foregroundMuted : c.border,
        backgroundColor: c.surface1,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 9 }}>
        {logo ? <Logo provider={provider} size={14} /> : null}
        <Words size={14} weight="600" line style={{ flex: 1 }}>
          {a.name}
        </Words>
        <AgentCount agents={a.agents} />
      </View>
      {a.shown.length ? (
        <View style={{ flexDirection: "row", gap: 12 }}>
          {a.shown.map((i) => {
            const w = a.windows[i];
            return (
              <View key={i} style={{ flex: 1, minWidth: 0 }}>
                <Words size={11.5} muted line>
                  {f.label(w.label)}
                </Words>
                <Words size={18} weight="600" line>
                  {say.value(w)}
                </Words>
                <View style={{ marginTop: 4, marginBottom: 5 }}>
                  <Meter window={w} />
                </View>
                <Words size={11.5} muted line>
                  {w.resetsAt ? f.short(w.resetsAt) : w.reading === "text" ? "" : "–"}
                </Words>
              </View>
            );
          })}
          {/* Alone, a bar twice as long would look twice as full. */}
          {a.shown.length === 1 ? <View style={{ flex: 1 }} /> : null}
        </View>
      ) : (
        <View style={{ paddingTop: 15 }}>
          <Words size={18} weight="600" line>
            {a.balance ?? "–"}
          </Words>
          <Words size={11.5} muted>
            {t.balance}
          </Words>
        </View>
      )}
    </Opener>
  );
}

function Stopped({ entries, logos }: { entries: Entry[]; logos: boolean }) {
  const { c, say } = useLook();
  return (
    <View style={{ borderRadius: 12, borderWidth: 1, borderColor: c.border, overflow: "hidden" }}>
      {entries.map(({ provider, account: a }, i) => (
        <View key={a.id} style={i > 0 ? { borderTopWidth: 1, borderTopColor: c.border } : undefined}>
          <Opener
            account={a}
            hover={{ backgroundColor: c.surface1 }}
            style={{ flexDirection: "row", alignItems: "center", gap: 9, height: 36, paddingHorizontal: 12 }}
          >
            <StateDot account={a} />
            {logos ? <Logo provider={provider} size={14} /> : null}
            <Words size={13} weight="600" line style={{ flexShrink: 1 }}>
              {a.name}
            </Words>
            <AgentCount agents={a.agents} />
            <Words muted line style={{ marginLeft: "auto", flexShrink: 0, maxWidth: "50%" }}>
              {say.trouble(a)?.why}
            </Words>
            {say.trouble(a)?.next ? (
              <Words size={13} weight="600" line color={stateColor(c, a)} style={{ minWidth: 80, flexShrink: 0, textAlign: "right" }}>
                {say.trouble(a)?.next}
              </Words>
            ) : null}
          </Opener>
          <Details account={a} style={{ borderRadius: 0 }} />
        </View>
      ))}
    </View>
  );
}

function Denied({ entries }: { entries: Entry[] }) {
  const { c, t } = useLook();
  const byReason = new Map<string, Entry[]>();
  for (const entry of entries) {
    const reason = entry.account.denied ? t.reason(entry.account.denied) : "";
    byReason.set(reason, [...(byReason.get(reason) ?? []), entry]);
  }
  return (
    <>
      {[...byReason].map(([reason, group]) => (
        <View key={reason} style={{ marginTop: 8, gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
            <Icon name="Lock" size={14} color={c.foregroundMuted} />
            <Words muted style={{ flex: 1 }}>
              {`${t.notHere}${reason ? ", " : ""}`}
              <Words weight="500">{reason}</Words>
            </Words>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {group.map(({ account: a }) => (
              <Opener
                key={a.id}
                account={a}
                hover={{ backgroundColor: c.surface1 }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 7,
                  height: 28,
                  maxWidth: "100%",
                  paddingHorizontal: 10,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: c.border,
                }}
              >
                <Words muted line style={{ flexShrink: 1 }}>
                  {a.name}
                </Words>
                <AgentCount agents={a.agents} />
              </Opener>
            ))}
          </View>
          {group.map(({ account }) => (
            <Details key={account.id} account={account} />
          ))}
        </View>
      ))}
    </>
  );
}
