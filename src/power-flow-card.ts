import { LitElement, css, html, nothing, svg } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { HomeAssistant, fmt, moreInfo, num, registerCard } from "./ha";
import { editor } from "./editors";

/* ----------------------------------------------------------------------------
 * Configuration
 * ------------------------------------------------------------------------- */

interface NodeOpts {
  name?: string;
  icon?: string;
}

export interface SolarConfig extends NodeOpts {
  entity: string;
  /**
   * Where the solar energy goes. "auto" (default): house first, the rest to
   * the grid. "grid": the plant has its own connection and feeds the grid only;
   * the grid sensor (or `home`) then measures just what the house draws.
   */
  to?: "auto" | "grid";
}

export interface GridConfig extends NodeOpts {
  /** One signed sensor: positive = import, negative = export (unless `invert`). */
  entity?: string;
  invert?: boolean;
  /** Or two unsigned sensors. */
  import?: string;
  export?: string;
}

export interface BatteryConfig extends NodeOpts {
  /** Signed sensor: positive = discharging, negative = charging (unless `invert`). */
  entity?: string;
  invert?: boolean;
  /** Or two unsigned sensors. */
  charge?: string;
  discharge?: string;
  /** State of charge (%). */
  soc?: string;
}

export interface HomeConfig extends NodeOpts {
  entity?: string;
}

export interface PowerConsumer {
  entity: string;
  name?: string;
  icon?: string;
}

export interface PowerFlowCardConfig {
  type: string;
  title?: string;
  solar?: string | SolarConfig;
  grid?: string | GridConfig;
  battery?: string | BatteryConfig;
  /**
   * House consumption. Optional: when missing it is derived from the sources.
   * When set and `grid` is missing, the grid is derived from it instead
   * (useful when the main meter measures the house load).
   */
  home?: string | HomeConfig;
  consumers?: PowerConsumer[];
  max_consumers?: number;
  /** Hide consumers drawing less than this many watts. Default 0 (show all). */
  min_consumer_power?: number;
  /** Badge with the share of the house load covered by solar + battery. Default true. */
  show_self_sufficiency?: boolean;
  /** Flows below this many watts are drawn idle. Default 10. */
  threshold?: number;
}

const obj = <T extends object>(v: string | T | undefined, key = "entity"): T | undefined =>
  v === undefined ? undefined : typeof v === "string" ? ({ [key]: v } as T) : v;

/** Reads a power entity as watts, converting kW/MW. */
const watts = (hass: HomeAssistant, id?: string): number | undefined => {
  const v = num(hass, id);
  if (v === undefined || !id) return undefined;
  const unit = String(hass.states[id].attributes.unit_of_measurement ?? "W");
  return unit === "kW" ? v * 1000 : unit === "MW" ? v * 1e6 : v;
};

export const formatPower = (w?: number) =>
  w === undefined ? "—" : Math.abs(w) >= 1000 ? fmt(w / 1000, 1, "kW") : fmt(w, 0, "W");

/* ----------------------------------------------------------------------------
 * Energy balance: split the measured values into flows between nodes, the
 * same way the Home Assistant energy dashboard does (solar first to the house
 * and battery, the rest to the grid).
 * ------------------------------------------------------------------------- */

export interface Flows {
  solar: number;
  gridImport: number;
  gridExport: number;
  batteryCharge: number;
  batteryDischarge: number;
  home: number;
  solarToHome: number;
  solarToBattery: number;
  solarToGrid: number;
  gridToHome: number;
  gridToBattery: number;
  batteryToHome: number;
  batteryToGrid: number;
}

export const computeFlows = (i: {
  solar?: number;
  grid?: number;
  battery?: number;
  home?: number;
  /** "grid": all solar is exported, the house is fed by the grid (and battery). */
  solarTo?: "auto" | "grid";
}): Flows => {
  const solar = Math.max(0, i.solar ?? 0);
  if (i.solarTo === "grid") {
    const battery = i.battery ?? 0;
    const batteryDischarge = Math.max(0, battery);
    const batteryCharge = Math.max(0, -battery);
    // The meter (or the home sensor) measures the house side only.
    const houseGrid = i.grid ?? (i.home !== undefined ? i.home - battery : 0);
    const houseImport = Math.max(0, houseGrid);
    const gridToBattery = Math.min(houseImport, batteryCharge);
    const gridToHome = houseImport - gridToBattery;
    const batteryToGrid = Math.max(0, -houseGrid);
    const batteryToHome = Math.max(0, batteryDischarge - batteryToGrid);
    return {
      solar,
      gridImport: houseImport,
      gridExport: solar + batteryToGrid,
      batteryCharge,
      batteryDischarge,
      home: i.home !== undefined && i.grid !== undefined ? Math.max(0, i.home) : gridToHome + batteryToHome,
      solarToHome: 0,
      solarToBattery: 0,
      solarToGrid: solar,
      gridToHome,
      gridToBattery,
      batteryToHome,
      batteryToGrid,
    };
  }
  const battery = i.battery ?? 0;
  const batteryDischarge = Math.max(0, battery);
  const batteryCharge = Math.max(0, -battery);
  // Grid from the balance when it is not measured: home = solar + grid + battery.
  const grid = i.grid ?? (i.home !== undefined ? i.home - solar - battery : 0);
  const gridImport = Math.max(0, grid);
  const gridExport = Math.max(0, -grid);

  const solarToBattery = Math.min(batteryCharge, solar);
  const gridToBattery = Math.max(0, Math.min(gridImport, batteryCharge - solarToBattery));
  const solarLeft = solar - solarToBattery;
  const solarToGrid = Math.min(gridExport, solarLeft);
  const batteryToGrid = Math.max(0, Math.min(batteryDischarge, gridExport - solarToGrid));
  const solarToHome = Math.max(0, solarLeft - solarToGrid);
  const batteryToHome = Math.max(0, batteryDischarge - batteryToGrid);
  const gridToHome = Math.max(0, gridImport - gridToBattery);
  const home = i.home !== undefined && i.grid !== undefined ? Math.max(0, i.home) : solarToHome + batteryToHome + gridToHome;

  return {
    solar,
    gridImport,
    gridExport,
    batteryCharge,
    batteryDischarge,
    home,
    solarToHome,
    solarToBattery,
    solarToGrid,
    gridToHome,
    gridToBattery,
    batteryToHome,
    batteryToGrid,
  };
};

/* ----------------------------------------------------------------------------
 * Layout (power-flow-card-plus style): solar on top, grid left, home right,
 * battery below. Circles with a coloured outline, icon and value inside.
 * ------------------------------------------------------------------------- */

const W = 360;
const R = 38; // node radius
const P = {
  solar: { x: 180, y: 64 },
  grid: { x: 52, y: 186 },
  home: { x: 308, y: 186 },
  battery: { x: 180, y: 306 },
};
const G = 10; // gap between a line end and the circle
// Paths always go from source to destination; dots travel along them.
const PATH = {
  solarHome: `M ${P.solar.x + 10} ${P.solar.y + R + G} Q ${P.solar.x + 10} ${P.home.y - 10} ${P.home.x - R - G} ${P.home.y - 10}`,
  solarGrid: `M ${P.solar.x - 10} ${P.solar.y + R + G} Q ${P.solar.x - 10} ${P.grid.y - 10} ${P.grid.x + R + G} ${P.grid.y - 10}`,
  solarBattery: `M ${P.solar.x} ${P.solar.y + R + G} L ${P.battery.x} ${P.battery.y - R - G}`,
  gridHome: `M ${P.grid.x + R + G} ${P.grid.y} L ${P.home.x - R - G} ${P.home.y}`,
  gridBattery: `M ${P.grid.x + R + G} ${P.grid.y + 10} Q ${P.battery.x - 10} ${P.grid.y + 10} ${P.battery.x - 10} ${P.battery.y - R - G}`,
  batteryHome: `M ${P.battery.x + 10} ${P.battery.y - R - G} Q ${P.battery.x + 10} ${P.home.y + 10} ${P.home.x - R - G} ${P.home.y + 10}`,
  batteryGrid: `M ${P.battery.x - 10} ${P.battery.y - R - G} Q ${P.battery.x - 10} ${P.grid.y + 10} ${P.grid.x + R + G} ${P.grid.y + 10}`,
};

@customElement("home-power-flow-card")
export class PowerFlowCard extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @state() private config?: PowerFlowCardConfig;

  setConfig(config: PowerFlowCardConfig) {
    if (!config) throw new Error("Invalid configuration");
    if (!config.grid && !config.home) throw new Error("Set at least 'grid' or 'home'");
    this.config = config;
  }

  getCardSize() {
    return 7;
  }

  getGridOptions() {
    return { columns: 12, rows: "auto" };
  }

  static getConfigElement() {
    return editor("home-power-flow-card")();
  }

  static getStubConfig() {
    return { title: "Energy", grid: "sensor.grid_power", solar: "sensor.solar_power" };
  }

  private read() {
    const h = this.hass!;
    const c = this.config!;
    const solar = obj<SolarConfig>(c.solar);
    const grid = obj<GridConfig>(c.grid);
    const battery = obj<BatteryConfig>(c.battery);
    const home = obj<HomeConfig>(c.home);

    let g: number | undefined;
    if (grid?.entity) g = (watts(h, grid.entity) ?? 0) * (grid.invert ? -1 : 1);
    else if (grid?.import || grid?.export) g = (watts(h, grid.import) ?? 0) - (watts(h, grid.export) ?? 0);

    let b: number | undefined;
    if (battery?.entity) b = (watts(h, battery.entity) ?? 0) * (battery.invert ? -1 : 1);
    else if (battery?.charge || battery?.discharge) b = (watts(h, battery.discharge) ?? 0) - (watts(h, battery.charge) ?? 0);

    const flows = computeFlows({
      solar: solar ? watts(h, solar.entity) : undefined,
      grid: g,
      battery: b,
      home: home?.entity ? watts(h, home.entity) : undefined,
      solarTo: solar?.to,
    });
    return { solar, grid, battery, home, flows, soc: num(h, battery?.soc) };
  }

  /** A thin line, coloured while energy flows, with dots moving along it. */
  private flow(d: string, w: number, cls: string) {
    const t = this.config!.threshold ?? 10;
    const on = w > t;
    if (!on) return svg`<path class="track" d=${d} />`;
    const dur = Math.max(1, 4.5 - Math.log10(w) * 0.9);
    return svg`
      <path class="lit ${cls}" d=${d} />
      ${[0, 1].map(
        (k) => svg`<circle class="dot ${cls}" r="4">
          <animateMotion dur="${dur.toFixed(2)}s" begin="-${(k * dur) / 2}s" repeatCount="indefinite" calcMode="linear" path=${d} />
        </circle>`,
      )}`;
  }

  /** Outline of a node; the home outline is split by where its energy comes from. */
  private outline(key: keyof typeof P, cls: string, f?: Flows) {
    const { x, y } = P[key];
    const total = f ? f.solarToHome + f.batteryToHome + f.gridToHome : 0;
    if (!f || total <= 0) return svg`<circle class="ring ${cls}" cx=${x} cy=${y} r=${R} />`;
    const C = 2 * Math.PI * R;
    let offset = 0;
    return (
      [
        ["solar", f.solarToHome],
        ["battery-out", f.batteryToHome],
        ["grid-in", f.gridToHome],
      ] as [string, number][]
    ).map(([c, v]) => {
      const len = (v / total) * C;
      const seg = svg`<circle class="ring ${c}" cx=${x} cy=${y} r=${R}
        stroke-dasharray="${len} ${C - len}" stroke-dashoffset=${-offset}
        transform="rotate(-90 ${x} ${y})" />`;
      offset += len;
      return len > 0.5 ? seg : nothing;
    });
  }

  /** Clickable content of a node, laid over its outline. */
  private node(
    key: keyof typeof P,
    cls: string,
    icon: string,
    label: string,
    lines: unknown[],
    entity?: string,
    labelBelow = false,
  ) {
    const { x, y } = P[key];
    const H = this.height;
    return html`<button
      class="node ${cls} ${lines.length > 1 ? "dense" : ""}"
      style="left:${((x - R) / W) * 100}%;top:${((y - R) / H) * 100}%;width:${((2 * R) / W) * 100}%"
      @click=${() => moreInfo(this, entity)}
      aria-label=${label}
    >
      <span class="lbl ${labelBelow ? "below" : ""}">${label}</span>
      <ha-icon .icon=${icon}></ha-icon>
      ${lines.map((l) => html`<span class="val">${l}</span>`)}
    </button>`;
  }

  private get height() {
    // Room for the labels above the top row and below the battery.
    return this.config?.battery ? P.battery.y + R + 26 : P.home.y + R + 6;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const c = this.config;
    const h = this.hass;
    const { solar, battery, home, grid, flows: f, soc } = this.read();
    const H = this.height;
    const hasSolar = !!solar;
    const hasBattery = !!battery;
    const exporting = f.gridExport > f.gridImport;
    const t = c.threshold ?? 10;
    const gridCls = exporting ? "grid-out" : "grid-in";
    const batteryCls = f.batteryCharge > f.batteryDischarge ? "battery-in" : "battery-out";
    // With solar wired straight to the grid the house never uses it: no badge unless a battery helps.
    const selfShare =
      f.home > 0 && (solar?.to !== "grid" || hasBattery) ? ((f.solarToHome + f.batteryToHome) / f.home) * 100 : undefined;

    // Consumers list.
    const min = c.min_consumer_power ?? 0;
    const items = (c.consumers ?? [])
      .map((x) => ({ ...x, w: watts(h, x.entity) }))
      .filter((x) => x.w !== undefined && x.w >= min)
      .sort((a, b) => (b.w ?? 0) - (a.w ?? 0));
    const shown = items.slice(0, c.max_consumers ?? items.length);
    const tracked = (c.consumers ?? []).reduce((a, x) => a + Math.max(0, watts(h, x.entity) ?? 0), 0);
    const other = c.consumers?.length ? Math.max(0, f.home - tracked) : 0;
    const scale = Math.max(f.home, ...shown.map((x) => x.w ?? 0), 1);

    return html`
      <ha-card>
        ${c.title || (c.show_self_sufficiency !== false && selfShare !== undefined && (hasSolar || hasBattery))
          ? html`<div class="head">
              <h1 class="title">${c.title ?? ""}</h1>
              ${c.show_self_sufficiency !== false && selfShare !== undefined && (hasSolar || hasBattery)
                ? html`<div class="badge" title="Share of the house load covered by your own production">
                    <ha-icon icon="mdi:leaf"></ha-icon>${Math.round(selfShare)}% self
                  </div>`
                : nothing}
            </div>`
          : nothing}

        <div class="canvas" style="aspect-ratio:${W}/${H}">
          <svg viewBox="0 0 ${W} ${H}" aria-hidden="true">
            ${hasSolar ? this.flow(PATH.solarHome, f.solarToHome, "solar") : nothing}
            ${hasSolar ? this.flow(PATH.solarGrid, f.solarToGrid, "grid-out") : nothing}
            ${hasSolar && hasBattery ? this.flow(PATH.solarBattery, f.solarToBattery, "battery-in") : nothing}
            ${this.flow(PATH.gridHome, f.gridToHome, "grid-in")}
            ${hasBattery ? this.flow(PATH.gridBattery, f.gridToBattery, "battery-in") : nothing}
            ${hasBattery ? this.flow(PATH.batteryHome, f.batteryToHome, "battery-out") : nothing}
            ${hasBattery ? this.flow(PATH.batteryGrid, f.batteryToGrid, "grid-out") : nothing}
            ${hasSolar ? this.outline("solar", "solar") : nothing}
            ${this.outline("grid", gridCls)}
            ${hasBattery ? this.outline("battery", batteryCls) : nothing}
            ${this.outline("home", "home", f)}
          </svg>

          ${hasSolar
            ? this.node("solar", "solar", solar!.icon ?? "mdi:solar-power", solar!.name ?? "Solar", [formatPower(f.solar)], solar!.entity)
            : nothing}
          ${this.node(
            "grid",
            gridCls,
            grid?.icon ?? "mdi:transmission-tower",
            grid?.name ?? "Grid",
            [
              // Always both directions, like the energy dashboard: ← to the grid, → from the grid.
              html`<span class="grid-out c ${f.gridExport > t ? "" : "idle"}">← ${formatPower(f.gridExport)}</span>`,
              html`<span class="grid-in c ${f.gridImport > t ? "" : "idle"}">→ ${formatPower(f.gridImport)}</span>`,
            ],
            grid?.entity ?? grid?.import ?? home?.entity,
          )}
          ${this.node("home", "home", home?.icon ?? "mdi:home", home?.name ?? "Home", [formatPower(f.home)], home?.entity)}
          ${hasBattery
            ? this.node(
                "battery",
                batteryCls,
                battery!.icon ?? this.batteryIcon(soc, f.batteryCharge > t),
                battery!.name ?? "Battery",
                [
                  ...(soc !== undefined ? [html`<span class="soc">${Math.round(soc)}%</span>`] : []),
                  f.batteryCharge > f.batteryDischarge
                    ? html`<span class="battery-in c">↓ ${formatPower(f.batteryCharge)}</span>`
                    : html`<span class="battery-out c">↑ ${formatPower(f.batteryDischarge)}</span>`,
                ],
                battery!.soc ?? battery!.entity,
                true,
              )
            : nothing}
        </div>

        ${shown.length
          ? html`<div class="list">
              ${shown.map(
                (x) => html`<button class="row" @click=${() => moreInfo(this, x.entity)}>
                  <ha-icon .icon=${x.icon ?? "mdi:flash"}></ha-icon>
                  <span class="name">${x.name ?? h.states[x.entity]?.attributes.friendly_name}</span>
                  <span class="bar"><span style="width:${(Math.max(0, x.w ?? 0) / scale) * 100}%"></span></span>
                  <span class="num">${formatPower(x.w)}</span>
                </button>`,
              )}
              ${other > 20
                ? html`<div class="row muted">
                    <ha-icon icon="mdi:dots-horizontal-circle-outline"></ha-icon>
                    <span class="name">Other</span>
                    <span class="bar"><span style="width:${(other / scale) * 100}%"></span></span>
                    <span class="num">${formatPower(other)}</span>
                  </div>`
                : nothing}
            </div>`
          : nothing}
      </ha-card>
    `;
  }

  private batteryIcon(soc: number | undefined, charging: boolean) {
    if (soc === undefined) return charging ? "mdi:battery-charging" : "mdi:battery";
    const step = Math.max(1, Math.min(10, Math.round(soc / 10))) * 10;
    if (charging) return step === 100 ? "mdi:battery-charging-100" : `mdi:battery-charging-${step}`;
    return step === 100 ? "mdi:battery" : `mdi:battery-${step}`;
  }

  static styles = css`
    :host {
      --c-solar: var(--energy-solar-color, #ff9800);
      --c-grid-in: var(--energy-grid-consumption-color, #488fc2);
      --c-grid-out: var(--energy-grid-return-color, #8353d1);
      --c-battery-in: var(--energy-battery-in-color, #f06292);
      --c-battery-out: var(--energy-battery-out-color, #4db6ac);
      --c-home: var(--primary-color);
    }
    ha-card {
      padding: 16px;
    }
    button {
      all: unset;
      cursor: pointer;
      box-sizing: border-box;
    }
    button:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      min-height: 28px;
      margin-bottom: 4px;
    }
    .title {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 500;
      color: var(--primary-text-color);
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 10px;
      border-radius: 14px;
      font-size: 0.8rem;
      color: var(--success-color, #43a047);
      background: color-mix(in srgb, var(--success-color, #43a047) 12%, transparent);
    }
    .badge ha-icon {
      --mdc-icon-size: 16px;
    }
    .canvas {
      position: relative;
      width: 100%;
      max-width: 400px;
      margin: 0 auto;
    }
    svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      overflow: visible;
    }
    .track {
      fill: none;
      stroke: var(--divider-color);
      stroke-width: 1;
    }
    .lit {
      fill: none;
      stroke-width: 1.5;
    }
    .ring {
      fill: none;
      stroke-width: 2;
    }
    .solar {
      --c: var(--c-solar);
    }
    .grid-in {
      --c: var(--c-grid-in);
    }
    .grid-out {
      --c: var(--c-grid-out);
    }
    .battery-in {
      --c: var(--c-battery-in);
    }
    .battery-out {
      --c: var(--c-battery-out);
    }
    .home {
      --c: var(--c-home);
    }
    .lit,
    .ring {
      stroke: var(--c);
    }
    .dot {
      fill: var(--c);
    }
    @media (prefers-reduced-motion: reduce) {
      .dot {
        display: none;
      }
    }
    .node {
      position: absolute;
      aspect-ratio: 1;
      border-radius: 50%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 1px;
      text-align: center;
    }
    .node:hover {
      background: color-mix(in srgb, var(--c) 8%, transparent);
    }
    .node > ha-icon {
      --mdc-icon-size: 26px;
      color: var(--c);
    }
    .node.dense > ha-icon {
      --mdc-icon-size: 20px;
    }
    .node.dense .val {
      font-size: 0.72rem;
      line-height: 1.1;
    }
    .solar > ha-icon,
    .home > ha-icon {
      --mdc-icon-size: 28px;
    }
    .val {
      font-size: 0.78rem;
      line-height: 1.15;
      color: var(--primary-text-color);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .c {
      color: var(--c);
    }
    .c.idle {
      color: var(--secondary-text-color);
      opacity: 0.7;
    }
    .soc {
      font-size: 0.72rem;
      color: var(--secondary-text-color);
    }
    .lbl {
      position: absolute;
      bottom: calc(100% + 4px);
      left: 50%;
      transform: translateX(-50%);
      font-size: 0.8rem;
      color: var(--secondary-text-color);
      white-space: nowrap;
    }
    .lbl.below {
      bottom: auto;
      top: calc(100% + 4px);
    }
    .list {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin-top: 12px;
      padding-top: 12px;
      border-top: 1px solid var(--divider-color);
    }
    .row {
      display: grid;
      grid-template-columns: 22px minmax(96px, 1.3fr) minmax(40px, 1fr) 60px;
      align-items: center;
      gap: 10px;
      min-height: 32px;
      padding: 2px 4px;
      border-radius: 10px;
    }
    .row:hover {
      background: var(--secondary-background-color);
    }
    .row ha-icon {
      --mdc-icon-size: 20px;
      color: var(--secondary-text-color);
    }
    .name {
      font-size: 0.88rem;
      color: var(--primary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .bar {
      height: 8px;
      border-radius: 4px;
      background: var(--secondary-background-color);
      overflow: hidden;
    }
    .bar span {
      display: block;
      height: 100%;
      border-radius: 4px;
      background: var(--primary-color);
      transition: width 0.6s ease;
    }
    .muted .bar span {
      background: var(--disabled-text-color, #9e9e9e);
    }
    .num {
      text-align: right;
      font-size: 0.85rem;
      color: var(--primary-text-color);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
  `;
}

registerCard("home-power-flow-card", "Power flow", "Solar, grid, battery and home with animated flows and consumers");

declare global {
  interface HTMLElementTagNameMap {
    "home-power-flow-card": PowerFlowCard;
  }
}
