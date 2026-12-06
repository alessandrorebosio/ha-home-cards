import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  HassEntity,
  HomeAssistant,
  TapAction,
  confirmAction,
  confirmText,
  defaultTap,
  domainOf,
  isActive,
  isAvailable,
  moreInfo,
  pressHandlers,
  registerCard,
  runTap,
  stateText,
} from "./ha";
import { editor } from "./editors";

/**
 * One tile for any entity, Material 3 style: a round icon that lights up with
 * the entity, name and state, and the controls that make sense for its domain
 * (brightness, temperature, cover buttons, volume...). Replaces the Mushroom
 * entity/light/climate/cover/fan/media/template cards.
 */
export interface ButtonCardConfig {
  type: string;
  entity?: string;
  name?: string;
  icon?: string;
  /** Colour when active: a CSS colour or a theme name (amber, blue, red...). */
  color?: string;
  /** "horizontal" (default) or "vertical" for a compact square tile. */
  layout?: "horizontal" | "vertical";
  /** What the second line shows. Default "state". */
  secondary?: "state" | "last-changed" | "none" | string;
  /** Attribute to show instead of the state, e.g. current_temperature. */
  attribute?: string;
  tap_action?: TapAction;
  hold_action?: TapAction;
  /** Ask before running the tap action: true or the question to show. */
  confirmation?: boolean | string;
  /** Label of the confirm button. Default "Confirm". */
  confirm_label?: string;
  /**
   * Brightness / speed slider for lights and fans: "always" (default, the tile
   * keeps its shape on and off), "when_on", or "never" (on/off only).
   */
  slider?: "always" | "when_on" | "never";
  /** Domain controls (slider, buttons). Default true. */
  controls?: boolean;
}

const NAMED: Record<string, string> = {
  red: "#e53935",
  pink: "#d81b60",
  purple: "#8e24aa",
  "deep-purple": "#5e35b1",
  indigo: "#3949ab",
  blue: "#1e88e5",
  "light-blue": "#039be5",
  cyan: "#00acc1",
  teal: "#00897b",
  green: "#43a047",
  "light-green": "#7cb342",
  lime: "#c0ca33",
  yellow: "#fdd835",
  amber: "#ffb300",
  orange: "#fb8c00",
  "deep-orange": "#f4511e",
  brown: "#6d4c41",
  grey: "#757575",
};

const ICONS: Record<string, [string, string]> = {
  light: ["mdi:lightbulb", "mdi:lightbulb-outline"],
  switch: ["mdi:toggle-switch-variant", "mdi:toggle-switch-variant-off"],
  input_boolean: ["mdi:toggle-switch-variant", "mdi:toggle-switch-variant-off"],
  fan: ["mdi:fan", "mdi:fan-off"],
  cover: ["mdi:window-shutter-open", "mdi:window-shutter"],
  lock: ["mdi:lock-open-variant", "mdi:lock"],
  climate: ["mdi:thermostat", "mdi:thermostat"],
  media_player: ["mdi:cast-connected", "mdi:cast"],
  scene: ["mdi:palette", "mdi:palette"],
  script: ["mdi:script-text-play", "mdi:script-text"],
  button: ["mdi:gesture-tap-button", "mdi:gesture-tap-button"],
  input_button: ["mdi:gesture-tap-button", "mdi:gesture-tap-button"],
  automation: ["mdi:robot", "mdi:robot-off"],
  vacuum: ["mdi:robot-vacuum", "mdi:robot-vacuum"],
  binary_sensor: ["mdi:checkbox-marked-circle", "mdi:checkbox-blank-circle-outline"],
  sensor: ["mdi:eye", "mdi:eye"],
  number: ["mdi:ray-vertex", "mdi:ray-vertex"],
  select: ["mdi:format-list-bulleted", "mdi:format-list-bulleted"],
  input_select: ["mdi:format-list-bulleted", "mdi:format-list-bulleted"],
  water_heater: ["mdi:water-boiler", "mdi:water-boiler-off"],
  weather: ["mdi:weather-partly-cloudy", "mdi:weather-partly-cloudy"],
  person: ["mdi:account", "mdi:account-outline"],
  input_number: ["mdi:ray-vertex", "mdi:ray-vertex"],
};

const DEVICE_CLASS_ICON: Record<string, string> = {
  temperature: "mdi:thermometer",
  humidity: "mdi:water-percent",
  power: "mdi:flash",
  energy: "mdi:lightning-bolt",
  battery: "mdi:battery",
  illuminance: "mdi:brightness-5",
  pressure: "mdi:gauge",
  atmospheric_pressure: "mdi:gauge",
  distance: "mdi:ruler",
  water: "mdi:water",
  volume_flow_rate: "mdi:waves-arrow-right",
  carbon_dioxide: "mdi:molecule-co2",
  pm25: "mdi:blur",
  voltage: "mdi:sine-wave",
  current: "mdi:current-ac",
  monetary: "mdi:cash",
  duration: "mdi:timer-outline",
  timestamp: "mdi:clock-outline",
};

const DEVICE_CLASS_COLOR: Record<string, string> = {
  temperature: "deep-orange",
  humidity: "light-blue",
  power: "amber",
  energy: "amber",
  battery: "green",
  illuminance: "yellow",
  water: "blue",
  volume_flow_rate: "cyan",
  carbon_dioxide: "teal",
  pressure: "indigo",
  atmospheric_pressure: "indigo",
};

const DOMAIN_COLOR: Record<string, string> = {
  light: "amber",
  switch: "blue",
  input_boolean: "blue",
  fan: "cyan",
  cover: "purple",
  lock: "red",
  media_player: "indigo",
  vacuum: "teal",
  automation: "blue",
  binary_sensor: "orange",
  water_heater: "deep-orange",
};

const HVAC_COLOR: Record<string, string> = {
  heat: "deep-orange",
  cool: "blue",
  heat_cool: "amber",
  auto: "green",
  dry: "orange",
  fan_only: "cyan",
};

const SUPPORT = { COVER_STOP: 8, MEDIA_PREV: 16, MEDIA_NEXT: 32, MEDIA_VOLUME: 4 };

const relTime = (iso: string, lang?: string) => {
  const s = (Date.parse(iso) - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  const a = Math.abs(s);
  if (a < 60) return rtf.format(Math.round(s), "second");
  if (a < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (a < 86400) return rtf.format(Math.round(s / 3600), "hour");
  return rtf.format(Math.round(s / 86400), "day");
};

@customElement("home-button-card")
export class ButtonCard extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @state() private config?: ButtonCardConfig;
  /** Slider value while dragging, so the UI does not jump back on state updates. */
  @state() private dragging?: number;

  setConfig(config: ButtonCardConfig) {
    if (!config || (!config.entity && !config.tap_action)) throw new Error("Set 'entity' or 'tap_action'");
    this.config = config;
  }

  getCardSize() {
    return this.hasControls() ? 2 : 1;
  }

  getGridOptions() {
    const vertical = this.config?.layout === "vertical";
    // Climate and media need the full width for their buttons.
    const d = this.config?.entity ? domainOf(this.config.entity) : "";
    // Thermostat and media controls take the whole row; a slider tile shares it.
    const wide = this.hasControls() && ["climate", "media_player"].includes(d);
    return { columns: vertical ? 3 : wide ? 12 : 6, rows: vertical ? 2 : this.hasControls() ? 2 : 1, min_columns: 3 };
  }

  static getConfigElement() {
    return editor("home-button-card")();
  }

  static getStubConfig(hass: HomeAssistant) {
    const entity = Object.keys(hass.states).find((e) => e.startsWith("light.")) ?? "sun.sun";
    return { entity };
  }

  private get stateObj(): HassEntity | undefined {
    return this.config?.entity ? this.hass?.states[this.config.entity] : undefined;
  }

  private hasControls() {
    const s = this.stateObj;
    if (!s || this.config?.controls === false || this.config?.layout === "vertical") return false;
    const d = domainOf(s.entity_id);
    const slider = this.config?.slider ?? "always";
    if ((d === "light" || d === "fan") && (slider === "never" || (slider === "when_on" && s.state !== "on"))) return false;
    // By default dimmable lights always show the slider, so the tile looks the same on and off.
    if (d === "light") return isAvailable(s) && this.dimmable(s);
    if (d === "fan") return isAvailable(s) && s.attributes.percentage !== undefined;
    if (d === "media_player") return s.state !== "off" && isAvailable(s);
    return ["climate", "cover", "number", "input_number"].includes(d) && isAvailable(s);
  }

  private dimmable(s: HassEntity) {
    const modes: string[] = s.attributes.supported_color_modes ?? [];
    return modes.some((m) => m !== "onoff");
  }

  private color(s?: HassEntity): string {
    const c = this.config!;
    let name = c.color;
    if (!name && s) {
      const d = domainOf(s.entity_id);
      if (d === "light" && s.state === "on" && Array.isArray(s.attributes.rgb_color)) {
        const [r, g, b] = s.attributes.rgb_color;
        // Very light colours (warm white) read better as amber.
        if (r + g + b < 690) return `rgb(${r},${g},${b})`;
      }
      if (d === "climate") name = HVAC_COLOR[s.attributes.hvac_action === "heating" ? "heat" : s.attributes.hvac_action === "cooling" ? "cool" : s.state];
      else if (d === "lock") name = s.state === "locked" ? "green" : "red";
      else if (d === "sensor") name = DEVICE_CLASS_COLOR[s.attributes.device_class];
      else name = DOMAIN_COLOR[d];
    }
    if (!name) return "var(--primary-color)";
    return NAMED[name] ?? name;
  }

  private active(s?: HassEntity) {
    if (!s) return true; // action-only tile
    const d = domainOf(s.entity_id);
    if (d === "lock") return true; // locked green, unlocked red
    if (["scene", "script", "button", "input_button"].includes(d)) return true;
    if (d === "climate" || d === "water_heater") return s.state !== "off";
    if (d === "select" || d === "input_select") return isAvailable(s);
    if (d === "media_player") return s.state !== "off" && s.state !== "standby" && isAvailable(s);
    if (d === "sensor" || d === "number" || d === "input_number") return isAvailable(s);
    return isActive(s);
  }

  private icon(s?: HassEntity) {
    const c = this.config!;
    if (c.icon) return c.icon;
    if (s?.attributes.icon) return s.attributes.icon;
    const d = s ? domainOf(s.entity_id) : "";
    const dc = s?.attributes.device_class;
    if (d === "sensor" && dc && DEVICE_CLASS_ICON[dc]) return DEVICE_CLASS_ICON[dc];
    const pair = ICONS[d];
    if (!pair) return "mdi:gesture-tap";
    return this.active(s) && d !== "lock" ? pair[0] : d === "lock" && s?.state !== "locked" ? pair[0] : pair[1];
  }

  private secondary(s?: HassEntity) {
    const c = this.config!;
    const h = this.hass!;
    if (!s || c.secondary === "none") return c.secondary && !["state", "last-changed", "none"].includes(c.secondary) ? c.secondary : "";
    if (c.secondary && !["state", "last-changed"].includes(c.secondary)) return c.secondary;
    if (c.secondary === "last-changed") return relTime(s.last_changed, h.locale?.language);
    if (c.attribute) {
      const v = s.attributes[c.attribute];
      return h.formatEntityAttributeValue ? h.formatEntityAttributeValue(s, c.attribute) : String(v ?? "—");
    }
    const d = domainOf(s.entity_id);
    // Scenes and buttons report a timestamp as state: nothing useful to show.
    if (["scene", "button", "input_button"].includes(d)) return "";
    if (d === "script") return s.state === "on" ? stateText(h, s) : "";
    const base = stateText(h, s);
    if (d === "light" && s.state === "on" && s.attributes.brightness !== undefined)
      return `${Math.round((s.attributes.brightness / 255) * 100)}%`;
    if (d === "climate") {
      // "Heating · 19.0°": what it is doing and the room temperature now; the mode is on the chip.
      const a = s.attributes;
      const action = a.hvac_action
        ? h.formatEntityAttributeValue
          ? h.formatEntityAttributeValue(s, "hvac_action")
          : String(a.hvac_action).replace(/_/g, " ")
        : base;
      const cur = a.current_temperature;
      return cur !== undefined && cur !== null ? `${action} · ${Number(cur).toFixed(1)}°` : action;
    }
    if (d === "cover" && s.attributes.current_position !== undefined && s.state === "open")
      return `${base} · ${s.attributes.current_position}%`;
    if (d === "media_player" && s.attributes.media_title) return s.attributes.media_title;
    return base;
  }

  private tap = async () => {
    const c = this.config!;
    const action = c.tap_action ?? (c.entity ? defaultTap(c.entity) : "none");
    const question = action !== "more-info" ? confirmText(c.confirmation, this.displayName()) : undefined;
    if (question && !(await confirmAction(question, c.confirm_label))) return;
    void runTap(this, this.hass!, c.entity, action);
  };

  private displayName() {
    const c = this.config!;
    return c.name ?? this.stateObj?.attributes.friendly_name ?? c.entity ?? "";
  }

  private hold = () => {
    const c = this.config!;
    void runTap(this, this.hass!, c.entity, c.hold_action ?? "more-info");
  };

  private press = pressHandlers(this.tap, this.hold);

  private call(domain: string, service: string, data: Record<string, unknown> = {}) {
    return this.hass!.callService(domain, service, { entity_id: this.config!.entity, ...data });
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const c = this.config;
    const s = this.stateObj;
    if (c.entity && !s) {
      return html`<ha-card class="warn"><div class="row"><span class="shape"><ha-icon icon="mdi:alert"></ha-icon></span>
        <div class="text"><span class="primary">${c.entity}</span><span class="secondary">Entity not found</span></div></div></ha-card>`;
    }
    const on = this.active(s);
    const unavailable = s?.state === "unavailable";
    const name = c.name ?? s?.attributes.friendly_name ?? c.entity ?? "";
    const vertical = c.layout === "vertical";

    return html`
      <ha-card
        class="${on ? "on" : ""} ${unavailable ? "unavailable" : ""} ${vertical ? "vertical" : ""}"
        style="--tile-color:${this.color(s)}"
      >
        <div
          class="row"
          role="button"
          tabindex="0"
          aria-label=${name}
          @pointerdown=${this.press.down}
          @pointerup=${this.press.up}
          @pointerleave=${this.press.cancel}
          @pointercancel=${this.press.cancel}
          @keydown=${this.press.key}
          @contextmenu=${(e: Event) => e.preventDefault()}
        >
          <span class="shape"><ha-icon .icon=${this.icon(s)}></ha-icon></span>
          <div class="text">
            <span class="primary">${name}</span>
            ${this.secondary(s) ? html`<span class="secondary">${this.secondary(s)}</span>` : nothing}
          </div>
          ${!vertical && s && c.controls !== false ? this.inlineControl(s) : nothing}
        </div>
        ${this.hasControls() ? html`<div class="controls">${this.controls(s!)}</div>` : nothing}
      </ha-card>
    `;
  }

  /** Small control on the right of the row (cover arrows, climate +/-, media play). */
  private inlineControl(s: HassEntity) {
    const d = domainOf(s.entity_id);
    if (["switch", "input_boolean", "light", "fan"].includes(d) && isAvailable(s) && this.config!.tap_action === undefined)
      return nothing; // the whole tile already toggles
    if (d === "lock" && isAvailable(s))
      return html`<button class="icon-btn" @pointerdown=${(e: Event) => e.stopPropagation()} @pointerup=${(e: Event) => e.stopPropagation()} @keydown=${(e: Event) => e.stopPropagation()} @click=${() => this.call("lock", s.state === "locked" ? "unlock" : "lock")}
        aria-label=${s.state === "locked" ? "Unlock" : "Lock"}>
        <ha-icon .icon=${s.state === "locked" ? "mdi:lock-open-variant-outline" : "mdi:lock-outline"}></ha-icon></button>`;
    return nothing;
  }

  private controls(s: HassEntity) {
    const d = domainOf(s.entity_id);
    if (d === "light") {
      const pct = s.state === "on" ? Math.max(1, Math.round(((s.attributes.brightness ?? 255) / 255) * 100)) : 0;
      // Dragging an off light turns it on at that brightness; dragging to 0 turns it off.
      return this.slider(pct, 0, 100, 1, (v) => (v <= 0 ? this.call("light", "turn_off") : this.call("light", "turn_on", { brightness_pct: v })), "%");
    }
    if (d === "fan") return this.slider(s.state === "on" ? s.attributes.percentage ?? 0 : 0, 0, 100, s.attributes.percentage_step ?? 1, (v) => this.call("fan", "set_percentage", { percentage: Math.round(v) }), "%");
    if (d === "number" || d === "input_number") {
      const a = s.attributes;
      return this.slider(Number(s.state), a.min ?? 0, a.max ?? 100, a.step ?? 1, (v) => this.call(d, "set_value", { value: v }), a.unit_of_measurement ?? "");
    }
    if (d === "cover") {
      const stop = ((s.attributes.supported_features ?? 0) & SUPPORT.COVER_STOP) !== 0;
      return html`<div class="buttons">
        <button class="pill" ?disabled=${s.state === "open" && s.attributes.current_position === 100} @click=${() => this.call("cover", "open_cover")} aria-label="Open"><ha-icon icon="mdi:arrow-up"></ha-icon></button>
        ${stop ? html`<button class="pill" @click=${() => this.call("cover", "stop_cover")} aria-label="Stop"><ha-icon icon="mdi:stop"></ha-icon></button>` : nothing}
        <button class="pill" ?disabled=${s.state === "closed"} @click=${() => this.call("cover", "close_cover")} aria-label="Close"><ha-icon icon="mdi:arrow-down"></ha-icon></button>
      </div>`;
    }
    if (d === "climate") {
      const a = s.attributes;
      const step = a.target_temp_step ?? (a.temperature_unit === "°F" ? 1 : 0.5);
      const target = this.dragging ?? a.temperature;
      const set = (delta: number) => {
        const v = Math.min(a.max_temp ?? 35, Math.max(a.min_temp ?? 5, Number((target + delta).toFixed(1))));
        this.dragging = v;
        window.clearTimeout(this.debounce);
        // Wait for the last tap so a burst of taps is one service call.
        this.debounce = window.setTimeout(() => {
          void this.call("climate", "set_temperature", { temperature: v }).finally(() => (this.dragging = undefined));
        }, 700);
      };
      const h = this.hass!;
      const modeIcon: Record<string, string> = {
        off: "mdi:power",
        heat: "mdi:fire",
        cool: "mdi:snowflake",
        heat_cool: "mdi:sun-snowflake-variant",
        auto: "mdi:thermostat-auto",
        dry: "mdi:water-percent",
        fan_only: "mdi:fan",
      };
      const decimals = step < 1 ? 1 : 0;
      return html`<div class="climate">
        <button class="mode-chip" @click=${() => moreInfo(this, s.entity_id)} aria-label="Mode">
          <ha-icon .icon=${modeIcon[s.state] ?? "mdi:thermostat"}></ha-icon>
          <span>${h.formatEntityState ? h.formatEntityState(s) : s.state.replace(/_/g, " ")}</span>
        </button>
        ${target !== undefined && target !== null
          ? html`<div class="stepper">
              <button class="round" @click=${() => set(-step)} ?disabled=${target <= (a.min_temp ?? -Infinity)} aria-label="Lower">
                <ha-icon icon="mdi:minus"></ha-icon>
              </button>
              <span class="target ${this.dragging !== undefined ? "pending" : ""}">${Number(target).toFixed(decimals)}<small>°</small></span>
              <button class="round" @click=${() => set(step)} ?disabled=${target >= (a.max_temp ?? Infinity)} aria-label="Raise">
                <ha-icon icon="mdi:plus"></ha-icon>
              </button>
            </div>`
          : nothing}
      </div>`;
    }
    if (d === "media_player") {
      const f = s.attributes.supported_features ?? 0;
      const vol = s.attributes.volume_level;
      return html`<div class="buttons">
        ${f & SUPPORT.MEDIA_PREV ? html`<button class="pill" @click=${() => this.call("media_player", "media_previous_track")} aria-label="Previous"><ha-icon icon="mdi:skip-previous"></ha-icon></button>` : nothing}
        <button class="pill" @click=${() => this.call("media_player", "media_play_pause")} aria-label="Play/pause">
          <ha-icon .icon=${s.state === "playing" ? "mdi:pause" : "mdi:play"}></ha-icon></button>
        ${f & SUPPORT.MEDIA_NEXT ? html`<button class="pill" @click=${() => this.call("media_player", "media_next_track")} aria-label="Next"><ha-icon icon="mdi:skip-next"></ha-icon></button>` : nothing}
        ${vol !== undefined && f & SUPPORT.MEDIA_VOLUME
          ? this.slider(Math.round(vol * 100), 0, 100, 1, (v) => this.call("media_player", "volume_set", { volume_level: v / 100 }), "%")
          : nothing}
      </div>`;
    }
    return nothing;
  }

  private debounce?: number;

  /** Thick Material slider that fills with the tile colour. */
  private slider(value: number, min: number, max: number, step: number, commit: (v: number) => unknown, unit: string) {
    const v = this.dragging ?? value;
    const pct = ((v - min) / (max - min || 1)) * 100;
    return html`<label class="slider" style="--pct:${pct}%">
      <input
        type="range"
        .min=${String(min)}
        .max=${String(max)}
        .step=${String(step)}
        .value=${String(v)}
        aria-label="Value"
        @input=${(e: Event) => (this.dragging = Number((e.target as HTMLInputElement).value))}
        @change=${(e: Event) => {
          const n = Number((e.target as HTMLInputElement).value);
          void Promise.resolve(commit(n)).finally(() => (this.dragging = undefined));
        }}
      />
      <span class="slider-value">${Math.round(v * 10) / 10}${unit}</span>
    </label>`;
  }

  static styles = css`
    :host {
      --tile-radius: var(--ha-card-border-radius, 12px);
      /* Neutral button surfaces with good contrast in light and dark themes. */
      --hc-surface: color-mix(in srgb, var(--primary-text-color) 8%, transparent);
      --hc-surface-hover: color-mix(in srgb, var(--primary-text-color) 14%, transparent);
    }
    ha-card {
      height: 100%;
      box-sizing: border-box;
      padding: 10px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 10px;
      transition: background 0.2s;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 40px;
      cursor: pointer;
      border-radius: 10px;
      outline: none;
      user-select: none;
      -webkit-tap-highlight-color: transparent;
      touch-action: manipulation;
    }
    .row:focus-visible {
      box-shadow: 0 0 0 2px var(--tile-color);
    }
    .shape {
      flex: none;
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: color-mix(in srgb, var(--secondary-text-color) 12%, transparent);
      transition: background 0.2s, transform 0.15s;
    }
    .row:active .shape {
      transform: scale(0.94);
    }
    .shape ha-icon {
      --mdc-icon-size: 22px;
      color: var(--secondary-text-color);
      transition: color 0.2s;
    }
    .on .shape {
      background: color-mix(in srgb, var(--tile-color) 20%, transparent);
    }
    .on .shape ha-icon {
      color: var(--tile-color);
    }
    .unavailable .shape ha-icon {
      color: var(--disabled-text-color, #bdbdbd);
    }
    .warn .shape ha-icon {
      color: var(--warning-color, #ffa000);
    }
    .text {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .primary {
      font-size: 0.92rem;
      font-weight: 500;
      line-height: 1.3;
      color: var(--primary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .secondary {
      font-size: 0.8rem;
      line-height: 1.3;
      color: var(--secondary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-variant-numeric: tabular-nums;
    }
    .vertical .row {
      flex-direction: column;
      gap: 8px;
      text-align: center;
    }
    .vertical .shape {
      width: 48px;
      height: 48px;
    }
    .vertical .shape ha-icon {
      --mdc-icon-size: 26px;
    }
    .vertical .text {
      align-items: center;
      width: 100%;
    }
    button {
      all: unset;
      box-sizing: border-box;
      cursor: pointer;
    }
    button:focus-visible {
      outline: 2px solid var(--tile-color);
      outline-offset: 2px;
    }
    button[disabled] {
      opacity: 0.4;
      cursor: default;
    }
    .icon-btn {
      display: grid;
      place-items: center;
      width: 36px;
      height: 36px;
      border-radius: 50%;
      color: var(--primary-text-color);
    }
    .icon-btn:hover {
      background: var(--secondary-background-color);
    }
    .controls {
      display: flex;
    }
    .buttons {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
    }
    .pill {
      flex: 1;
      display: grid;
      place-items: center;
      height: 40px;
      min-width: 40px;
      border-radius: 12px;
      background: var(--hc-surface);
      color: var(--primary-text-color);
      transition: background 0.15s;
    }
    .pill:not([disabled]):hover,
    .round:not([disabled]):hover {
      background: var(--hc-surface-hover);
    }
    .pill ha-icon {
      --mdc-icon-size: 20px;
    }
    .climate {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
    }
    .mode-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 36px;
      padding: 0 14px 0 10px;
      border-radius: 18px;
      background: color-mix(in srgb, var(--tile-color) 16%, transparent);
      color: var(--primary-text-color);
      font-size: 0.85rem;
      font-weight: 500;
      white-space: nowrap;
    }
    .mode-chip ha-icon {
      --mdc-icon-size: 18px;
      color: var(--tile-color);
    }
    .stepper {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .round {
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: var(--hc-surface);
      color: var(--primary-text-color);
      transition: background 0.15s;
    }
    .round ha-icon {
      --mdc-icon-size: 20px;
    }
    .target {
      min-width: 64px;
      text-align: center;
      font-size: 1.5rem;
      font-weight: 400;
      line-height: 1;
      color: var(--primary-text-color);
      font-variant-numeric: tabular-nums;
      transition: opacity 0.15s;
    }
    .target small {
      font-size: 0.9rem;
      vertical-align: top;
      margin-left: 1px;
      color: var(--secondary-text-color);
    }
    .target.pending {
      color: var(--tile-color);
    }
    .slider {
      position: relative;
      flex: 1;
      height: 40px;
      border-radius: 12px;
      overflow: hidden;
      background: var(--hc-surface);
    }
    .slider::before {
      content: "";
      position: absolute;
      inset: 0 auto 0 0;
      width: var(--pct);
      background: var(--tile-color);
      opacity: 0.85;
      pointer-events: none;
    }
    .slider input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      margin: 0;
      opacity: 0;
      cursor: pointer;
      touch-action: pan-y;
    }
    .slider:focus-within {
      box-shadow: 0 0 0 2px var(--tile-color);
    }
    .slider-value {
      position: absolute;
      right: 12px;
      top: 50%;
      transform: translateY(-50%);
      font-size: 0.8rem;
      font-weight: 500;
      color: var(--primary-text-color);
      pointer-events: none;
      font-variant-numeric: tabular-nums;
    }
    @media (prefers-reduced-motion: reduce) {
      * {
        transition: none !important;
      }
    }
  `;
}

registerCard("home-button-card", "Button", "Any entity as a Material tile, with brightness, climate, cover and media controls");

declare global {
  interface HTMLElementTagNameMap {
    "home-button-card": ButtonCard;
  }
}
