// Minimal subset of the Home Assistant frontend types these cards rely on.

export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  last_changed: string;
}

export interface HomeAssistant {
  states: Record<string, HassEntity>;
  callService(domain: string, service: string, data?: Record<string, unknown>): Promise<unknown>;
  locale?: { language: string };
  /** Localised state text, available in recent Home Assistant versions. */
  formatEntityState?(stateObj: HassEntity, state?: string): string;
  formatEntityAttributeValue?(stateObj: HassEntity, attribute: string, value?: unknown): string;
}

/** Action a card runs on tap: a keyword or an explicit service call. */
export type TapAction =
  | "toggle"
  | "more-info"
  | "run"
  | "none"
  | { service: string; data?: Record<string, unknown>; target?: Record<string, unknown> };

const ACTIVE = new Set([
  "on", "open", "opening", "closing", "playing", "home", "unlocked",
  "heat", "cool", "heat_cool", "auto", "dry", "fan_only", "cleaning", "armed_home",
]);

export const isActive = (s?: HassEntity) => !!s && ACTIVE.has(s.state);

export const domainOf = (entityId: string) => entityId.split(".")[0];

/** What a tap does when the card does not say. */
export const defaultTap = (entityId: string): TapAction => {
  const d = domainOf(entityId);
  if (["light", "switch", "fan", "input_boolean", "siren", "humidifier"].includes(d)) return "toggle";
  if (["scene", "script", "button", "input_button", "automation"].includes(d)) return "run";
  return "more-info";
};

export const runTap = async (el: HTMLElement, hass: HomeAssistant, entityId: string | undefined, action: TapAction) => {
  if (action === "none") return;
  if (typeof action === "object") {
    const [domain, service] = action.service.split(".");
    await hass.callService(domain, service, { ...(action.target ?? {}), ...(action.data ?? {}) });
    return;
  }
  if (!entityId) return;
  if (action === "more-info") return moreInfo(el, entityId);
  if (action === "run") return activate(hass, entityId);
  const d = domainOf(entityId);
  if (d === "cover") return hass.callService("cover", "toggle", { entity_id: entityId });
  if (d === "lock") return moreInfo(el, entityId); // never toggle a lock blindly
  return hass.callService("homeassistant", "toggle", { entity_id: entityId });
};

/** Localised state when Home Assistant provides it, a plain fallback otherwise. */
export const stateText = (hass: HomeAssistant, s?: HassEntity): string => {
  if (!s) return "—";
  if (hass.formatEntityState) return hass.formatEntityState(s);
  const unit = s.attributes.unit_of_measurement;
  return unit ? `${s.state} ${unit}` : s.state.replace(/_/g, " ");
};

/** Tap and long-press (more-info) on the same element. */
export const pressHandlers = (onTap: () => void, onHold: () => void, ms = 500) => {
  let timer: number | undefined;
  let held = false;
  return {
    down: (e: PointerEvent) => {
      if (e.button !== 0) return;
      held = false;
      timer = window.setTimeout(() => {
        held = true;
        onHold();
      }, ms);
    },
    up: () => {
      window.clearTimeout(timer);
      if (!held && timer !== undefined) onTap();
      timer = undefined;
    },
    cancel: () => {
      window.clearTimeout(timer);
      timer = undefined;
    },
    key: (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onTap();
      }
    },
  };
};

export const isAvailable = (s?: HassEntity): s is HassEntity =>
  !!s && s.state !== "unavailable" && s.state !== "unknown";

export const num = (hass: HomeAssistant, id?: string): number | undefined => {
  if (!id) return undefined;
  const s = hass.states[id];
  if (!isAvailable(s)) return undefined;
  const v = Number(s.state);
  return Number.isFinite(v) ? v : undefined;
};

export const fmt = (v: number | undefined, digits = 0, unit = ""): string =>
  v === undefined
    ? "—"
    : `${v.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits })}${unit ? " " + unit : ""}`;

/** Opens the standard more-info dialog for an entity. */
export const moreInfo = (el: HTMLElement, entityId?: string) => {
  if (!entityId) return;
  el.dispatchEvent(
    new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }),
  );
};

/** Runs whatever kind of entity is given: scene, script, button, switch... */
export const activate = (hass: HomeAssistant, entityId: string) => {
  const domain = entityId.split(".")[0];
  const service: Record<string, [string, string]> = {
    scene: ["scene", "turn_on"],
    script: ["script", "turn_on"],
    button: ["button", "press"],
    input_button: ["input_button", "press"],
    switch: ["switch", "turn_on"],
    light: ["light", "turn_on"],
    automation: ["automation", "trigger"],
  };
  const [d, s] = service[domain] ?? ["homeassistant", "turn_on"];
  return hass.callService(d, s, { entity_id: entityId });
};

export const registerCard = (type: string, name: string, description: string) => {
  const w = window as any;
  w.customCards = w.customCards || [];
  if (!w.customCards.some((c: any) => c.type === type)) {
    w.customCards.push({ type, name, description, preview: true });
  }
};
