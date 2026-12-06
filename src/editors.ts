import { LitElement, html } from "lit";
import { property, state } from "lit/decorators.js";
import { HomeAssistant } from "./ha";

/**
 * Visual editors for the dashboard UI, built on Home Assistant's own <ha-form>,
 * so every option can be changed without touching YAML.
 */

type Schema = Record<string, any>[];
type Config = Record<string, any>;

const LABELS: Record<string, string> = {
  entity: "Entity",
  name: "Name",
  icon: "Icon",
  color: "Colour when on",
  layout: "Layout",
  secondary: "Second line",
  attribute: "Attribute to show",
  slider: "Brightness / speed slider",
  controls: "Show controls",
  confirmation: "Ask before running (question)",
  confirm_label: "Confirm button text",
  tap_action: "Tap action",
  hold_action: "Hold action",
  alignment: "Alignment",
  chips: "Chips",
  content: "Text instead of the state",
  show_name: "Show the name",
  title: "Title",
  solar: "Solar",
  grid: "Grid",
  battery: "Battery",
  home: "House",
  to: "Solar goes to",
  invert: "Invert the sign",
  import: "Import sensor (instead of a signed one)",
  export: "Export sensor (instead of a signed one)",
  charge: "Charge sensor (instead of a signed one)",
  discharge: "Discharge sensor (instead of a signed one)",
  soc: "State of charge",
  consumers: "Consumers",
  max_consumers: "Max consumers shown",
  min_consumer_power: "Hide consumers under (W)",
  show_self_sufficiency: "Self-sufficiency badge",
  threshold: "Idle below (W)",
  shutters: "Shutters",
  open: "Open with",
  close: "Close with",
  state: "Position sensor (optional)",
  door: "Draw as a door",
  all_open: "Open all",
  all_close: "Close all",
  all_partial: "Partial",
  unit: "Unit",
  entities: "Tanks and wells",
  min: "Minimum level",
  max: "Maximum level",
  warning_above: "Warning at or above",
  alert_above: "Alert at or above",
  alert_below: "Alert at or below",
  source: "Heat source",
  buffer: "Buffer tank",
  temperature: "Temperature",
  outdoor: "Outdoor temperature",
  top: "Top temperature",
  bottom: "Bottom temperature",
  supply: "Supply temperature",
  circuits: "Circuits",
  flow: "Flow (l/min)",
  return_temperature: "Return temperature",
  power: "Power",
  max_flow: "Full-speed flow (l/min)",
  interactions: "Interactions",
  appearance: "Appearance",
  limits: "Display",
};

const HELPERS: Record<string, string> = {
  confirmation: "Leave empty to run at once.",
  slider: "Lights and fans only.",
  to: "\"Grid\" when the solar plant has its own connection and never feeds the house.",
  home: "Set this when the main meter measures the house: the grid is then worked out from it.",
  state: "Without it, the position comes from the last command sent.",
};

const entity = (domain?: string | string[]) => ({ entity: domain ? { domain } : {} });
const text = { text: {} };
const icon = { icon: {} };
const bool = { boolean: {} };
const num = (unit?: string, step: number | "any" = "any") => ({ number: { mode: "box", step, ...(unit ? { unit_of_measurement: unit } : {}) } });
const select = (options: [string, string][], custom = false) => ({
  select: { mode: "dropdown", custom_value: custom, options: options.map(([value, label]) => ({ value, label })) },
});
const field = (name: string, selector: object, extra: object = {}) => ({ name, selector, ...extra });
const list = (name: string, fields: Record<string, object>, label = "name", description = "entity") =>
  field(name, {
    object: {
      multiple: true,
      label_field: label,
      description_field: description,
      fields: Object.fromEntries(
        Object.entries(fields).map(([k, selector]) => [k, { label: LABELS[k] ?? k, selector, required: k === label && k === "name" }]),
      ),
    },
  });

const COLORS = ["red", "pink", "purple", "deep-purple", "indigo", "blue", "light-blue", "cyan", "teal", "green", "light-green", "lime", "yellow", "amber", "orange", "deep-orange", "brown", "grey"];
const colorSelect = select(
  COLORS.map((c) => [c, c.replace("-", " ").replace(/^./, (m) => m.toUpperCase())]),
  true,
);

/** Removes empty values (and objects left empty) so the YAML stays tidy. */
const clean = (v: any): any => {
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === "object") {
    const out: Config = {};
    for (const [k, x] of Object.entries(v)) {
      const c = clean(x);
      if (c === undefined || c === "" || (c && typeof c === "object" && !Array.isArray(c) && !Object.keys(c).length)) continue;
      out[k] = c;
    }
    return out;
  }
  return v;
};

class HomeCardEditor extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @state() protected config?: Config;
  protected schema: Schema = [];
  /** Options that are on unless set: shown as on, and left out of the YAML while on. */
  protected defaults: Config = {};

  /** Turns the stored config into the shape the form edits. */
  protected toForm(c: Config): Config {
    return c;
  }

  setConfig(config: Config) {
    this.config = this.toForm(structuredClone(config));
  }

  private label = (s: { name: string; title?: string }) => s.title ?? LABELS[s.name] ?? s.name;
  private helper = (s: { name: string }) => HELPERS[s.name];

  private changed(e: CustomEvent) {
    e.stopPropagation();
    const config = clean(e.detail.value);
    for (const [k, v] of Object.entries(this.defaults)) if (config[k] === v) delete config[k];
    this.config = config;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }

  render() {
    if (!this.config || !this.hass) return html``;
    return html`<ha-form
      .hass=${this.hass}
      .data=${{ ...this.defaults, ...this.config }}
      .schema=${this.schema}
      .computeLabel=${this.label}
      .computeHelper=${this.helper}
      @value-changed=${this.changed}
    ></ha-form>`;
  }
}

/** `confirmation: true` means "ask '<name>?'": show that question so it can be edited. */
const question = (hass: HomeAssistant | undefined, c: Config) => {
  if (c.confirmation !== true) return c;
  const name = c.name ?? (c.entity ? hass?.states[c.entity]?.attributes.friendly_name : undefined) ?? "Are you sure";
  return { ...c, confirmation: `${name}?` };
};

const interactions = (withConfirm = true) => ({
  type: "expandable",
  name: "",
  title: LABELS.interactions,
  flatten: true,
  schema: [
    field("tap_action", { ui_action: {} }),
    field("hold_action", { ui_action: {} }),
    ...(withConfirm
      ? [{ type: "grid", name: "", schema: [field("confirmation", text), field("confirm_label", text)] }]
      : []),
  ],
});

class ButtonEditor extends HomeCardEditor {
  protected defaults = { controls: true };
  protected schema = [
    field("entity", entity()),
    { type: "grid", name: "", schema: [field("name", text), field("icon", icon, { context: { icon_entity: "entity" } })] },
    {
      type: "expandable",
      name: "",
      title: LABELS.appearance,
      flatten: true,
      schema: [
        {
          type: "grid",
          name: "",
          schema: [
            field("layout", select([["horizontal", "Horizontal"], ["vertical", "Vertical (square)"]])),
            field("color", colorSelect),
            field("secondary", select([["state", "State"], ["last-changed", "Last changed"], ["none", "Nothing"]], true)),
            field("attribute", { attribute: {} }, { context: { filter_entity: "entity" } }),
            field("slider", select([["always", "Always"], ["when_on", "Only when on"], ["never", "Never"]])),
            field("controls", bool),
          ],
        },
      ],
    },
    interactions(),
  ];
  protected toForm(c: Config) {
    return question(this.hass, c);
  }
}

class ChipsEditor extends HomeCardEditor {
  protected schema = [
    field("alignment", select([["start", "Start"], ["center", "Centre"], ["end", "End"], ["justify", "Spread out"]])),
    list("chips", {
      entity: entity(),
      name: text,
      icon,
      content: text,
      show_name: bool,
      color: colorSelect,
      tap_action: { ui_action: {} },
      hold_action: { ui_action: {} },
      confirmation: text,
      confirm_label: text,
    }, "entity", "content"),
  ];
  protected toForm(c: Config) {
    return { ...c, chips: (c.chips ?? []).map((x: Config) => question(this.hass, x)) };
  }
}

const node = (name: string, extra: Schema, expanded = false) => ({
  type: "expandable",
  name,
  title: LABELS[name],
  expanded,
  schema: [...extra, { type: "grid", name: "", schema: [field("name", text), field("icon", icon)] }],
});

class PowerFlowEditor extends HomeCardEditor {
  protected defaults = { show_self_sufficiency: true };
  protected schema = [
    field("title", text),
    node("solar", [field("entity", entity("sensor")), field("to", select([["auto", "House first, rest to grid"], ["grid", "Grid only"]]))], true),
    node("grid", [field("entity", entity("sensor")), field("invert", bool), { type: "grid", name: "", schema: [field("import", entity("sensor")), field("export", entity("sensor"))] }], true),
    node("home", [field("entity", entity("sensor"))]),
    node("battery", [
      field("entity", entity("sensor")),
      field("invert", bool),
      { type: "grid", name: "", schema: [field("charge", entity("sensor")), field("discharge", entity("sensor"))] },
      field("soc", entity("sensor")),
    ]),
    list("consumers", { entity: entity("sensor"), name: text, icon }),
    {
      type: "expandable",
      name: "",
      title: LABELS.limits,
      flatten: true,
      schema: [
        {
          type: "grid",
          name: "",
          schema: [
            field("max_consumers", num(undefined, 1)),
            field("min_consumer_power", num("W")),
            field("threshold", num("W")),
            field("show_self_sufficiency", bool),
          ],
        },
      ],
    },
  ];
  protected toForm(c: Config) {
    const out = { ...c };
    for (const k of ["solar", "grid", "home", "battery"]) if (typeof out[k] === "string") out[k] = { entity: out[k] };
    return out;
  }
}

class ShutterEditor extends HomeCardEditor {
  protected schema = [
    field("title", text),
    {
      type: "grid",
      name: "",
      schema: [field("all_open", entity()), field("all_close", entity()), field("all_partial", entity())],
    },
    list("shutters", { name: text, open: entity(), close: entity(), state: entity(), door: bool }, "name", "open"),
  ];
}

class WaterLevelEditor extends HomeCardEditor {
  protected schema = [
    { type: "grid", name: "", schema: [field("title", text), field("unit", text)] },
    list("entities", {
      entity: entity("sensor"),
      name: text,
      icon,
      min: num(),
      max: num(),
      warning_above: num(),
      alert_above: num(),
      alert_below: num(),
    }),
  ];
}

class HydraulicEditor extends HomeCardEditor {
  protected schema = [
    field("title", text),
    {
      type: "expandable",
      name: "source",
      title: LABELS.source,
      schema: [
        { type: "grid", name: "", schema: [field("name", text), field("icon", icon)] },
        { type: "grid", name: "", schema: [field("temperature", entity("sensor")), field("outdoor", entity("sensor"))] },
      ],
    },
    {
      type: "expandable",
      name: "buffer",
      title: LABELS.buffer,
      schema: [field("name", text), { type: "grid", name: "", schema: [field("top", entity("sensor")), field("bottom", entity("sensor"))] }],
    },
    { type: "grid", name: "", schema: [field("supply", entity("sensor")), field("max_flow", num("l/min"))] },
    list("circuits", { name: text, icon, flow: entity("sensor"), return_temperature: entity("sensor"), power: entity("sensor") }, "name", "flow"),
  ];
}

const define = (tag: string, cls: CustomElementConstructor) => {
  if (!customElements.get(tag)) customElements.define(tag, cls);
};
define("home-button-card-editor", ButtonEditor);
define("home-chips-card-editor", ChipsEditor);
define("home-power-flow-card-editor", PowerFlowEditor);
define("home-shutter-card-editor", ShutterEditor);
define("home-water-level-card-editor", WaterLevelEditor);
define("home-hydraulic-card-editor", HydraulicEditor);

/** For the cards: `static getConfigElement = editor("home-button-card")`. */
export const editor = (card: string) => () => document.createElement(`${card}-editor`);
