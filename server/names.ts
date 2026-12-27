type Named = { provider: string; providerName: string; alias?: string; user?: string; plan?: string };

const ADDRESS = /[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}/gi;
const PREFIXED_KEY = /\b(?:sk|pk|rk|api|key|ghp|gho|xai|AIza)[-_][\w-]{8,}/g;
const LONG_TOKEN = /[\w.+/=-]{24,}/g;

/** Vendor texts go to the client without addresses and without anything that looks like a key. */
export function mask(text: string): string {
  return text
    .replace(ADDRESS, "…")
    .replace(PREFIXED_KEY, "…")
    .replace(LONG_TOKEN, (token) => (/\d/.test(token) && /[a-z]/i.test(token) ? "…" : token));
}

const local = (name: string) => name.split("@")[0];

/**
 * Display names, in the order of the cards: the only account of a provider is called like the provider, the others by
 * alias or the part of the address before the @. The whole address is never needed: where that is not enough, the
 * domain's first label, the plan or a number tells them apart.
 */
export function names(cards: Named[]): string[] {
  const alone = (c: Named) => cards.filter((o) => o.provider === c.provider).length === 1;
  const steps: ((c: Named) => string | undefined)[] = [
    (c) => (c.alias ?? c.user)?.split("@")[1]?.split(".")[0],
    (c) => c.plan,
  ];
  let out = cards.map((c) => (alone(c) ? c.providerName : local(c.alias?.trim() || c.user || "") || c.providerName));
  const clash = (i: number) => cards.some((c, j) => j !== i && c.provider === cards[i].provider && out[j] === out[i]);
  const base = out;
  for (const step of steps) {
    const next = out.map((name, i) => {
      const more = clash(i) ? step(cards[i]) : undefined;
      return more ? `${base[i]} · ${more}` : name;
    });
    // Only worth its length if it tells at least two of them apart.
    const better = next.map((name, i) => {
      const rivals = next.filter((_, j) => cards[j].provider === cards[i].provider && out[j] === out[i]);
      return new Set(rivals).size > 1 ? name : out[i];
    });
    out = better;
  }
  return out.map((name, i) => {
    const before = out.slice(0, i).filter((o, j) => o === name && cards[j].provider === cards[i].provider).length;
    return before ? `${name} ${before + 1}` : name;
  });
}
