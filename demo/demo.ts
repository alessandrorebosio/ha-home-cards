// Local preview: stubs for ha-card / ha-icon and a fake hass object with real-looking values.
import "../src/index";

// Looks like HA's ha-card: page styles cannot reach inside the cards' shadow DOM.
class HaCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" }).innerHTML = `<style>:host{display:block;background:var(--ha-card-background,var(--card-background-color));
      border-radius:var(--ha-card-border-radius,12px);border:1px solid var(--divider-color);color:var(--primary-text-color)}</style><slot></slot>`;
  }
}
customElements.define("ha-card", HaCard);

// Draws Material Design Icons from the public CDN so the preview looks like HA.
// The font CSS is loaded once in the page (for @font-face) and again inside each
// icon's shadow root, since page styles do not reach into the cards' shadow DOM.
const MDI_CSS = "https://cdn.jsdelivr.net/npm/@mdi/font@7.4.47/css/materialdesignicons.min.css";
const link = document.createElement("link");
link.rel = "stylesheet";
link.href = MDI_CSS;
document.head.appendChild(link);

class HaIcon extends HTMLElement {
  static get observedAttributes() {
    return ["icon"];
  }
  set icon(v: string) {
    this.setAttribute("icon", v);
  }
  attributeChangedCallback() {
    const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
    const name = (this.getAttribute("icon") || "").replace("mdi:", "");
    root.innerHTML = `<link rel="stylesheet" href="${MDI_CSS}">
      <style>:host{display:inline-flex;line-height:1}span{font-size:var(--mdc-icon-size,24px)}</style>
      <span class="mdi mdi-${name}"></span>`;
  }
}
customElements.define("ha-icon", HaIcon);

const states: Record<string, any> = {};
const set = (id: string, state: string | number, unit = "", name = id) =>
  (states[id] = { entity_id: id, state: String(state), attributes: { unit_of_measurement: unit, friendly_name: name }, last_changed: "" });

set("sensor.rosemary_well", 1189, "mm");
set("sensor.garage_well", 615, "mm");
set("sensor.viera_well", 512, "mm");
set("sensor.buried_well", 7221, "mm");
set("sensor.water_tank_level", 1646, "mm");
set("sensor.altherma_climatecontrol_leaving_water_temperature", 36, "°C");
set("sensor.altherma_climatecontrol_outdoor_temperature", 8, "°C");
set("sensor.garage_hvac_controller_temp_puffer_high", 33.2, "°C");
set("sensor.garage_hvac_controller_temp_puffer_low", 33.4, "°C");
set("sensor.garage_hvac_controller_temp_leaving_water", 33.4, "°C");
set("sensor.garage_hvac_controller_radiant_panels", 23.4, "l/min");
set("sensor.garage_hvac_controller_bedrooms", 10, "l/min");
set("sensor.garage_hvac_controller_bathrooms", 3.4, "l/min");
set("sensor.garage_hvac_controller_fancoils", 0, "l/min");
set("sensor.garage_hvac_controller_temp_panels", 30.4, "°C");
set("sensor.garage_hvac_controller_temp_bedrooms", 27.7, "°C");
set("sensor.garage_hvac_controller_temp_bathrooms", 31.3, "°C");
set("sensor.garage_hvac_controller_temp_fancoil", 28.2, "°C");
set("sensor.panels_power", 3518, "W");
set("sensor.bedrooms_power", 7472, "W");
set("sensor.bathrooms_power", 707, "W");
for (const s of ["mare", "monte", "scale", "bagno", "soggiorno", "portico"]) set(`input_boolean.scuretto_${s}`, s === "mare" || s === "scale" ? "on" : "off");

const cards: HTMLElement[] = [];
const hass: any = {
  states,
  async callService(domain: string, service: string, data: any) {
    console.log("callService", domain, service, data);
    const ids = [].concat(data?.entity_id ?? []);
    const flip: Record<string, string> = { turn_on: "on", turn_off: "off", lock: "locked", unlock: "unlocked", open_cover: "open", close_cover: "closed" };
    if (domain !== "input_boolean" && ids.length) {
      for (const id of ids) {
        const st = states[id];
        if (!st) continue;
        let next = service === "toggle" ? (st.state === "on" ? "off" : "on") : flip[service] ?? st.state;
        const attrs = { ...st.attributes };
        if (data.brightness_pct) { attrs.brightness = Math.round(data.brightness_pct * 2.55); next = "on"; }
        if (data.temperature) attrs.temperature = data.temperature;
        if (next === "on" && id.startsWith("light.") && !attrs.brightness) attrs.brightness = 200;
        states[id] = { ...st, state: next, attributes: attrs };
      }
      push();

// Lay the tiles out like a Home Assistant section: 12 columns, each tile spans
// what its getGridOptions() asks for.
const fit = () =>
  grid.querySelectorAll<any>("home-button-card").forEach((el) => {
    const g = el.getGridOptions();
    el.style.gridColumn = `span ${g.columns}`;
    el.style.gridRow = `span ${g.rows}`;
  });
fit();
    }
    if (domain === "input_boolean") {
      for (const id of [].concat(data.entity_id)) states[id] = { ...states[id], state: service === "turn_on" ? "on" : "off" };
      push();
    }
  },
};
const push = () => cards.forEach((c: any) => (c.hass = { ...hass, states: { ...states } }));

const add = (tag: string, config: any) => {
  const el: any = document.createElement(tag);
  el.setConfig(config);
  document.getElementById("cards")!.appendChild(el);
  cards.push(el);
};

add("home-water-level-card", {
  title: "Wells",
  entities: [
    { entity: "sensor.rosemary_well", name: "Rosemary", max: 7000 },
    { entity: "sensor.garage_well", name: "Garage", max: 2500, alert_above: 1200 },
    { entity: "sensor.viera_well", name: "Viera", max: 7500 },
    { entity: "sensor.buried_well", name: "Buried", max: 11000 },
    { entity: "sensor.water_tank_level", name: "Tank", max: 1900, alert_below: 300 },
  ],
});

add("home-shutter-card", {
  title: "Shutters",
  all_open: "scene.open_shutters",
  all_close: "scene.chiudi_scuretti",
  shutters: [
    { name: "Mare", open: "scene.apri_mare", close: "scene.chiudi_mare", state: "input_boolean.scuretto_mare" },
    { name: "Monte", open: "scene.apri_monte", close: "scene.chiudi_monte", state: "input_boolean.scuretto_monte" },
    { name: "Stairs", open: "scene.apri_scale", close: "scene.chiudi_scale", state: "input_boolean.scuretto_scale" },
    { name: "Living door", door: true, open: "scene.apri_soggiorno", close: "scene.chiudi_soggiorno", state: "input_boolean.scuretto_soggiorno" },
  ],
});

add("home-hydraulic-card", {
  title: "Heating",
  source: {
    name: "Heat pump",
    temperature: "sensor.altherma_climatecontrol_leaving_water_temperature",
    outdoor: "sensor.altherma_climatecontrol_outdoor_temperature",
  },
  buffer: { name: "Puffer", top: "sensor.garage_hvac_controller_temp_puffer_high", bottom: "sensor.garage_hvac_controller_temp_puffer_low" },
  supply: "sensor.garage_hvac_controller_temp_leaving_water",
  circuits: [
    { name: "Panels", icon: "mdi:radiator", flow: "sensor.garage_hvac_controller_radiant_panels", return_temperature: "sensor.garage_hvac_controller_temp_panels", power: "sensor.panels_power" },
    { name: "Bedrooms", icon: "mdi:bed", flow: "sensor.garage_hvac_controller_bedrooms", return_temperature: "sensor.garage_hvac_controller_temp_bedrooms", power: "sensor.bedrooms_power" },
    { name: "Bathrooms", icon: "mdi:shower", flow: "sensor.garage_hvac_controller_bathrooms", return_temperature: "sensor.garage_hvac_controller_temp_bathrooms", power: "sensor.bathrooms_power" },
    { name: "Fancoils", icon: "mdi:fan", flow: "sensor.garage_hvac_controller_fancoils", return_temperature: "sensor.garage_hvac_controller_temp_fancoil" },
  ],
});

set("sensor.zs2es010p22212_generating_power", 3530, "W");
set("sensor.grid_total_power", 3.36, "kW");
const consumers: [string, number, string, string][] = [
  ["sensor.heat_pump_total_power", 1450, "Heat pump", "mdi:heat-pump-outline"],
  ["sensor.wall_box_power", 0, "Wall box", "mdi:ev-station"],
  ["sensor.sottostazione_termica_phase_a_power", 420, "Substation", "mdi:radiator"],
  ["sensor.tz3000_qeuvnohg_ts011f_power", 610, "Kitchen", "mdi:silverware-fork-knife"],
  ["sensor.tz3000_lepzuhto_ts011f_power", 230, "Bathroom & laundry", "mdi:washing-machine"],
  ["sensor.bambulab_power", 95, "3D printer", "mdi:printer-3d"],
  ["sensor.meter_pump_power", 180, "Pump", "mdi:pump"],
  ["sensor.quadro2_phase_a_power", 117, "Panel 2", "mdi:electric-switch"],
];
for (const [id, w] of consumers) set(id, w, "W");
add("home-power-flow-card", {
  title: "Energy",
  solar: "sensor.zs2es010p22212_generating_power",
  home: "sensor.grid_total_power",
  consumers: consumers.map(([entity, , name, icon]) => ({ entity, name, icon })),
});

// Second instance: a house with a home battery, to check that layout too.
set("sensor.battery_power", -1200, "W");
set("sensor.battery_soc", 64, "%");
set("sensor.grid_power", 300, "W");
add("home-power-flow-card", {
  title: "Energy (battery)",
  solar: "sensor.zs2es010p22212_generating_power",
  grid: "sensor.grid_power",
  battery: { entity: "sensor.battery_power", soc: "sensor.battery_soc" },
});

// Third instance: solar on its own connection, feeding the grid only.
add("home-power-flow-card", {
  title: "Energy (solar to grid)",
  solar: { entity: "sensor.zs2es010p22212_generating_power", to: "grid" },
  home: "sensor.grid_total_power",
});

// Mushroom replacements: chips and button tiles.
const ent = (id: string, state: string, attributes: Record<string, any>) =>
  (states[id] = { entity_id: id, state, attributes, last_changed: new Date(Date.now() - 7 * 60000).toISOString() });
ent("weather.home", "partlycloudy", { temperature: 14, temperature_unit: "°C", friendly_name: "Home" });
ent("person.ale", "home", { friendly_name: "Ale", icon: "mdi:account" });
ent("scene.chiudi_scuretti", "2026-12-06", { friendly_name: "Close shutters", icon: "mdi:window-shutter" });
ent("light.soggiorno", "on", { friendly_name: "Living room", brightness: 178, supported_color_modes: ["color_temp"], rgb_color: [255, 200, 140] });
ent("light.cucina", "off", { friendly_name: "Kitchen", supported_color_modes: ["brightness"] });
ent("switch.pompa", "on", { friendly_name: "Garden pump", icon: "mdi:pump" });
ent("climate.soggiorno", "heat", { friendly_name: "Living room", current_temperature: 20.4, temperature: 21, target_temp_step: 0.5, hvac_modes: ["off", "heat", "cool"], hvac_action: "heating", min_temp: 7, max_temp: 30 });
ent("cover.garage", "open", { friendly_name: "Garage door", current_position: 100, supported_features: 15 });
ent("lock.ingresso", "locked", { friendly_name: "Front door" });
ent("sensor.temperatura_esterna", "8.2", { friendly_name: "Outside", unit_of_measurement: "°C", device_class: "temperature" });
ent("sensor.umidita", "48", { friendly_name: "Humidity", unit_of_measurement: "%", device_class: "humidity" });

add("home-chips-card", {
  chips: [
    { entity: "weather.home" },
    { entity: "person.ale", content: "" },
    { entity: "sensor.temperatura_esterna" },
    { entity: "scene.chiudi_scuretti" },
    { icon: "mdi:lightbulb-group-off", content: "All off", tap_action: { service: "light.turn_off", target: { entity_id: "all" } } },
  ],
});
const grid = document.createElement("div");
grid.className = "tiles";
document.getElementById("cards")!.appendChild(grid);
const tile = (config: any) => {
  const el: any = document.createElement("home-button-card");
  el.setConfig(config);
  grid.appendChild(el);
  cards.push(el);
};
tile({ entity: "light.soggiorno" });
tile({ entity: "light.cucina" });
tile({ entity: "switch.pompa" });
tile({ entity: "lock.ingresso" });
tile({ entity: "climate.soggiorno" });
tile({ entity: "cover.garage" });
tile({ entity: "sensor.temperatura_esterna" });
tile({ entity: "sensor.umidita" });
ent("scene.apri_tutto", "2026-12-06", { friendly_name: "Open shutters", icon: "mdi:window-shutter-open" });
ent("scene.cancello", "2026-12-06", { friendly_name: "Gate", icon: "mdi:gate" });
ent("scene.buonanotte", "2026-12-06", { friendly_name: "Good night", icon: "mdi:weather-night" });
tile({ entity: "scene.apri_tutto", layout: "vertical", color: "blue" });
tile({ entity: "scene.chiudi_scuretti", layout: "vertical", color: "purple", confirmation: "Close all shutters?", confirm_label: "Close" });
tile({ entity: "scene.cancello", layout: "vertical", color: "teal", confirmation: "Open the gate?", confirm_label: "Open" });
tile({ entity: "scene.buonanotte", layout: "vertical", color: "indigo" });

(window as any).randomize = () => {
  states["sensor.zs2es010p22212_generating_power"].state = String(Math.round(Math.random() * 6000));
  for (const id of ["sensor.rosemary_well", "sensor.garage_well", "sensor.viera_well"]) states[id].state = String(Math.round(Math.random() * 3000));
  states["sensor.garage_hvac_controller_bathrooms"].state = String((Math.random() * 6).toFixed(1));
  push();
};

push();


// Lay the tiles out like a Home Assistant section: 12 columns, each tile spans
// what its getGridOptions() asks for.
grid.querySelectorAll<any>("home-button-card").forEach((el) => {
  const g = el.getGridOptions();
  el.style.gridColumn = `span ${g.columns}`;
  el.style.gridRow = `span ${g.rows}`;
});
